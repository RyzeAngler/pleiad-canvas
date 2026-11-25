import asyncio
from typing import Annotated, Literal

from fastapi import APIRouter, Form, UploadFile
from fastapi.responses import Response

from canvas.application.assets.service import Assets
from canvas.application.projects.service import Projects
from canvas.contracts.http.commands import CreateExport, SaveAnnotations, SelectAsset
from canvas.contracts.http.responses import Receipt
from canvas.domain.assets import ReferenceKind
from canvas.domain.common import Identifier
from canvas.domain.errors import CanvasError
from canvas.infrastructure.content.store import MAX_UPLOAD


def assets_router(projects: Projects, assets: Assets) -> APIRouter:
    """Expose assets operations through the shared application services."""
    router = APIRouter()

    @router.post("/api/v1/projects/{project_id}/uploads", status_code=201)
    async def upload(
        project_id: Identifier,
        file: UploadFile,
        command_id: Annotated[Identifier, Form()],
        role: Annotated[Literal["reference"], Form()],
        reference_kind: Annotated[ReferenceKind, Form()] = "general",
    ) -> Receipt:
        """Validate actual image bytes and install original and normalized versions."""
        projects.ensure_writable(project_id)
        data = await file.read(MAX_UPLOAD + 1)
        if file.content_type is None:
            raise CanvasError(415, "unsupported_media", "An image media type is required.")
        return await asyncio.to_thread(
            projects.upload_image, project_id, command_id, data, file.content_type, reference_kind
        )

    @router.get(
        "/api/v1/projects/{project_id}/asset-versions/{version_id}/content",
        response_class=Response,
        responses={
            200: {
                "content": {
                    "image/png": {"schema": {"type": "string", "format": "binary"}},
                    "image/jpeg": {"schema": {"type": "string", "format": "binary"}},
                    "image/webp": {"schema": {"type": "string", "format": "binary"}},
                }
            }
        },
    )
    def image_content(project_id: Identifier, version_id: Identifier) -> Response:
        """Return project-scoped verified bytes without accepting host filesystem paths."""
        data, mime = projects.image_content(project_id, version_id)
        return Response(data, media_type=mime)

    @router.post("/api/v1/projects/{project_id}/asset-versions/{version_id}/annotations")
    def save_annotations(project_id: Identifier, version_id: Identifier, command: SaveAnnotations) -> Receipt:
        """Persist modification notes bound to an immutable image version."""
        return assets.annotate(project_id, version_id, command)

    @router.put("/api/v1/projects/{project_id}/assets/{asset_id}/selection")
    def select_asset(project_id: Identifier, asset_id: Identifier, command: SelectAsset) -> Receipt:
        """Adopt one exact version under selection revision control."""
        return assets.select(project_id, asset_id, command)

    @router.post("/api/v1/projects/{project_id}/exports", status_code=201)
    def create_export(project_id: Identifier, command: CreateExport) -> Receipt:
        """Freeze explicitly requested images into a verified download archive."""
        return assets.export(project_id, command)

    @router.get(
        "/api/v1/projects/{project_id}/exports/{export_id}/content",
        response_class=Response,
        responses={200: {"content": {"application/zip": {"schema": {"type": "string", "format": "binary"}}}}},
    )
    def export_content(project_id: Identifier, export_id: Identifier) -> Response:
        """Download an immutable archive with a safe generated filename."""
        return Response(
            assets.archive(project_id, export_id),
            media_type="application/zip",
            headers={"Content-Disposition": f'attachment; filename="{export_id}.zip"'},
        )

    return router
