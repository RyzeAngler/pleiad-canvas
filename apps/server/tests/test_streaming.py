import asyncio
import json
from datetime import UTC, datetime

import pytest
from canvas.api.routes.events import event_router
from canvas.application.model_settings.service import ModelManagement
from canvas.contracts.events import ProjectEvent
from canvas.contracts.http.commands import CreateProject, SendMessage
from canvas.contracts.http.model_settings import TestModel as ModelTestCommand
from canvas.domain.tasks import AgentTask
from canvas.runtime.coordinator import Coordinator
from canvas.runtime.host import Owner
from canvas.runtime.notifications import ProjectUpdates
from canvas.streaming.cursor import InvalidCursor, ProjectCursor
from canvas.streaming.projects import TASK_HISTORY, ProjectStream
from pleiad.events.runtime import RunCompletedEvent
from pleiad.models.openai.response import OpenAIStreamChoice, OpenAIStreamChunk, OpenAIStreamDelta
from pleiad.sessions.input import InputEnvelope
from pleiad.sessions.records import RunReceipt
from pydantic import TypeAdapter
from starlette.datastructures import State

from tests.conftest import ModelBoundary
from tests.test_agent_tasks import DelegatingModel
from tests.test_model_management import MemoryCredentials, PassingProbe, save_command
from tests.test_owner import enqueue


def decode_frame(value):
    fields = dict(line.split(": ", 1) for line in value.strip().splitlines())
    return fields["event"], json.loads(fields["data"]), fields.get("id")


async def collect(observer):
    return [decode_frame(value) async for value in observer.collect()]


class ChunkedModel(ModelBoundary):
    def __init__(self):
        super().__init__()
        self.release = asyncio.Event()
        self.first_chunk = asyncio.Event()

    async def stream(self, request):
        self.requests.append(request)
        yield OpenAIStreamChunk(
            model=self.model,
            choices=(OpenAIStreamChoice(delta=OpenAIStreamDelta(content="第一段")),),
        )
        self.first_chunk.set()
        await self.release.wait()
        yield OpenAIStreamChunk(
            model=self.model,
            choices=(OpenAIStreamChoice(delta=OpenAIStreamDelta(content="，最后一段")),),
        )
        yield OpenAIStreamChunk(
            model=self.model,
            choices=(OpenAIStreamChoice(delta=OpenAIStreamDelta(), finish_reason="stop"),),
        )


async def test_sdk_stream_reconnect_preserves_message_identity_and_does_not_cancel_owner(projects, tmp_path):
    project_id, execution = enqueue(projects)
    initial = projects.snapshot(project_id)
    model = ChunkedModel()
    coordinator = Coordinator(projects, model)
    run = asyncio.create_task(Owner(projects, coordinator).execute(execution))
    try:
        await asyncio.wait_for(model.first_chunk.wait(), 5)
        stream = ProjectStream(
            projects.database,
            coordinator.sessions,
            coordinator.task_records,
            ProjectCursor(project_id, initial.event_sequence),
        )
        first = await collect(stream)
        deltas = [
            data
            for name, data, _ in first
            if name == "run.event" and data["event"]["kind"] == "message.text.delta"
        ]
        assert [item["event"]["delta"] for item in deltas] == ["第一段"]
        assert deltas[0]["event"]["schema_version"] == 1
        message_id = deltas[0]["event"]["message_id"]
        assert deltas[0]["event"]["step_id"]
        assert deltas[0]["execution_id"] == execution.execution_id
        assert not run.done()
        cursor = ProjectCursor.decode(first[-1][2], project_id)
        # Drop the observer while the service-owned SDK Run remains blocked in the model.
        del stream
        model.release.set()
        await asyncio.wait_for(run, 5)
        recovered = Coordinator(projects, None)
        resumed = await collect(
            ProjectStream(projects.database, recovered.sessions, recovered.task_records, cursor)
        )
        run_events = [data for name, data, _ in resumed if name == "run.event"]
        assert [
            item["event"]["delta"] for item in run_events if item["event"]["kind"] == "message.text.delta"
        ] == ["，最后一段"]
        completed = next(item["event"] for item in run_events if item["event"]["kind"] == "message.completed")
        assert completed["message"]["message_id"] == message_id
        assert completed["message"]["content"] == "第一段，最后一段"
        assert run_events[-1]["event"]["kind"] == "run.completed"
        assert len(model.requests) == 1
        assert (
            await collect(
                ProjectStream(
                    projects.database,
                    recovered.sessions,
                    recovered.task_records,
                    ProjectCursor.decode(resumed[-1][2], project_id),
                )
            )
            == []
        )
        for name, payload, _ in first + resumed:
            if name in {"run.event", "product.changed", "task.detail"}:
                TypeAdapter(ProjectEvent).validate_python(payload)
        await recovered.close()
    finally:
        model.release.set()
        await run
        await coordinator.close()


