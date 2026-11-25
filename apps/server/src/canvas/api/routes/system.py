from typing import cast

from fastapi import APIRouter, Request

from canvas.application.model_settings.service import ModelManagement
from canvas.application.projects.service import Projects
from canvas.contracts.http.responses import Receipt
from canvas.domain.common import Identifier, JsonMap
from canvas.infrastructure.content.store import MAX_PIXELS, MAX_UPLOAD


def system_router(projects: Projects, management: ModelManagement, token: str) -> APIRouter:
    """Expose system operations through the shared application services."""
    router = APIRouter()

    @router.get("/api/v1/session")
    def session_info() -> JsonMap:
        """Return the same-origin write token without enabling cross-origin access."""
        return {"csrf_token": token}

    @router.get("/api/v1/capabilities")
    def capabilities(request: Request) -> JsonMap:
        """Expose configured capabilities and concrete input limits without secrets."""
        bindings = management.bindings()
        roles = cast(dict[str, bool], bindings["configured_roles"])
        return {
            "configuration_sequence": bindings["configuration_sequence"],
            "conversation": roles["text"] or request.app.state.owner.coordinator.agent is not None,
            "vision": roles["vision"],
            "image_generation": roles["image"],
            "image_editing": roles["image"],
            "export": True,
            "configured_roles": {
                "text": roles["text"],
                "vision": roles["vision"],
                "image": roles["image"],
            },
            "max_upload_bytes": MAX_UPLOAD,
            "max_image_pixels": MAX_PIXELS,
        }

    @router.get("/api/v1/commands/{command_id}")
    def command_receipt(command_id: Identifier) -> Receipt:
        """Recover a committed command after a transport interruption."""
        return projects.receipt(command_id)

    return router
