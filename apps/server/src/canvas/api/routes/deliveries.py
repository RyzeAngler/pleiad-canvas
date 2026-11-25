from fastapi import APIRouter
from fastapi.responses import Response

from canvas.application.deliveries.service import Deliveries
from canvas.contracts.http.commands import PreviewArtwork, SaveDelivery
from canvas.contracts.http.responses import Receipt
from canvas.domain.common import Identifier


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
        return Response(deliveries.render(project_id, delivery_id, artwork_id), media_type="image/png")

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
