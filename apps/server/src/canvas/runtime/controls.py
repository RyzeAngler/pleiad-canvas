from collections.abc import Awaitable, Callable

from pleiad.orchestration.collaboration.contracts import InterruptRequest, MessageRequest
from pleiad.orchestration.collaboration.errors import CollaborationConflict
from pleiad.sessions.input import InputEnvelope
from pleiad.sessions.store import complete_owned

from canvas.contracts.http.commands import ControlTask, TaskControlRecord
from canvas.contracts.http.responses import Receipt
from canvas.domain.common import JsonMap
from canvas.domain.errors import CanvasError
from canvas.domain.projects import Project
from canvas.infrastructure.persistence.connection import Connection
from canvas.runtime.collaboration import ProjectCollaboration
from canvas.runtime.tasks import TaskRecords


class TaskControls:
    """Bridge exact-run HTTP controls to the SDK's durable command receipts."""

    def __init__(
        self, records: TaskRecords, scope: Callable[[Project], Awaitable[ProjectCollaboration]]
    ) -> None:
        """Bind trusted product ownership and service-owned SDK scopes."""
        self.records = records
        self.scope = scope
        self.database = records.database

    async def execute(self, project_id: str, task_id: str, command: ControlTask) -> Receipt:
        """Finish accepted control settlement even if the HTTP client disconnects."""
        return await complete_owned(self.execute_owned(project_id, task_id, command))

    async def execute_owned(self, project_id: str, task_id: str, command: ControlTask) -> Receipt:
        """Persist intent before SDK submission and replay its exact route after transport loss."""
        task = self.records.task(project_id, task_id)
        path = f"POST /projects/{project_id}/tasks/{task_id}/control"
        payload = command.model_dump(mode="json")
        digest = self.database.command_digest(path, payload)
        key = f"task-control:{command.command_id}"
        with self.database.connect(write=True) as connection:
            replay = self.database.replay(connection, command.command_id, digest)
            if replay is not None:
                return replay
            intent = self.database.find(connection, key, TaskControlRecord)
            if intent is not None:
                if intent.digest != digest:
                    raise CanvasError(409, "command_conflict", "该请求标识已用于其他操作。")
            else:
                if task.member_id is None or task.scope_id is None:
                    raise CanvasError(409, "historical_task", "历史临时任务仅支持查看，请在主对话继续。")
                intent = TaskControlRecord(
                    project_id=project_id, task_id=task_id, command=command, digest=digest
                )
                self.database.put(connection, "task_control", key, intent)
            project = self.database.get(connection, project_id, Project)
            if project.archived_at is not None:
                raise CanvasError(409, "project_archived", "项目已归档。")
        scope = await self.scope(project)
        state = await self.records.collaborations.read(project_id)
        if state is None or task_id not in state.works:
            raise CanvasError(409, "reconciliation_required", "缺少原任务记录，请先核实原调用。")
        work = state.works[task_id]
        # No new work is authorized here. Exact-run followup can only reuse the original budget.
        authority = work.proposal.authority.model_copy(update={"call_id": f"canvas:{command.command_id}"})
        try:
            if command.action == "followup":
                accepted = await scope.group.root.followup(
                    MessageRequest(
                        request_id=f"canvas:{command.command_id}",
                        member_id=work.proposal.member_id,
                        expected_run_id=command.expected_run_id,
                        content=InputEnvelope(
                            input_id=command.command_id, kind="user", source="canvas", content=command.text
                        ),
                    ),
                    authority,
                )
            else:
                accepted = await scope.group.root.interrupt(
                    InterruptRequest(
                        request_id=f"canvas:{command.command_id}",
                        member_id=work.proposal.member_id,
                        expected_work_id=task_id,
                        expected_run_id=command.expected_run_id,
                    ),
                    authority,
                )
        except CollaborationConflict as error:
            raise CanvasError(
                409, "task_not_active", "任务已结束、暂停或期限已到，请刷新后在主对话继续。"
            ) from error
        await self.records.sync(project_id)
        result = accepted.model_dump(mode="json")

        def save(connection: Connection) -> JsonMap:
            self.database.put(connection, "task_control", key, intent.model_copy(update={"result": result}))
            self.database.emit(connection, project_id, "agent.control.updated", task_id, 1, {})
            return result

        return self.database.command(command.command_id, path, payload, save)
