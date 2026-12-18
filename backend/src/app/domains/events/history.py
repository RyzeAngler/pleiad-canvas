"""Page original SDK journals without acquiring a runtime owner or changing product state."""

import asyncio
import base64
import binascii
import json
from typing import Literal

from pleiad.sessions.store import SessionStore

from app.core.db.database import Database
from app.core.exceptions import CanvasError
from app.domains.conversations.execution_models import Execution
from app.domains.conversations.task_models import AgentTask
from app.domains.events.history_schemas import RunEventPage
from app.domains.events.schemas import RunEvent
from app.domains.projects.models import Project

type HistoryKind = Literal["execution", "task"]


class RunHistory:
    """Read a project's exact invocation from its persisted Session, including older work."""

    def __init__(self, database: Database, sessions: SessionStore) -> None:
        self.database = database
        self.sessions = sessions

    def source(self, project_id: str, kind: HistoryKind, identity: str) -> tuple[str, str, str]:
        """Resolve ownership before reading any SDK journal."""
        with self.database.connect() as connection:
            project = self.database.get(connection, project_id, Project)
            if kind == "execution":
                execution = self.database.find(connection, identity, Execution, project_id)
                if execution is not None:
                    return project.main_session_id, execution.invocation_id, execution.execution_id
            else:
                task = self.database.find(connection, identity, AgentTask, project_id)
                if task is not None:
                    execution = self.database.find(connection, task.execution_id, Execution, project_id)
                    if execution is not None:
                        return task.session_id or f"subagent:{task.task_id}", task.task_id, task.execution_id
        raise CanvasError(404, "resource_not_found", "执行或任务不属于这个项目。")

    async def read(
        self,
        project_id: str,
        kind: HistoryKind,
        identity: str,
        *,
        after_cursor: str | None = None,
        limit: int = 200,
    ) -> RunEventPage:
        """Finish a bounded history window before admitting newer events on a subsequent tail read."""
        if not 1 <= limit <= 500:
            raise CanvasError(422, "invalid_request", "历史事件每页需为 1–500 条。")
        session_id, invocation_id, execution_id = await asyncio.to_thread(
            self.source, project_id, kind, identity
        )
        owner = [1, project_id, kind, identity, session_id]
        last_event_id = None
        boundary_event_id = None
        if after_cursor is not None:
            try:
                if not after_cursor.startswith("h1.") or len(after_cursor) > 4096:
                    raise ValueError("Invalid history cursor")
                decoded = json.loads(
                    base64.b64decode(
                        after_cursor[3:] + "=" * (-len(after_cursor[3:]) % 4),
                        altchars=b"-_",
                        validate=True,
                    )
                )
                if (
                    not isinstance(decoded, list)
                    or len(decoded) != 7
                    or type(decoded[0]) is not int
                    or decoded[:5] != owner
                    or any(
                        value is not None and (not isinstance(value, str) or not value)
                        for value in decoded[5:]
                    )
                ):
                    raise ValueError("History cursor does not belong to this resource")
                last_event_id = decoded[5]
                boundary_event_id = decoded[6]
            except (ValueError, TypeError, binascii.Error, RecursionError) as error:
                raise CanvasError(400, "invalid_cursor", "历史游标无效或不属于当前资源。") from error
        journal = await self.sessions.snapshot(session_id)
        run_ids = {run.run_id for run in journal.runs if run.invocation_id == invocation_id}
        records = [event for event in journal.events if event.run_id in run_ids]
        positions = {event.event_id: index for index, event in enumerate(records)}
        start = 0
        if last_event_id is not None:
            found = positions.get(last_event_id)
            if found is None:
                raise CanvasError(409, "history_unavailable", "原历史位置已不可用，请重新读取。")
            start = found + 1
        # A completed cursor opens a fresh bounded window; unfinished pages retain
        # their original high-water mark even while the live Run keeps appending.
        if last_event_id == boundary_event_id:
            boundary_event_id = records[-1].event_id if records else None
        end = 0
        if boundary_event_id is not None:
            boundary = positions.get(boundary_event_id)
            if boundary is None:
                raise CanvasError(409, "history_unavailable", "原历史快照边界已不可用，请重新读取。")
            end = boundary + 1
        if start > end:
            raise CanvasError(400, "invalid_cursor", "历史游标超过原快照边界。")
        selected = records[start : min(start + limit, end)]
        events = [
            RunEvent.model_validate(
                {
                    "project_id": project_id,
                    "execution_id": execution_id,
                    "task_id": identity if kind == "task" else None,
                    "session_id": session_id,
                    "sequence": record.sequence,
                    "event": record.data,
                }
            )
            for record in selected
        ]
        if selected:
            last_event_id = selected[-1].event_id
        raw = json.dumps([*owner, last_event_id, boundary_event_id], separators=(",", ":")).encode()
        cursor = "h1." + base64.urlsafe_b64encode(raw).decode().rstrip("=")
        return RunEventPage(events=events, next_cursor=cursor, has_more=start + len(selected) < end)
