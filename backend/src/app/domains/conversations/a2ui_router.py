"""Submit project-scoped clarification actions through the authenticated API."""

import asyncio
from typing import cast

from fastapi import APIRouter, Request

from app.core.types import Identifier
from app.domains.conversations.a2ui_service import Clarifications
from app.domains.projects.commands import SubmitSurfaceAction
from app.domains.projects.responses import Receipt
from app.domains.projects.service import ModelBinding, OptionalModelBinding, Projects
from app.domains.system.credits_service import CreditService
from app.domains.system.schemas import AuthUser


def a2ui_router(
    projects: Projects,
    bind_model: ModelBinding | None = None,
    bind_image: OptionalModelBinding | None = None,
    bind_vision: OptionalModelBinding | None = None,
    credits: CreditService | None = None,
) -> APIRouter:
    """Expose one action endpoint using ordinary execution admission and authentication."""
    router = APIRouter()
    service = Clarifications(projects, credits)

    @router.post("/api/v1/projects/{project_id}/surfaces/{surface_id}/actions", status_code=202)
    async def submit_surface_action(
        project_id: Identifier, surface_id: Identifier, command: SubmitSurfaceAction, request: Request
    ) -> Receipt:
        """Persist the action and wake the owner after the database commits."""
        user = cast(AuthUser | None, request.state.user)
        receipt = await asyncio.to_thread(
            service.submit,
            project_id,
            surface_id,
            command,
            bind_model=bind_model,
            bind_image=bind_image,
            bind_vision=bind_vision,
            actor_username=None if user is None else user.username,
            actor_role=None if user is None else user.role,
        )
        request.app.state.owner.wake.set()
        return receipt

    return router