async def test_main_and_child_sdk_journals_replay_without_flattening_or_private_reasoning(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = DelegatingModel()
    coordinator = Coordinator(projects, model)
    run = asyncio.create_task(Owner(projects, coordinator).execute(execution))
    observer = ProjectStream(
        projects.database, coordinator.sessions, coordinator.task_records, ProjectCursor(project_id)
    )
    try:
        await asyncio.wait_for(model.children_started.wait(), 5)
        first = await collect(observer)
        model.release.set()
        await asyncio.wait_for(run, 5)
        last = await collect(observer)
        tasks = projects.snapshot(project_id).agent_tasks
        run_events = [data for name, data, _ in first + last if name == "run.event"]
        assert {item["task_id"] for item in run_events} == {None, *(task.task_id for task in tasks)}
        for task in tasks:
            events = [item for item in run_events if item["task_id"] == task.task_id]
            assert [item["sequence"] for item in events] == list(range(1, len(events) + 1))
            assert (
                "".join(
                    item["event"]["delta"] for item in events if item["event"]["kind"] == "message.text.delta"
                )
                == "已核对提供的商品资料"
            )
            assert events[-1]["event"]["kind"] == "run.completed"
        assert "private-provider-reasoning" not in json.dumps(first + last)
        details = [data["detail"] for name, data, _ in last if name == "task.detail"]
        assert len(details) == 2
        assert all(
            detail["task"]["state"] == "succeeded" and not detail["can_interrupt"] for detail in details
        )
        assert all("events" not in detail for detail in details)
        for _, payload, _ in first + last:
            TypeAdapter(ProjectEvent).validate_python(payload)
    finally:
        model.release.set()
        await run
        await coordinator.close()


async def test_product_stream_sends_changed_entity_and_chat_watermark_without_snapshot(
    projects, tmp_path, monkeypatch
):
    project_id = projects.create(CreateProject(command_id="project", title="Project")).result["project_id"]
    cursor = projects.snapshot(project_id).event_sequence
    other_id = projects.create(CreateProject(command_id="other", title="Other")).result["project_id"]
    projects.send(project_id, SendMessage(command_id="message", text="内容", attachment_version_ids=[]))
    projects.send(other_id, SendMessage(command_id="other-message", text="隐藏", attachment_version_ids=[]))
    monkeypatch.setattr(
        projects, "snapshot", lambda *_: pytest.fail("Normal events must not fetch snapshots")
    )
    coordinator = Coordinator(projects, None)
    values = await collect(
        ProjectStream(
            projects.database,
            coordinator.sessions,
            coordinator.task_records,
            ProjectCursor(project_id, cursor),
        )
    )
    assert {data["project_id"] for _, data, _ in values} == {project_id}
    messages = [
        data for name, data, _ in values if name == "product.changed" and data["entity_kind"] == "message"
    ]
    assert len(messages) == 1
    assert messages[0]["entity"]["text"] == "内容"
    assert messages[0]["project"]["chat_sequence"] == 1
    assert messages[0]["entity"]["message_id"] == messages[0]["entity_id"]
    await coordinator.close()


@pytest.mark.parametrize("value", ["bad", "v1.bad", "v1." + "x" * 16001])
def test_malformed_stream_cursor_requires_resync(value):
    with pytest.raises(InvalidCursor):
        ProjectCursor.decode(value, "project")


def test_cursor_rejects_cross_project_positions():
    cursor = ProjectCursor("first", 12, {"session": ("run", 3)})
    assert ProjectCursor.decode(cursor.encode(), "first") == cursor
    with pytest.raises(InvalidCursor):
        ProjectCursor.decode(cursor.encode(), "second")


async def test_unavailable_product_history_requires_resync(projects, tmp_path):
    project_id, _ = enqueue(projects)
    coordinator = Coordinator(projects, None)
    with pytest.raises(InvalidCursor):
        await collect(
            ProjectStream(
                projects.database,
                coordinator.sessions,
                coordinator.task_records,
                ProjectCursor(project_id, 999999),
            )
        )
    await coordinator.close()


class ConnectedRequest:
    def __init__(self):
        self.state = State()

    async def is_disconnected(self):
        return False


async def test_model_settings_sse_pushes_test_results_after_reconnect(projects):
    management = ModelManagement(projects.database, projects.content, MemoryCredentials(), PassingProbe())
    management.initialize()
    saved = management.save("text", save_command(management))
    router = event_router(projects, management)
    endpoint = next(
        route.endpoint for route in router.routes if route.path == "/api/v1/model-settings/events"
    )
    response = await endpoint(ConnectedRequest(), after_sequence=0, last_event_id=None)
    iterator = response.body_iterator
    try:
        assert await anext(iterator) == "retry: 1000\n\n"
        name, data, cursor = decode_frame(await asyncio.wait_for(anext(iterator), 2))
        assert name == "model-settings.changed"
        assert data["configuration_sequence"] == int(cursor)
        assert data["roles"][0]["draft"]["model_name"] == "test-model"
        accepted = management.test(
            "text",
            ModelTestCommand(
                command_id="probe",
                configuration_id=saved.result["draft"]["configuration_id"],
                checks=["conversation"],
                max_provider_calls=1,
            ),
        )
        _, pending, pending_cursor = decode_frame(await asyncio.wait_for(anext(iterator), 2))
        assert int(pending_cursor) > int(cursor)
        assert pending["roles"][0]["tests"][0]["state"] == "queued"
    finally:
        await iterator.aclose()
    # A disconnected browser does not own or cancel the probe.
    await management.perform_test(accepted.result["test_id"])
    resumed = await endpoint(ConnectedRequest(), after_sequence=999999, last_event_id=pending_cursor)
    iterator = resumed.body_iterator
    try:
        await anext(iterator)
        name, result, latest = decode_frame(await asyncio.wait_for(anext(iterator), 2))
        assert name == "model-settings.changed"
        assert int(latest) > int(pending_cursor)
        assert result["roles"][0]["tests"][0]["state"] == "passed"
        assert "secret-test-key" not in json.dumps(result)
    finally:
        await iterator.aclose()


async def test_historical_task_sessions_do_not_grow_reconnect_cursor_without_bound(projects, tmp_path):
    project_id, execution = enqueue(projects)
    coordinator = Coordinator(projects, None)
    tasks = []
    for index in range(270):
        task = AgentTask(
            task_id=f"old-task-{index}",
            project_id=project_id,
            execution_id=execution.execution_id,
            title="历史任务",
            instructions="历史指令",
            state="succeeded",
            output="保留的最终结果",
            session_id=f"old-session-{index}",
        )
        await coordinator.sessions.enqueue(
            task.session_id,
            InputEnvelope(input_id=f"input-{index}", kind="user", source="test", content="历史任务"),
        )
        start = await coordinator.sessions.start(
            task.session_id,
            invocation_id=task.task_id,
            parameters_digest="a" * 64,
            input_ids=(f"input-{index}",),
            input_mode="batch",
            agent_id="historical-test",
        )
        run = await coordinator.sessions.finish(
            task.session_id,
            receipt=RunReceipt(
                run_id=start.snapshot.run_id,
                state="succeeded",
                input_ids=start.snapshot.input_ids,
                completed_at=datetime.now(UTC),
            ),
            expected_epoch=start.snapshot.writer_epoch,
            expected_revision=start.snapshot.revision,
        )
        await coordinator.sessions.record_event(
            task.session_id,
            run_id=run.run_id,
            expected_epoch=run.writer_epoch,
            expected_revision=run.revision,
            event=RunCompletedEvent(run_id=run.run_id),
        )
        tasks.append(task.model_copy(update={"run_id": run.run_id}))
    with projects.database.connect(write=True) as connection:
        for task in tasks:
            projects.database.put(connection, "agent_task", task.task_id, task)
    snapshot = projects.snapshot(project_id)
    # A cursor from an evicted SDK Session is explicitly resynchronized.
    stale = ProjectCursor(project_id, snapshot.event_sequence, {tasks[0].session_id: ("old-run", 3)})
    with pytest.raises(InvalidCursor):
        await collect(ProjectStream(projects.database, coordinator.sessions, coordinator.task_records, stale))
    fresh = await collect(
        ProjectStream(
            projects.database,
            coordinator.sessions,
            coordinator.task_records,
            ProjectCursor(project_id, snapshot.event_sequence),
        )
    )
    details = [data for name, data, _ in fresh if name == "task.detail"]
    assert len(details) == TASK_HISTORY
    assert all(data["detail"]["task"]["output"] == "保留的最终结果" for data in details)
    cursor = ProjectCursor.decode(fresh[-1][2], project_id)
    assert len(cursor.encode()) < 16000
    assert len(cursor.sessions) == TASK_HISTORY
    assert len([1 for name, _, _ in fresh if name == "run.event"]) == TASK_HISTORY
    resumed = await collect(
        ProjectStream(projects.database, coordinator.sessions, coordinator.task_records, cursor)
    )
    assert all(name == "task.detail" for name, _, _ in resumed)
    assert len(snapshot.agent_tasks) == 270
    await coordinator.close()


async def test_run_notifications_wake_only_the_owning_project():
    updates = ProjectUpdates()
    first = asyncio.create_task(updates.wait("first", 0, timeout=5))
    second = asyncio.create_task(updates.wait("second", 0, timeout=5))
    try:
        await updates.notify("first", RunCompletedEvent(run_id="run-first"))
        await asyncio.wait_for(first, 1)
        assert updates.revision("first") == 1
        assert updates.revision("second") == 0
        assert not second.done()
    finally:
        second.cancel()
        with pytest.raises(asyncio.CancelledError):
            await second


async def test_history_observer_reads_each_session_once_and_never_updates_projection(projects, monkeypatch):
    project_id, execution = enqueue(projects)
    model = DelegatingModel()
    coordinator = Coordinator(projects, model)
    run = asyncio.create_task(Owner(projects, coordinator).execute(execution))
    try:
        await asyncio.wait_for(model.children_started.wait(), 5)
    finally:
        model.release.set()
        await asyncio.wait_for(run, 5)
        await coordinator.close()
    tasks = projects.snapshot(project_id).agent_tasks
    # Read stale product projections without creating a runtime owner to repair them.
    with projects.database.connect(write=True) as connection:
        for task in tasks:
            projects.database.put(
                connection, "agent_task", task.task_id, task.model_copy(update={"state": "running"})
            )
    before = projects.snapshot(project_id)
    reader = Coordinator(projects, None)
    snapshots = {}
    snapshot = reader.sessions.snapshot

    async def count_snapshot(session_id):
        snapshots[session_id] = snapshots.get(session_id, 0) + 1
        return await snapshot(session_id)

    monkeypatch.setattr(reader.sessions, "snapshot", count_snapshot)
    events = await collect(
        ProjectStream(
            projects.database,
            reader.sessions,
            reader.task_records,
            ProjectCursor(project_id, before.event_sequence),
        )
    )
    assert snapshots == {before.project.main_session_id: 1, **{task.session_id: 1 for task in tasks}}
    assert reader.scopes == {}
    assert projects.snapshot(project_id) == before
    details = [data["detail"] for name, data, _ in events if name == "task.detail"]
    assert all(not detail["can_interrupt"] and not detail["can_followup"] for detail in details)
    await reader.close()
