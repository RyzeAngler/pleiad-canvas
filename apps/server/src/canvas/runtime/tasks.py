from collections.abc import Callable

from pleiad.orchestration.collaboration.backends.sqlite import SqliteCollaborationStore
from pleiad.orchestration.collaboration.endpoint import MemberEndpoint
from pleiad.orchestration.collaboration.state import CollaborationState, WorkRecord
from pleiad.orchestration.collaboration.store import CollaborationStore
from pleiad.sessions.session import Session
from pleiad.sessions.store import SessionStore

from canvas.contracts.http.commands import TaskControlRecord
from canvas.contracts.http.responses import TaskDetail, TaskMessageStatus
from canvas.domain.errors import CanvasError
from canvas.domain.tasks import AgentTask
from canvas.infrastructure.persistence.database import Database


class TaskRecords:
    """Project SDK collaboration facts without taking ownership of its execution loop."""

    def __init__(
        self,
        database: Database,
        sessions: SessionStore,
        endpoint: Callable[[str], MemberEndpoint | None] | None = None,
        *,
        collaborations: CollaborationStore | None = None,
    ) -> None:
        """Bind separate product, Session, and collaboration stores."""
        self.database = database
        self.sessions = sessions
        self.endpoint = endpoint
        self.collaborations = (
            SqliteCollaborationStore(database.workspace / "collaboration.sqlite3")
            if collaborations is None
            else collaborations
        )

    def create(self, task: AgentTask) -> None:
        """Idempotently register product work before SDK execution can start."""
        with self.database.connect(write=True) as connection:
            existing = self.database.entity(connection, task.task_id)
            if existing is not None:
                saved = AgentTask.model_validate(existing)
                if (saved.project_id, saved.execution_id, saved.member_id, saved.session_id) != (
                    task.project_id,
                    task.execution_id,
                    task.member_id,
                    task.session_id,
                ):
                    raise ValueError("Work identity was rebound to different product ownership")
                return
            self.database.put(connection, "agent_task", task.task_id, task)
            self.database.emit(connection, task.project_id, "agent.task.updated", task.task_id, 1, {})

    def task(self, project_id: str, task_id: str) -> AgentTask:
        """Authorize a task before reading any SDK facts."""
        with self.database.connect() as connection:
            task = self.database.get(connection, task_id, AgentTask)
        if task.project_id != project_id:
            raise CanvasError(404, "resource_not_found", "任务不属于这个项目。")
        return task

    def project_work(self, task: AgentTask, work: WorkRecord) -> None:
        """Update the UI only when durable SDK facts change."""
        state = "accepted"
        output = None
        reason = work.reason
        if work.resolution == "unknown":
            state = "blocked"
        elif work.receipt is not None:
            state = work.receipt.state
            output = work.receipt.final_output
            reason = work.receipt.error_code or work.receipt.reason
        elif work.phase == "terminal":
            state = "failed"
        elif work.phase in {"running", "paused", "stopping"}:
            state = work.phase
        changes = {"state": state, "run_id": work.run_id, "output": output, "reason": reason}
        if all(getattr(task, key) == value for key, value in changes.items()):
            return
        with self.database.connect(write=True) as connection:
            current = self.database.get(connection, task.task_id, AgentTask)
            if all(getattr(current, key) == value for key, value in changes.items()):
                return
            updated = AgentTask.model_validate(
                {**current.model_dump(), **changes, "revision": current.revision + 1}
            )
            self.database.put(connection, "agent_task", task.task_id, updated)
            self.database.emit(
                connection, task.project_id, "agent.task.updated", task.task_id, updated.revision, {}
            )

    async def sync(self, project_id: str) -> CollaborationState | None:
        """Refresh projections from committed SDK state, leaving unchanged rows alone."""
        state = await self.collaborations.read(project_id)
        if state is None:
            return None
        with self.database.connect() as connection:
            tasks = self.database.records(connection, project_id, "agent_task", AgentTask)
        for task in tasks:
            work = state.works.get(task.task_id)
            if work is not None:
                self.project_work(task, work)
        return state

    async def recover(self) -> None:
        """Refresh persisted collaboration projections and retain historical read-only tasks."""
        with self.database.connect() as connection:
            projects = self.database.all_projects(connection)
            tasks = self.database.all_tasks(connection)
        for project in projects:
            await self.sync(project.project_id)
        for task in tasks:
            if task.scope_id is None and task.state in {"accepted", "running", "blocked"}:
                await self.reconcile(task.task_id)

    async def reconcile(self, task_id: str) -> None:
        """Read an original receipt; never recreate a lost invocation."""
        with self.database.connect() as connection:
            task = self.database.get(connection, task_id, AgentTask)
        if task.scope_id is not None:
            await self.sync(task.project_id)
            return
        snapshot = await Session(f"subagent:{task.task_id}", self.sessions).run_for_invocation(task.task_id)
        receipt = None if snapshot is None else snapshot.receipt
        changes = {
            "state": "blocked" if receipt is None else receipt.state,
            "run_id": task.run_id if receipt is None else receipt.run_id,
            "output": None if receipt is None else receipt.final_output,
            "reason": "执行中断，原调用结果待核实"
            if receipt is None
            else receipt.error_code or receipt.reason,
        }
        if all(getattr(task, key) == value for key, value in changes.items()):
            return
        with self.database.connect(write=True) as connection:
            updated = AgentTask.model_validate(
                {**task.model_dump(), **changes, "revision": task.revision + 1}
            )
            self.database.put(connection, "agent_task", task_id, updated)
            self.database.emit(
                connection, task.project_id, "agent.task.updated", task_id, updated.revision, {}
            )

    async def detail(self, project_id: str, task_id: str) -> TaskDetail:
        """Authorize one task and read its durable controls and input consumption."""
        await self.database.read_async(self.task, project_id, task_id)
        return (await self.details(project_id, {task_id}))[0]

    def _detail_records(
        self, project_id: str, task_ids: set[str]
    ) -> tuple[list[AgentTask], list[TaskControlRecord]]:
        """Read task and control records in one product snapshot."""
        with self.database.connect() as connection:
            tasks = [
                task
                for task in self.database.records(connection, project_id, "agent_task", AgentTask)
                if task.task_id in task_ids
            ]
            controls = self.database.records(connection, project_id, "task_control", TaskControlRecord)
            return tasks, controls

    async def details(self, project_id: str, task_ids: set[str]) -> list[TaskDetail]:
        """Batch a stream's task projections from one collaboration state and control read."""
        if not task_ids:
            return []
        state = await self.collaborations.read(project_id)
        tasks, controls = await self.database.read_async(self._detail_records, project_id, task_ids)
        endpoint = None if self.endpoint is None else self.endpoint(project_id)
        by_task: dict[str, list[TaskControlRecord]] = {}
        for control in controls:
            if control.task_id in task_ids and control.command.action == "followup":
                by_task.setdefault(control.task_id, []).append(control)
        details = []
        for task in tasks:
            work = None if state is None else state.works.get(task.task_id)
            messages: list[TaskMessageStatus] = []
            task_controls = by_task.get(task.task_id, [])
            for control in task_controls:
                result = control.result
                status = "pending"
                message_id = None if result is None else result.get("message_id")
                step_id = None
                if result is not None and not result.get("accepted"):
                    status = "rejected"
                message = (
                    state.messages.get(message_id)
                    if state is not None and isinstance(message_id, str)
                    else None
                )
                if message is not None:
                    if message.consumed_step_id is not None:
                        status, step_id = "consumed", message.consumed_step_id
                    elif endpoint is not None:
                        observed = await endpoint.message_status(message.message_id)
                        status, step_id = observed.state, observed.step_id
                    else:
                        # Historical reads have no owned endpoint. Report committed
                        # delivery facts without recreating the SDK's active-work rules.
                        status = (
                            "revoked" if message.revoked else "delivered" if message.delivered else "received"
                        )
                messages.append(
                    TaskMessageStatus.model_validate(
                        {
                            "command_id": control.command.command_id,
                            "text": control.command.text,
                            "state": status,
                            "message_id": message_id,
                            "step_id": step_id,
                        }
                    )
                )
            details.append(
                TaskDetail(
                    task=task,
                    can_followup=endpoint is not None
                    and work is not None
                    and work.gate_open
                    and work.phase == "running",
                    can_interrupt=endpoint is not None
                    and work is not None
                    and work.phase in {"running", "stopping"}
                    and work.run_id is not None,
                    messages=messages,
                )
            )
        return details
