import asyncio
from datetime import UTC, datetime

import pytest
from canvas.contracts.http.commands import Command, CreateProject, ResumeExecution, SendMessage
from canvas.domain.errors import CanvasError
from canvas.runtime.coordinator import Coordinator
from canvas.runtime.host import Owner, WorkspaceLock
from pleiad.models.errors import ModelPermissionError
from pleiad.runtime.limits import RunLimits
from pleiad.sessions.input import InputEnvelope
from pleiad.sessions.records import RunReceipt

from tests.conftest import ModelBoundary


def enqueue(projects, key="one"):
    project_id = projects.create(CreateProject(command_id=key, title=key)).result["project_id"]
    projects.send(
        project_id, SendMessage(command_id=f"{key}-msg", text="为这个商品整理方案", attachment_version_ids=[])
    )
    return project_id, projects.snapshot(project_id).executions[0]


def test_execution_persists_sdk_start_and_completion_timestamps(projects):
    project_id, execution = enqueue(projects)
    owner = Owner(projects, Coordinator(projects, None))
    owner.change(execution.execution_id, "running")
    owner.record_start(execution.execution_id, "run-timestamps", "2026-11-26T08:00:00+00:00")
    owner.finish(
        execution.execution_id,
        RunReceipt(
            run_id="run-timestamps",
            input_ids=(execution.message_id,),
            state="failed",
            reason="runtime_error",
            error_code="runtime.system_failure",
            completed_at=datetime.fromisoformat("2026-11-26T08:05:04+00:00"),
        ),
    )
    saved = projects.snapshot(project_id).executions[0]
    assert saved.started_at == datetime.fromisoformat("2026-11-26T08:00:00+00:00")
    assert saved.finished_at == datetime.fromisoformat("2026-11-26T08:05:04+00:00")


@pytest.mark.parametrize("code", ["context.compaction.failed", "context.window.exceeded"])
def test_context_failure_keeps_its_specific_reason_and_existing_messages(projects, tmp_path, code):
    project_id, execution = enqueue(projects)
    owner = Owner(projects, Coordinator(projects, None))
    owner.change(execution.execution_id, "running")
    owner.finish(
        execution.execution_id,
        RunReceipt(
            run_id="context-failure",
            input_ids=(execution.message_id,),
            state="failed",
            reason="runtime_error",
            error_code=code,
            completed_at=datetime.now(UTC),
        ),
    )
    snapshot = projects.snapshot(project_id)
    assert snapshot.executions[0].reason == code
    assert len(snapshot.messages) == 1
    assert snapshot.messages[0].message_id == execution.message_id


