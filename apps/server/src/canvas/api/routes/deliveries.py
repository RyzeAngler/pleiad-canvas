import re
from urllib.parse import quote

from fastapi import APIRouter
from fastapi.responses import Response

from canvas.application.deliveries.service import Deliveries
from canvas.contracts.http.commands import PreviewArtwork, SaveDelivery
from canvas.contracts.http.responses import Receipt
from canvas.domain.common import Identifier

_UNSAFE_FILENAME_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f\x7f]+')


def artwork_content_disposition(artwork_id: str, title: str) -> str:
    """Build an inline RFC 5987 Content-Disposition header with a safe download filename."""
    fallback = f"{artwork_id}.png"
    cleaned = _UNSAFE_FILENAME_CHARS.sub(" ", title).strip().strip(".")
    cleaned = re.sub(r"\s+", " ", cleaned)[:80].strip()
    display = f"{cleaned}.png" if cleaned else fallback
    return f"inline; filename=\"{fallback}\"; filename*=UTF-8''{quote(display, safe='')}"


def deliveries_router(deliveries: Deliveries) -> APIRouter:
    """Expose deliveries operations through the shared application services."""
    router = APIRouter()

    @router.put("/api/v1/projects/{project_id}/deliveries/{delivery_id}")
    def save_delivery(project_id: Identifier, delivery_id: Identifier, command: SaveDelivery) -> Receipt:
        """Persist an editable portfolio using a revision and retry-safe command."""
        return deliveries.save(project_id, delivery_id, command)

    @router.get(
        "/api/v1/projects/{project_id}/deliveries/{delivery_id}/artworks/{artwork_id}/content",
        response_class=Response,
        responses={200: {"content": {"image/png": {"schema": {"type": "string", "format": "binary"}}}}},
    )
    def artwork_content(project_id: Identifier, delivery_id: Identifier, artwork_id: Identifier) -> Response:
        """Render the saved composition with the same renderer as its preview."""
        content, artwork = deliveries.render_content(project_id, delivery_id, artwork_id)
        return Response(
            content,
            media_type="image/png",
            headers={"Content-Disposition": artwork_content_disposition(artwork.artwork_id, artwork.title)},
        )

    @router.post(
        "/api/v1/projects/{project_id}/deliveries/{delivery_id}/artworks/{artwork_id}/previews",
        response_class=Response,
        responses={200: {"content": {"image/png": {"schema": {"type": "string", "format": "binary"}}}}},
    )
    def artwork_preview(
        project_id: Identifier, delivery_id: Identifier, artwork_id: Identifier, command: PreviewArtwork
    ) -> Response:
        """Render a project-owned local draft without mutating saved artwork."""
        return Response(
            deliveries.render(project_id, delivery_id, artwork_id, command.artwork), media_type="image/png"
        )

    return router
