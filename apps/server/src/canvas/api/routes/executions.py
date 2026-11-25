from fastapi import APIRouter, Request

from canvas.application.projects.service import ModelBinding
from canvas.contracts.http.commands import Command, ResumeExecution
from canvas.contracts.http.responses import Receipt
from canvas.domain.common import Identifier


def executions_router(bind_model: ModelBinding | None = None) -> APIRouter:
    """Expose executions operations through the shared application services."""
    router = APIRouter()

    @router.post("/api/v1/projects/{project_id}/executions/{execution_id}/cancellations")
    async def cancel_execution(
        project_id: Identifier, execution_id: Identifier, command: Command, request: Request
    ) -> Receipt:
        """Request cancellation of the main run and its owned child runs."""
        return request.app.state.owner.cancel(project_id, execution_id, command)

    @router.post("/api/v1/projects/{project_id}/executions/{execution_id}/resumptions")
    async def resume_execution(
        project_id: Identifier, execution_id: Identifier, command: ResumeExecution, request: Request
    ) -> Receipt:
        """Explicitly continue blocked pre-acceptance work using its original binding."""
        return await request.app.state.owner.resume(
            project_id,
            execution_id,
            command,
            bind_model=bind_model,
        )

    return router