async def test_real_sdk_session_run_and_recovery_do_not_repeat_model(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = ModelBoundary()
    coordinator = Coordinator(projects, model)
    owner = Owner(projects, coordinator)
    assert coordinator.agent.tools == ()
    owner.change(execution.execution_id, "running")
    handle = await coordinator.start(projects.snapshot(project_id).project, execution)
    result = await handle.result()
    assert result.state == "succeeded"
    # Simulate a crash after the SDK committed but before the product transaction.
    recovered = Owner(projects, Coordinator(projects, model))
    await recovered.recover()
    await recovered.recover()
    snapshot = projects.snapshot(project_id)
    assert snapshot.executions[0].state == "succeeded"
    assert [m.role for m in snapshot.messages] == ["user", "assistant"]
    assert snapshot.messages[-1].text == "请提供商品已确认的容量与包装来源。"
    assert snapshot.executions[0].usage is not None
    assert len(model.requests) == 1


async def test_owner_projects_committed_model_failure_without_another_request(projects, monkeypatch):
    project_id, execution = enqueue(projects)
    model = ModelBoundary()
    original_stream = model.stream

    async def denied_stream(request):
        async for chunk in original_stream(request):
            yield chunk
            raise ModelPermissionError()

    monkeypatch.setattr(model, "stream", denied_stream)
    owner = Owner(projects, Coordinator(projects, model))
    await owner.execute(execution)
    failed = projects.snapshot(project_id).executions[0]
    assert failed.state == "failed"
    assert failed.reason == "model.permission.denied"
    assert failed.run_id
    assert len(model.requests) == 1


async def test_unknown_sdk_outcome_is_blocked_without_resubmission(projects, tmp_path):
    project_id, execution = enqueue(projects)
    coordinator = Coordinator(projects, ModelBoundary())
    owner = Owner(projects, coordinator)
    owner.change(execution.execution_id, "running")
    session = coordinator.session(projects.snapshot(project_id).project)
    await session.enqueue(
        InputEnvelope(input_id=execution.message_id, kind="user", source="test", content="test")
    )
    await session.store.start(
        session.session_id,
        invocation_id=execution.invocation_id,
        parameters_digest="a" * 64,
        input_ids=(execution.message_id,),
        input_mode="batch",
        agent_id="canvas-coordinator",
        parent_run_id=None,
    )
    await owner.recover()
    assert projects.snapshot(project_id).executions[0].reason == "invocation_outcome_unknown"
    assert coordinator.model.requests == []


async def test_unconfigured_model_blocks_and_configuration_recovers_input(projects, tmp_path):
    project_id, execution = enqueue(projects)
    owner = Owner(projects, Coordinator(projects, None))
    await owner.execute(execution)
    assert projects.snapshot(project_id).executions[0].reason == "model_not_configured"
    configured = Owner(projects, Coordinator(projects, ModelBoundary()))
    await configured.recover()
    current = projects.snapshot(project_id).executions[0]
    assert current.state == "queued"
    await configured.execute(current)
    assert projects.snapshot(project_id).executions[0].state == "succeeded"


async def test_shutdown_cancels_owned_sdk_and_persists_terminal_receipt(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = ModelBoundary(asyncio.Event())
    owner = Owner(projects, Coordinator(projects, model))
    task = asyncio.create_task(owner.execute(execution))
    await asyncio.wait_for(model.started.wait(), timeout=3)
    await owner.shutdown()
    await task
    snapshot = projects.snapshot(project_id)
    assert snapshot.executions[0].state == "cancelled"
    assert len(snapshot.messages) == 1


async def test_distinct_project_sessions_can_progress_concurrently(projects, tmp_path):
    first, one = enqueue(projects)
    second, two = enqueue(projects, "two")
    gate = asyncio.Event()
    model = ModelBoundary(gate)
    coordinator = Coordinator(projects, model)
    owner = Owner(projects, coordinator)
    task1 = asyncio.create_task(owner.execute(one))
    await asyncio.wait_for(model.started.wait(), timeout=3)
    model.started.clear()
    task2 = asyncio.create_task(owner.execute(two))
    await asyncio.wait_for(model.started.wait(), timeout=3)
    assert len(model.requests) == 2
    gate.set()
    await asyncio.gather(task1, task2)
    assert projects.snapshot(first).executions[0].state == "succeeded"
    assert projects.snapshot(second).executions[0].state == "succeeded"


async def test_model_change_keeps_accepted_binding_and_original_command_receipt(projects, tmp_path):
    project_id = projects.create(CreateProject(command_id="create", title="Cup")).result["project_id"]
    active = {"configuration_id": "configuration-one", "fingerprint": "fingerprint-one"}

    def bind(connection):
        assert connection.in_transaction
        return active["configuration_id"], active["fingerprint"]

    command = SendMessage(command_id="first", text="First request", attachment_version_ids=[])
    receipt = projects.send(project_id, command, bind_model=bind)
    first = projects.snapshot(project_id).executions[0]
    gate = asyncio.Event()
    original = ModelBoundary(gate)
    replacement = ModelBoundary()
    models = {"configuration-one": original, "configuration-two": replacement}

    def lookup(execution):
        return models[execution.model_configuration_id], RunLimits(max_model_steps=1, max_output_tokens=128)

    coordinator = Coordinator(projects, None, lookup)
    owner = Owner(projects, coordinator)
    running = asyncio.create_task(owner.execute(first))
    await asyncio.wait_for(original.started.wait(), timeout=3)
    active.update(configuration_id="configuration-two", fingerprint="fingerprint-two")
    duplicate = projects.send(project_id, command, bind_model=bind)
    assert duplicate.duplicate is True
    assert duplicate.result == receipt.result
    projects.send(
        project_id,
        SendMessage(command_id="second", text="Second request", attachment_version_ids=[]),
        bind_model=bind,
    )
    gate.set()
    await running
    second = projects.snapshot(project_id).executions[1]
    await owner.execute(second)
    snapshot = projects.snapshot(project_id)
    assert [execution.model_configuration_id for execution in snapshot.executions] == [
        "configuration-one",
        "configuration-two",
    ]
    assert all(execution.state == "succeeded" for execution in snapshot.executions)
    assert len(original.requests) == len(replacement.requests) == 1
    assert (
        coordinator.bindings["configuration-one"][0].name != coordinator.bindings["configuration-two"][0].name
    )
    await coordinator.close()


async def test_restored_credential_resumes_original_binding_without_duplicate_submission(projects, tmp_path):
    project_id = projects.create(CreateProject(command_id="create", title="Cup")).result["project_id"]
    projects.send(
        project_id,
        SendMessage(command_id="send", text="Prepare copy", attachment_version_ids=[]),
        bind_model=lambda connection: ("original-config", "original-fingerprint"),
    )
    model = ModelBoundary()
    credential = {"available": False}

    def lookup(execution):
        if not credential["available"]:
            raise CanvasError(503, "credential_store_unavailable", "Unlock Keychain")
        assert execution.model_configuration_id == "original-config"
        return model, RunLimits(max_model_steps=1, max_output_tokens=128)

    coordinator = Coordinator(projects, None, lookup)
    owner = Owner(projects, coordinator)
    initial = projects.snapshot(project_id).executions[0]
    await owner.execute(initial)
    blocked = projects.snapshot(project_id).executions[0]
    assert blocked.reason == "credential_store_unavailable"
    assert model.requests == []
    credential["available"] = True
    command = ResumeExecution(command_id="continue", expected_revision=blocked.revision)
    receipt = await owner.resume(
        project_id,
        initial.execution_id,
        command,
        bind_model=lambda connection: ("new-default", "new-fingerprint"),
    )
    queued = projects.snapshot(project_id).executions[0]
    assert queued.model_configuration_id == "original-config"
    assert queued.invocation_id == initial.invocation_id
    await owner.execute(queued)
    final = projects.snapshot(project_id).executions[0]
    assert final.state == "succeeded"
    assert final.model_binding_fingerprint == "original-fingerprint"
    replay = await owner.resume(project_id, initial.execution_id, command)
    assert replay.duplicate is True
    assert replay.result == receipt.result
    assert len(model.requests) == 1
    with pytest.raises(CanvasError) as error:
        await owner.resume(
            project_id,
            initial.execution_id,
            ResumeExecution(command_id="new-continue", expected_revision=final.revision),
        )
    assert error.value.code == "state_conflict"
    await coordinator.close()


async def test_historical_unbound_input_can_be_explicitly_bound_before_sdk_acceptance(projects, tmp_path):
    project_id, initial = enqueue(projects)
    model = ModelBoundary()
    coordinator = Coordinator(
        projects,
        None,
        lambda execution: (model, RunLimits(max_model_steps=1, max_output_tokens=128)),
    )
    owner = Owner(projects, coordinator)
    await owner.execute(initial)
    blocked = projects.snapshot(project_id).executions[0]
    assert blocked.reason == "model_not_configured"
    await owner.resume(
        project_id,
        initial.execution_id,
        ResumeExecution(command_id="bind-and-continue", expected_revision=blocked.revision),
        bind_model=lambda connection: ("first-config", "first-fingerprint"),
    )
    bound = projects.snapshot(project_id).executions[0]
    assert bound.model_configuration_id == "first-config"
    assert bound.invocation_id == initial.invocation_id
    await owner.execute(bound)
    assert projects.snapshot(project_id).executions[0].state == "succeeded"
    assert len(model.requests) == 1
    await coordinator.close()


def test_workspace_lock_rejects_second_owner_and_releases(tmp_path):
    first = WorkspaceLock(tmp_path)
    second = WorkspaceLock(tmp_path)
    first.acquire()
    try:
        with pytest.raises(RuntimeError, match="Another Canvas"):
            second.acquire()
    finally:
        first.release()
    second.acquire()
    second.release()


async def test_cancel_queued_is_idempotent_and_never_calls_model(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = ModelBoundary()
    owner = Owner(projects, Coordinator(projects, model))
    command = Command(command_id="stop-queued")
    receipt = owner.cancel(project_id, execution.execution_id, command)
    assert receipt.result["state"] == "cancelled"
    assert owner.cancel(project_id, execution.execution_id, command).duplicate
    await owner.execute(execution)
    assert model.requests == []
    assert projects.snapshot(project_id).executions[0].reason == "user_cancelled"
    await owner.coordinator.close()


async def test_cancel_during_configuration_does_not_start_sdk(projects, tmp_path):
    project_id, execution = enqueue(projects)
    entered, release = asyncio.Event(), asyncio.Event()
    model = ModelBoundary()
    coordinator = Coordinator(projects, model)
    original = coordinator.binding

    async def delayed_binding(current):
        entered.set()
        await release.wait()
        return await original(current)

    coordinator.binding = delayed_binding
    owner = Owner(projects, coordinator)
    run = asyncio.create_task(owner.execute(execution))
    await asyncio.wait_for(entered.wait(), timeout=3)
    owner.cancel(project_id, execution.execution_id, Command(command_id="stop-binding"))
    release.set()
    await asyncio.wait_for(run, timeout=3)
    assert projects.snapshot(project_id).executions[0].state == "cancelled"
    assert model.requests == []
    await coordinator.close()


async def test_cancel_live_run_then_send_next_turn(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = ModelBoundary(asyncio.Event())
    owner = Owner(projects, Coordinator(projects, model))
    run = asyncio.create_task(owner.execute(execution))
    await asyncio.wait_for(model.started.wait(), timeout=3)
    command = Command(command_id="stop-live")
    assert owner.cancel(project_id, execution.execution_id, command).result["state"] == "cancelling"
    assert owner.cancel(project_id, execution.execution_id, command).duplicate
    await asyncio.wait_for(run, timeout=3)
    stopped = projects.snapshot(project_id)
    assert stopped.executions[0].state == "cancelled"
    assert stopped.executions[0].reason == "user_cancelled"
    assert len(stopped.messages) == 1
    assert owner.handles == owner.cancellations == {}
    model.gate.set()
    projects.send(project_id, SendMessage(command_id="next", text="改成白色背景", attachment_version_ids=[]))
    await owner.execute(projects.snapshot(project_id).executions[-1])
    assert projects.snapshot(project_id).executions[-1].state == "succeeded"
    await owner.coordinator.close()


async def test_recover_cancel_request_before_sdk_acceptance(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = ModelBoundary()
    owner = Owner(projects, Coordinator(projects, model))
    owner.change(execution.execution_id, "running")
    owner.cancel(project_id, execution.execution_id, Command(command_id="stop-before-crash"))
    await owner.recover()
    await owner.recover()
    assert projects.snapshot(project_id).executions[0].state == "cancelled"
    assert model.requests == []
    await owner.coordinator.close()


async def test_completed_sdk_receipt_wins_late_cancel_request(projects, tmp_path):
    project_id, execution = enqueue(projects)
    coordinator = Coordinator(projects, ModelBoundary())
    owner = Owner(projects, coordinator)
    owner.change(execution.execution_id, "running")
    handle = await coordinator.start(projects.snapshot(project_id).project, execution)
    result = await handle.result()
    owner.cancel(project_id, execution.execution_id, Command(command_id="late-stop"))
    owner.finish(execution.execution_id, result.receipt)
    owner.finish(execution.execution_id, result.receipt)
    state = projects.snapshot(project_id)
    assert state.executions[0].state == "succeeded"
    assert len(state.messages) == 2
    await coordinator.close()
