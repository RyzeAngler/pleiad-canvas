"""SSE transport: reconnectable observers of existing product and SDK journals."""

import asyncio
import time
from collections.abc import AsyncIterator, Callable
from typing import Annotated

from fastapi import APIRouter, Header, Query, Request
from fastapi.responses import StreamingResponse

from canvas.api.auth import is_guest_request, mask_model_snapshot
from canvas.application.model_settings.service import ModelManagement
from canvas.application.projects.service import Projects
from canvas.contracts.http.history import RunEventPage
from canvas.domain.common import Identifier
from canvas.streaming.cursor import InvalidCursor, ProjectCursor
from canvas.streaming.history import RunHistory
from canvas.streaming.projects import ProjectStream, frame

HEADERS = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}


def event_router(
    projects: Projects, management: ModelManagement, *, ready: Callable[[], bool] | None = None
) -> APIRouter:
    """Bind read-only project and model configuration streams."""
    router = APIRouter(prefix="/api/v1", tags=["events"])

    @router.get("/projects/{project_id}/executions/{execution_id}/events/history")
    async def execution_history(
        project_id: Identifier,
        execution_id: Identifier,
        request: Request,
        after_cursor: str | None = None,
        limit: Annotated[int, Query(ge=1, le=500)] = 200,
    ) -> RunEventPage:
        """Read every original event for this execution, independently of the live window."""
        coordinator = request.app.state.owner.coordinator
        return await RunHistory(projects.database, coordinator.sessions).read(
            project_id, "execution", execution_id, after_cursor=after_cursor, limit=limit
        )

    @router.get("/projects/{project_id}/tasks/{task_id}/events/history")
    async def task_history(
        project_id: Identifier,
        task_id: Identifier,
        request: Request,
        after_cursor: str | None = None,
        limit: Annotated[int, Query(ge=1, le=500)] = 200,
    ) -> RunEventPage:
        """Read an owned task's original journal without opening its collaboration scope."""
        coordinator = request.app.state.owner.coordinator
        return await RunHistory(projects.database, coordinator.sessions).read(
            project_id, "task", task_id, after_cursor=after_cursor, limit=limit
        )

    @router.get(
        "/projects/{project_id}/events",
        response_class=StreamingResponse,
        responses={200: {"content": {"text/event-stream": {}}}},
    )
    async def project_events(
        project_id: str,
        request: Request,
        after_sequence: Annotated[int, Query(ge=0)] = 0,
        last_event_id: Annotated[str | None, Header()] = None,
    ) -> StreamingResponse:
        await projects.database.read_async(projects.ensure_exists, project_id)
        coordinator = request.app.state.owner.coordinator

        async def stream() -> AsyncIterator[str]:
            try:
                cursor = (
                    ProjectCursor(project_id, after_sequence)
                    if last_event_id is None
                    else ProjectCursor.decode(last_event_id, project_id)
                )
                observer = ProjectStream(
                    projects.database, coordinator.sessions, coordinator.task_records, cursor
                )
                heartbeat = time.monotonic()
                yield "retry: 1000\n\n"
                while (ready is None or ready()) and not await request.is_disconnected():
                    revision = coordinator.updates.revision(project_id)
                    async for event in observer.collect():
                        if ready is not None and not ready():
                            return
                        yield event
                    if time.monotonic() - heartbeat >= 15:
                        yield ": keep-alive\n\n"
                        heartbeat = time.monotonic()
                    await coordinator.updates.wait(project_id, revision)
            except InvalidCursor:
                yield frame("resync", {"reason": "history_unavailable"})

        return StreamingResponse(stream(), media_type="text/event-stream", headers=HEADERS)

    @router.get(
        "/model-settings/events",
        response_class=StreamingResponse,
        responses={200: {"content": {"text/event-stream": {}}}},
    )
    async def model_events(
        request: Request,
        after_sequence: Annotated[int, Query(ge=0)] = 0,
        last_event_id: Annotated[str | None, Header()] = None,
    ) -> StreamingResponse:
        async def stream() -> AsyncIterator[str]:
            try:
                cursor = after_sequence if last_event_id is None else int(last_event_id)
                if cursor < 0:
                    raise ValueError("Negative cursor")
            except ValueError:
                yield frame("resync", {"reason": "invalid_cursor"})
                return
            heartbeat = time.monotonic()
            yield "retry: 1000\n\n"
            while (ready is None or ready()) and not await request.is_disconnected():
                snapshot = await management.database.read_async(management.snapshot)
                if ready is not None and not ready():
                    return
                if is_guest_request(request):
                    snapshot = mask_model_snapshot(snapshot)
                sequence = snapshot.configuration_sequence
                if cursor > sequence:
                    yield frame("resync", {"reason": "history_unavailable"})
                    return
                if cursor < sequence:
                    yield frame(
                        "model-settings.changed",
                        snapshot.model_dump(mode="json", exclude_unset=True),
                        str(sequence),
                    )
                    cursor = sequence
                if time.monotonic() - heartbeat >= 15:
                    yield ": keep-alive\n\n"
                    heartbeat = time.monotonic()
                await asyncio.sleep(0.5)

        return StreamingResponse(stream(), media_type="text/event-stream", headers=HEADERS)

    return router
