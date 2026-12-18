"""Merge persisted product changes and public SDK events at their original cursors."""

import json
from collections.abc import AsyncIterator

from pleiad.sessions.records import EventRecord
from pleiad.sessions.store import SessionStore

from app.agents.runtime.tasks import TaskRecords
from app.core.db.database import Database
from app.domains.assets.models import AnnotationSet, AssetSelection
from app.domains.conversations.execution_models import Execution
from app.domains.conversations.task_models import AgentTask
from app.domains.events.cursor import InvalidCursor, ProjectCursor
from app.domains.events.models import ProductEvent
from app.domains.events.schemas import ProductChangedEvent, RunEvent, TaskDetailEvent, product_change_adapter
from app.domains.projects.models import Project
from app.domains.projects.responses import TaskDetail

ROOT_HISTORY = 20
TASK_HISTORY = 32
ACTIVE_EXECUTIONS = {"queued", "running", "cancelling"}
ACTIVE_TASKS = {"accepted", "running", "paused", "stopping"}


def frame(event: str, payload: dict, cursor: str | None = None) -> str:
    """Encode one complete SSE frame; JSON never introduces protocol newlines."""
    identifier = "" if cursor is None else f"id: {cursor}\n"
    data = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return f"{identifier}event: {event}\ndata: {data}\n\n"


