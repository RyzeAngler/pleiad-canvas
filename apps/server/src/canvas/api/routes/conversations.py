import asyncio
from typing import Annotated, cast

from fastapi import APIRouter, Query, Request

from canvas.application.projects.service import ModelBinding, OptionalModelBinding, Projects
from canvas.contracts.http.auth import AuthUser
from canvas.contracts.http.commands import ControlTask, SendMessage
from canvas.contracts.http.responses import Receipt, TaskDetail
from canvas.domain.common import Identifier, JsonMap


def conversations_router(
    projects: Projects,
    bind_model: ModelBinding | None = None,
    bind_image: OptionalModelBinding | None = None,
    bind_vision: OptionalModelBinding | None = None,
) -> APIRouter:
    """Expose conversations operations through the shared application services."""
    router = APIRouter()

    @router.get("/api/v1/projects/{project_id}/messages")
    def messages(
        project_id: Identifier,
        after_chat_sequence: Annotated[int, Query(ge=0)] = 0,
        limit: Annotated[int, Query(ge=1, le=200)] = 50,
    ) -> JsonMap:
        """Read an ordered page of formal project messages."""
        return projects.messages(project_id, after_chat_sequence, limit)

    @router.get("/api/v1/projects/{project_id}/tasks/{task_id}")
    async def task_detail(
        project_id: Identifier,
        task_id: Identifier,
        request: Request,
    ) -> TaskDetail:
        """Read project-scoped temporary agent work and public SDK activity."""
        return await request.app.state.owner.coordinator.task_records.detail(project_id, task_id)

    @router.post("/api/v1/projects/{project_id}/messages", status_code=202)
    async def send_message(project_id: Identifier, command: SendMessage, request: Request) -> Receipt:
        """Persist a user message and root execution before waking the owner."""
        user = cast(AuthUser | None, request.state.user)
        receipt = await asyncio.to_thread(
            projects.send,
            project_id,
            command,
            bind_model=bind_model,
            bind_image=bind_image,
            bind_vision=bind_vision,
            actor_username=None if user is None else user.username,
            actor_role=None if user is None else user.role,
        )
        request.app.state.owner.wake.set()
        return receipt

    @router.post("/api/v1/projects/{project_id}/tasks/{task_id}/controls")
    async def control_task(
        project_id: Identifier, task_id: Identifier, command: ControlTask, request: Request
    ) -> Receipt:
        """Append or interrupt only the exact observed child Run using host authority."""
        return await request.app.state.owner.coordinator.controls.execute(project_id, task_id, command)

    return router
