import asyncio
import fcntl
from collections.abc import Callable
from pathlib import Path
from typing import BinaryIO

from pleiad.runtime.handle import RunHandle
from pleiad.runtime.result import RunResult
from pleiad.sessions.records import RunReceipt

from app.agents.runtime.coordinator import Coordinator
from app.core.db.connection import Connection
from app.core.exceptions import CanvasError
from app.core.types import JsonMap, identity
from app.domains.assets.models import AssetVersion
from app.domains.conversations.a2ui_repo import close_surface, surface_for_execution
from app.domains.conversations.a2ui_service import (
    SURFACE_GUIDANCE,
    Clarifications,
    fallback_definition,
    newer_user_turn,
)
from app.domains.conversations.execution_models import Execution, ExecutionState
from app.domains.conversations.models import Message
from app.domains.projects.commands import Command, ResumeExecution
from app.domains.projects.creative_models import SavedBrief
from app.domains.projects.models import Project
from app.domains.projects.responses import Receipt
from app.domains.projects.service import Projects


class WorkspaceLock:
    """Fence the workspace to one API and execution-owner process."""

    def __init__(self, workspace: Path) -> None:
        """Select the workspace lock file managed by the operating system."""
        self.path = workspace / "owner.lock"
        self.stream: BinaryIO | None = None

    def acquire(self) -> None:
        """Take a nonblocking OS lock or fail startup if another owner exists."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        stream = self.path.open("a+b")
        try:
            fcntl.flock(stream, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            stream.close()
            raise RuntimeError("Another Canvas owner is using this workspace") from error
        self.stream = stream

    def release(self) -> None:
        """Close the held file descriptor and release workspace ownership."""
        if self.stream is not None:
            self.stream.close()
            self.stream = None


class Owner:
    """Schedule persisted conversation jobs with one writer per project Session."""

    def __init__(self, projects: Projects, coordinator: Coordinator) -> None:
        """Bind durable product state, the SDK coordinator, and local scheduling limits."""
        self.projects = projects
        self.database = projects.database
        self.coordinator = coordinator
        self.wake = asyncio.Event()
        self.stopping = asyncio.Event()
        self.slots = asyncio.Semaphore(4)
        self.handles: dict[str, RunHandle] = {}
        self.cancellations: dict[str, asyncio.Event] = {}

    def pending(self) -> list[Execution]:
        """Read queued jobs in acceptance order from the authoritative database."""
        with self.database.connect() as connection:
            return [item for item in self.database.all_executions(connection) if item.state == "queued"]

    def change(self, execution_id: str, state: ExecutionState, reason: str | None = None) -> Execution:
        """Commit a validated product transition and corresponding product event."""
        with self.database.connect(write=True) as connection:
            current = self.database.get(connection, execution_id, Execution)
            updated = current.transition(state, reason=reason)
            if state in {"blocked", "cancelled"}:
                surface = surface_for_execution(self.database, connection, current.project_id, execution_id)
                if surface is not None and surface.state == "open":
                    close_surface(self.database, connection, surface, state="superseded")
            self.database.put(connection, "execution", execution_id, updated)
            self.database.emit(
                connection,
                updated.project_id,
                "execution.updated",
                execution_id,
                updated.revision,
                {"state": state},
            )
            return updated

    def record_start(self, execution_id: str, run_id: str, started_at: str) -> Execution:
        """Persist the SDK run identity and admission time before awaiting its outcome."""
        with self.database.connect(write=True) as connection:
            current = self.database.get(connection, execution_id, Execution)
            updated = current.record_start(run_id, started_at)
            self.database.put(connection, "execution", execution_id, updated)
            self.database.emit(
                connection,
                updated.project_id,
                "execution.updated",
                execution_id,
                updated.revision,
                {"state": updated.state},
            )
            return updated

    def finish(self, execution_id: str, receipt: RunReceipt, started_at: str | None = None) -> None:
        """Project a terminal SDK receipt and its reply exactly once into product state."""
        with self.database.connect(write=True) as connection:
            current = self.database.get(connection, execution_id, Execution)
            if current.state not in {"running", "cancelling"}:
                return
            if receipt.state == "cancelled" and current.state != "cancelling":
                current = current.transition("cancelling", reason=receipt.reason)
                self.database.emit(
                    connection,
                    current.project_id,
                    "execution.updated",
                    execution_id,
                    current.revision,
                    {"state": "cancelling"},
                )
            brief = self.database.find(connection, f"brief_{current.project_id}", SavedBrief)
            surface = surface_for_execution(self.database, connection, current.project_id, execution_id)
            clarifying = surface is not None or (
                brief is not None
                and brief.execution_id == execution_id
                and brief.brief.status == "needs_input"
            )
            can_wait = (
                receipt.state == "succeeded"
                and current.state == "running"
                and clarifying
                and not newer_user_turn(self.projects, connection, current)
            )
            if can_wait and surface is None and brief is not None:
                surface = Clarifications(self.projects).publish(
                    connection, current, fallback_definition(brief.brief.open_questions)
                )
            awaiting_input = can_wait and surface is not None and surface.state == "open"
            if surface is not None and surface.state == "open" and not awaiting_input:
                close_surface(self.database, connection, surface, state="superseded")
            reason = receipt.error_code or receipt.reason
            if awaiting_input:
                reason = "user_information_required"
            elif receipt.state == "succeeded" and surface is not None:
                if surface.state == "submitted":
                    reason = "user_replied"
                elif surface.state == "dismissed":
                    reason = "clarification_dismissed"
            updated = current.transition(
                "waiting_input" if awaiting_input else receipt.state,
                reason=reason,
                run_id=receipt.run_id,
                usage=receipt.usage.model_dump(mode="json"),
                started_at=current.started_at.isoformat() if current.started_at is not None else started_at,
                finished_at=receipt.completed_at.isoformat(),
            )
            project = self.database.get(connection, current.project_id, Project)
            if receipt.state == "succeeded" and (not clarifying or awaiting_input):
                text = SURFACE_GUIDANCE if awaiting_input else receipt.final_output
                if not text.strip():
                    raise ValueError("A successful conversation receipt must contain a reply")
                message = Message(
                    message_id=identity("msg"),
                    project_id=project.project_id,
                    chat_sequence=project.chat_sequence + 1,
                    role="assistant",
                    text=text,
                    attachment_version_ids=[
                        version.asset_version_id
                        for version in self.database.records(
                            connection, project.project_id, "asset_version", AssetVersion
                        )
                        if version.provenance.get("execution_id") == execution_id
                        and version.role == "generated"
                    ],
                    execution_id=execution_id,
                )
                self.database.put(connection, "message", message.message_id, message)
                self.database.put(
                    connection,
                    "project",
                    project.project_id,
                    project.model_copy(update={"chat_sequence": message.chat_sequence}),
                )
                self.database.emit(
                    connection, project.project_id, "message.created", message.message_id, 1, {}
                )
            self.database.put(connection, "execution", execution_id, updated)
            self.database.emit(
                connection,
                current.project_id,
                "execution.updated",
                execution_id,
                updated.revision,
                {"state": updated.state},
            )

    async def recover(self) -> None:
        """Reconcile interrupted invocations without blindly repeating model requests."""
        await self.coordinator.recover()
        with self.database.connect() as connection:
            executions = self.database.all_executions(connection)
        for execution in executions:
            if (
                execution.state == "blocked"
                and execution.reason == "model_not_configured"
                and self.coordinator.agent is not None
            ):
                self.change(execution.execution_id, "queued")
                continue
            if execution.state not in {"running", "cancelling"}:
                continue
            with self.database.connect() as connection:
                project = self.database.get(connection, execution.project_id, Project)
            snapshot = await self.coordinator.session(project).run_for_invocation(execution.invocation_id)
            if snapshot is None:
                if execution.state == "cancelling":
                    self.change(execution.execution_id, "cancelled", "user_cancelled")
                else:
                    self.change(execution.execution_id, "blocked", "owner_interrupted_before_sdk_acceptance")
            elif snapshot.receipt is not None:
                self.finish(
                    execution.execution_id,
                    snapshot.receipt,
                    snapshot.accepted_at.isoformat(),
                )
            else:
                self.change(execution.execution_id, "blocked", "invocation_outcome_unknown")

    async def execute(self, execution: Execution) -> None:
        """Own one conversation through configuration checks, SDK execution, and settlement."""
        async with self.slots:
            if self.stopping.is_set():
                return
            with self.database.connect() as connection:
                latest = self.database.get(connection, execution.execution_id, Execution)
            if latest.state != "queued":
                return
            current = self.change(execution.execution_id, "running")
            cancellation = self.cancellations[current.execution_id] = asyncio.Event()
            try:
                await self._execute(current, cancellation)
            finally:
                self.handles.pop(current.execution_id, None)
                self.cancellations.pop(current.execution_id, None)

    def _cancel_before_start(self, execution_id: str) -> bool:
        """Settle a stop request before the SDK has accepted this invocation."""
        with self.database.connect() as connection:
            current = self.database.get(connection, execution_id, Execution)
        if current.state == "cancelling":
            self.change(execution_id, "cancelled", "user_cancelled")
            return True
        return current.state != "running"

    async def _execute(self, current: Execution, cancellation: asyncio.Event) -> None:
        """Keep cancellation inside the execution lifetime, including SDK child cleanup."""
        try:
            binding = await self.coordinator.binding(current)
        except CanvasError as error:
            if not self._cancel_before_start(current.execution_id):
                self.change(current.execution_id, "blocked", error.code)
            return
        if self._cancel_before_start(current.execution_id):
            return
        if binding is None:
            self.change(current.execution_id, "blocked", "model_not_configured")
            return
        if self.stopping.is_set():
            self.change(current.execution_id, "blocked", "owner_interrupted_before_sdk_acceptance")
            return
        with self.database.connect() as connection:
            project = self.database.get(connection, current.project_id, Project)
        session_state = await self.coordinator.session(project).store.snapshot(project.main_session_id)
        if self._cancel_before_start(current.execution_id):
            return
        if session_state.current_run_id is not None:
            self.change(current.execution_id, "blocked", "main_session_requires_reconciliation")
            return
        handle = await self.coordinator.start(project, current)
        run_snapshot = await handle.session.store.run(handle.session.session_id, handle.run_id)
        self.record_start(current.execution_id, handle.run_id, run_snapshot.accepted_at.isoformat())
        self.handles[current.execution_id] = handle

        async def stop_when_requested() -> None:
            await cancellation.wait()
            await handle.cancel(reason="user_cancelled")

        try:
            async with handle, asyncio.TaskGroup() as group:
                watcher = group.create_task(stop_when_requested())
                try:
                    if self.stopping.is_set():
                        await handle.cancel(reason="owner_shutdown")
                    result = await handle.result()
                finally:
                    watcher.cancel()
        except Exception:
            # The SDK may commit a failure receipt and then re-raise the provider error.
            snapshot = await handle.session.store.run(handle.session.session_id, handle.run_id)
            if snapshot.receipt is None or snapshot.receipt.state != "failed":
                raise
            result = RunResult(snapshot.receipt)
        await self.coordinator.task_records.sync(current.project_id)
        if isinstance(result, RunResult):
            self.finish(
                current.execution_id,
                result.receipt,
                run_snapshot.accepted_at.isoformat(),
            )
        else:
            self.change(current.execution_id, "blocked", "unexpected_sdk_suspension")

    def cancel(self, project_id: str, execution_id: str, command: Command) -> Receipt:
        """Persist an idempotent stop request before signalling the owned SDK run."""

        def mutate(connection: Connection) -> JsonMap:
            self.projects.project(connection, project_id)
            current = self.database.get(connection, execution_id, Execution)
            if current.project_id != project_id:
                raise CanvasError(404, "resource_not_found", "执行不属于这个项目。")
            if current.state in {"succeeded", "partial", "failed", "cancelled", "cancelling"}:
                return current.model_dump(mode="json")
            if current.state == "blocked":
                raise CanvasError(409, "state_conflict", "执行已暂停，请先核实原调用。")
            updated = current.transition("cancelling", reason="user_cancelled")
            surface = surface_for_execution(self.database, connection, project_id, execution_id)
            if surface is not None and surface.state == "open":
                close_surface(self.database, connection, surface, state="superseded")
            self.database.emit(
                connection,
                project_id,
                "execution.updated",
                execution_id,
                updated.revision,
                {"state": "cancelling"},
            )
            if current.state in {"queued", "waiting_input"}:
                updated = updated.transition("cancelled", reason="user_cancelled")
                self.database.emit(
                    connection,
                    project_id,
                    "execution.updated",
                    execution_id,
                    updated.revision,
                    {"state": "cancelled"},
                )
            self.database.put(connection, "execution", execution_id, updated)
            return updated.model_dump(mode="json")

        receipt = self.database.command(
            command.command_id,
            f"POST /projects/{project_id}/executions/{execution_id}/cancel",
            command.model_dump(mode="json"),
            mutate,
        )
        if signal := self.cancellations.get(execution_id):
            signal.set()
        self.wake.set()
        return receipt

    async def resume(
        self,
        project_id: str,
        execution_id: str,
        command: ResumeExecution,
        *,
        bind_model: Callable[[Connection], tuple[str, str]] | None = None,
    ) -> Receipt:
        """Continue pre-acceptance work with its original model and invocation identity.

        Args:
            project_id: Owning project identity.
            execution_id: Existing blocked product execution.
            command: Stable continuation command and expected execution revision.
            bind_model: First binding for historical inputs that never reached the SDK.

        Returns:
            The durable continuation receipt, reused for an identical retry.

        Raises:
            CanvasError: If the execution changed, is outside the project, or has
                already reached SDK acceptance and requires reconciliation.
        """
        payload = command.model_dump(mode="json")
        scope = f"POST /projects/{project_id}/executions/{execution_id}/resume"
        digest = self.database.command_digest(scope, payload)
        with self.database.connect() as connection:
            replay = self.database.replay(connection, command.command_id, digest)
            if replay is not None:
                return replay
            project = self.projects.project(connection, project_id)
            original = self.database.get(connection, execution_id, Execution)
            if original.project_id != project_id:
                raise CanvasError(404, "resource_not_found", "执行不属于这个项目。")
        run_snapshot = await self.coordinator.session(project).run_for_invocation(original.invocation_id)

        def mutate(connection: Connection) -> JsonMap:
            self.projects.project(connection, project_id, writable=True)
            current = self.database.get(connection, execution_id, Execution)
            if current.revision != command.expected_revision:
                raise CanvasError(409, "revision_conflict", "执行状态已更新，请重新核对。")
            if current.state != "blocked" or current.reason not in {
                "model_not_configured",
                "credential_missing",
                "credential_store_unavailable",
                "owner_interrupted_before_sdk_acceptance",
            }:
                raise CanvasError(409, "state_conflict", "当前执行需要先核实原调用。")
            if run_snapshot is not None:
                raise CanvasError(409, "operation_unknown", "原调用已有 SDK 记录，请先核实结果。")
            changes: JsonMap = {"reason": None}
            if current.model_configuration_id is None and bind_model is not None:
                configuration_id, fingerprint = bind_model(connection)
                changes.update(model_configuration_id=configuration_id, model_binding_fingerprint=fingerprint)
            updated = current.transition("queued", **changes)
            self.database.put(connection, "execution", execution_id, updated)
            self.database.emit(
                connection,
                project_id,
                "execution.updated",
                execution_id,
                updated.revision,
                {"state": "queued"},
            )
            return updated.model_dump(mode="json")

        receipt = self.database.command(
            command.command_id,
            scope,
            payload,
            mutate,
        )
        self.wake.set()
        return receipt

    async def run(self) -> None:
        """Continuously scan durable work while allowing distinct projects to progress."""
        await self.recover()
        tasks: dict[str, asyncio.Task[None]] = {}
        async with asyncio.TaskGroup() as group:
            while not self.stopping.is_set():
                self.coordinator.check_scopes()
                self.wake.clear()
                for execution in await self.database.read_async(self.pending):
                    prior = tasks.get(execution.project_id)
                    if prior is None or prior.done():
                        tasks[execution.project_id] = group.create_task(self.execute(execution))
                try:
                    await asyncio.wait_for(self.wake.wait(), timeout=0.5)
                except TimeoutError:
                    continue

    def stop(self) -> None:
        """Stop new admissions and wake the owner so it can await active jobs."""
        self.stopping.set()
        self.wake.set()

    async def shutdown(self) -> None:
        """Stop admission, cancel live SDK handles, and settle their persisted receipts."""
        self.stop()
        for execution_id, handle in tuple(self.handles.items()):
            receipt = (await handle.cancel(reason="owner_shutdown")).receipt
            self.finish(execution_id, receipt)