class ProjectStream:
    """Observe an owned runtime without cancelling, resuming or executing any Run."""

    def __init__(
        self,
        database: Database,
        sessions: SessionStore,
        tasks: TaskRecords,
        cursor: ProjectCursor,
    ) -> None:
        self.database = database
        self.sessions = sessions
        self.tasks = tasks
        self.cursor = cursor
        self.details: dict[str, TaskDetail] = {}

    def product_event(self, event: ProductEvent) -> ProductChangedEvent:
        """Read one changed entity and project metadata, never an entire snapshot."""
        kind = {
            "project.created": "project",
            "project.updated": "project",
            "message.created": "message",
            "execution.updated": "execution",
            "asset.version.created": "asset_version",
            "product.revision.created": "product_revision",
            "project.setup.updated": "project_setup",
            "asset.annotations.updated": "annotation_set",
            "asset.selection.updated": "asset_selection",
            "agent.task.updated": "agent_task",
            "agent.control.updated": "agent_task",
            "delivery.created": "delivery",
            "delivery.updated": "delivery",
            "export.created": "export_archive",
            "a2ui_surface.changed": "a2ui_surface",
        }.get(event.type)
        if kind is None:
            raise ValueError(f"Unsupported product event type: {event.type}")
        with self.database.connect() as connection:
            project = self.database.get(connection, event.project_id, Project)
            if kind == "project":
                entity = project.model_dump(mode="json")
            elif kind == "annotation_set":
                values = self.database.records(connection, event.project_id, kind, AnnotationSet)
                selected = next(
                    (value for value in values if value.asset_version_id == event.entity_id), None
                )
                entity = None if selected is None else selected.model_dump(mode="json")
            elif kind == "asset_selection":
                values = self.database.records(connection, event.project_id, kind, AssetSelection)
                selected = next((value for value in values if value.asset_id == event.entity_id), None)
                entity = None if selected is None else selected.model_dump(mode="json")
            else:
                entity = self.database.entity(connection, event.entity_id)
        if entity is None or entity.get("project_id") != event.project_id:
            raise ValueError(f"Product event {event.event_id} references an unavailable entity")
        return product_change_adapter.validate_python(
            {
                "sequence": event.sequence,
                "project_id": event.project_id,
                "type": event.type,
                "entity_id": event.entity_id,
                "revision": event.revision,
                "entity_kind": kind,
                "entity": entity,
                "project": project,
            }
        )

    def _sources(self, project_id: str) -> tuple[Project, list[Execution], list[AgentTask]]:
        """Read the latest product source records from the same snapshot."""
        with self.database.connect() as connection:
            project = self.database.get(connection, project_id, Project)
            executions = self.database.records(connection, project_id, "execution", Execution)
            tasks = self.database.records(connection, project_id, "agent_task", AgentTask)
            return project, executions, tasks

    async def collect(self) -> AsyncIterator[str]:
        """Replay each source independently; commit its cursor only with its emitted frame."""
        product_events = await self.database.read_async(
            self.database.events, self.cursor.product, self.cursor.project_id, limit=1000
        )
        if product_events is None:
            raise InvalidCursor("Product history window expired")
        for event in product_events:
            payload = await self.database.read_async(self.product_event, event)
            self.cursor.product = event.sequence
            yield frame("product.changed", payload.model_dump(mode="json"), self.cursor.encode())
        project, executions, tasks = await self.database.read_async(self._sources, self.cursor.project_id)
        # Product history retains final outputs. Only recent or active SDK sources need
        # token replay; a fresh snapshot must always recover a bounded reconnect cursor.
        recent_roots = {execution.execution_id for execution in executions[-ROOT_HISTORY:]}
        executions = [
            execution
            for execution in executions
            if execution.execution_id in recent_roots or execution.state in ACTIVE_EXECUTIONS
        ]
        recent_tasks = {task.task_id for task in tasks[-TASK_HISTORY:]}
        tasks = [task for task in tasks if task.task_id in recent_tasks or task.state in ACTIVE_TASKS]
        retained_sessions = {task.session_id or f"subagent:{task.task_id}" for task in tasks}
        roots = {execution.invocation_id: execution for execution in executions}
        children = {task.task_id: task for task in tasks}
        session_ids = dict.fromkeys([project.main_session_id, *sorted(retained_sessions)])
        if any(session_id not in session_ids for session_id in self.cursor.sessions):
            raise InvalidCursor("SDK Session is no longer available")
        for session_id in session_ids:
            journal = await self.sessions.snapshot(session_id)
            position = self.cursor.sessions.get(session_id)
            runs = [
                run
                for run in journal.runs
                if run.invocation_id in (roots if session_id == project.main_session_id else children)
            ]
            run_ids = [run.run_id for run in runs]
            events: dict[str, list[EventRecord]] = {run_id: [] for run_id in run_ids}
            for record in journal.events:
                if record.run_id in events:
                    events[record.run_id].append(record)
            if position is not None and position[0] not in run_ids:
                raise InvalidCursor("SDK Run history is no longer available")
            start = 0 if position is None else run_ids.index(position[0])
            for run in runs[start:]:
                task = None if session_id == project.main_session_id else children.get(run.invocation_id)
                execution = roots.get(run.invocation_id) if task is None else None
                if task is not None:
                    execution_id = task.execution_id
                elif execution is not None:
                    execution_id = execution.execution_id
                else:
                    continue
                after = position[1] if position is not None and position[0] == run.run_id else 0
                records = events[run.run_id]
                maximum = records[-1].sequence if records else 0
                if after > maximum:
                    raise InvalidCursor("SDK event cursor is ahead of its journal")
                for record in records:
                    if record.sequence <= after:
                        continue
                    payload = RunEvent.model_validate(
                        {
                            "project_id": project.project_id,
                            "execution_id": execution_id,
                            "task_id": None if task is None else task.task_id,
                            "session_id": session_id,
                            "sequence": record.sequence,
                            "event": record.data,
                        }
                    )
                    self.cursor.sessions[session_id] = (run.run_id, record.sequence)
                    yield frame("run.event", payload.model_dump(mode="json"), self.cursor.encode())
        details = await self.tasks.details(project.project_id, {task.task_id for task in tasks})
        for detail in details:
            task_id = detail.task.task_id
            if self.details.get(task_id) != detail:
                self.details[task_id] = detail
                payload = TaskDetailEvent(project_id=project.project_id, task_id=task_id, detail=detail)
                yield frame("task.detail", payload.model_dump(mode="json"), self.cursor.encode())
