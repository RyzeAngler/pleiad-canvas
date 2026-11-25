import asyncio
import base64
import json
from types import SimpleNamespace

import httpx
import pytest
from canvas.bootstrap.app import create_app
from canvas.contracts.events import ProjectEvent
from canvas.contracts.http.commands import CreateProject, SendMessage
from canvas.contracts.http.history import RunEventPage
from canvas.domain.tasks import AgentTask
from canvas.runtime.coordinator import Coordinator
from canvas.streaming.cursor import ProjectCursor
from canvas.streaming.history import RunHistory
from canvas.streaming.projects import ROOT_HISTORY, TASK_HISTORY, ProjectStream
from pleiad.agent.agent import Agent
from pleiad.context.budget import ContextBudget
from pleiad.context.errors import ContextCompactionError
from pleiad.events.context import ContextCompactionCompletedEvent
from pleiad.models.openai.response import OpenAIStreamChoice, OpenAIStreamChunk, OpenAIStreamDelta
from pleiad.runtime.limits import RunLimits
from pleiad.runtime.runner import Runner
from pleiad.sessions.input import InputEnvelope
from pleiad.sessions.session import Session
from pleiad.skills.loader import SkillLoader
from pleiad.tools.registry import ToolRegistry
from pleiad.tools.runtime import ToolRuntime
from pydantic import TypeAdapter

from tests.conftest import ModelBoundary
from tests.test_owner import enqueue
from tests.test_streaming import collect


class MessageCounter:
    estimated = True

    def count(self, request):
        return len(request.messages) * 100


def runner_for(model, summarizer=None, *, compact_at=350):
    runner = Runner(
        tools=ToolRegistry(),
        skills=SkillLoader(),
        tool_runtime=ToolRuntime(),
        token_counter=MessageCounter(),
        history_summarizer=summarizer,
    )
    agent = Agent(name="history-test", model=model, prompt="Answer briefly.", tools=())
    limits = RunLimits(
        context_budget=ContextBudget(
            window_tokens=1000, output_reserve=100, compact_at=compact_at, recent_tokens=100
        ),
        max_response_output_tokens=100,
    )
    return runner, agent, limits


async def start_run(runner, agent, limits, session, invocation, *, parent_run_id=None):
    input_id = f"input-{invocation}"
    await session.enqueue(InputEnvelope(input_id=input_id, kind="user", source="test", content="Continue"))
    return await runner.start(
        agent,
        session=session,
        invocation_id=invocation,
        input_ids=(input_id,),
        input_mode="batch",
        limits=limits,
        parent_run_id=parent_run_id,
    )


def target_for(projects, coordinator, kind):
    project_id, execution = enqueue(projects)
    snapshot = projects.snapshot(project_id)
    if kind == "execution":
        return (
            project_id,
            execution,
            execution.execution_id,
            Session(snapshot.project.main_session_id, coordinator.sessions),
        )
    task = AgentTask(
        task_id="compacting-task",
        project_id=project_id,
        execution_id=execution.execution_id,
        title="Child work",
        instructions="Work independently",
        session_id="compacting-child-session",
    )
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "agent_task", task.task_id, task)
    return project_id, execution, task.task_id, Session(task.session_id, coordinator.sessions)


def history_address(project_id, kind, identity):
    resource = "executions" if kind == "execution" else "tasks"
    return f"/api/v1/projects/{project_id}/{resource}/{identity}/events/history"


@pytest.mark.parametrize("kind", ["execution", "task"])
@pytest.mark.parametrize("outcome", ["completed", "failed", "cancelled"])
async def test_native_compaction_lifecycle_streams_and_replays_for_owned_work(
    projects, tmp_path, monkeypatch, kind, outcome
):
    coordinator = Coordinator(projects, None)
    project_id, execution, identity, session = target_for(projects, coordinator, kind)
    entered = asyncio.Event()
    release = asyncio.Event()

    async def summarize(previous, steps):
        entered.set()
        await release.wait()
        if outcome == "failed":
            raise RuntimeError("private summarizer failure must not reach public events")
        return "The user wants a concise answer."

    model = ModelBoundary()
    runner, agent, limits = runner_for(model, summarize)
    for index in range(2):
        seed = await start_run(runner, agent, limits, session, f"seed-{index}")
        assert (await seed.result()).state == "succeeded"
    prior = await session.history()
    invocation = execution.invocation_id if kind == "execution" else identity
    parent = None
    if kind == "task":
        parent_session = Session(projects.snapshot(project_id).project.main_session_id, coordinator.sessions)
        parent_handle = await start_run(runner, agent, limits, parent_session, execution.invocation_id)
        assert (await parent_handle.result()).state == "succeeded"
        parent = parent_handle.run_id
    handle = await start_run(runner, agent, limits, session, invocation, parent_run_id=parent)
    try:
        await asyncio.wait_for(entered.wait(), 5)
        stream = ProjectStream(
            projects.database, coordinator.sessions, coordinator.task_records, ProjectCursor(project_id)
        )
        live = await collect(stream)
        starting = [
            data
            for name, data, _ in live
            if name == "run.event" and data["event"]["kind"] == "context.compaction.started"
        ]
        assert len(starting) == 1
        started = starting[0]["event"]
        assert started["parent_run_id"] == parent
        assert started["before"] == {
            "input_tokens": 500,
            "estimated": True,
            "image_tokens": None,
            "unestimated_images": 0,
        }
        assert started["compact_at"] == 350 and started["available_tokens"] == 900
        assert started["trigger_reasons"] == ["compact_at_reached"]
        cursor = ProjectCursor.decode(live[-1][2], project_id)
        if outcome == "cancelled":
            assert (await handle.cancel(reason="user_cancelled")).state == "cancelled"
        else:
            release.set()
            if outcome == "failed":
                with pytest.raises(ContextCompactionError):
                    await handle.result()
            else:
                assert (await handle.result()).state == "succeeded"
        before = projects.snapshot(project_id)
        original = await session.store.snapshot(session.session_id)
        recovered = Coordinator(projects, None)
        monkeypatch.setattr(recovered, "scope", lambda *_: pytest.fail("History must not start a scope"))
        replay = await collect(
            ProjectStream(projects.database, recovered.sessions, recovered.task_records, cursor)
        )
        terminal = [
            data
            for name, data, _ in replay
            if name == "run.event" and data["event"]["kind"].startswith("context.compaction.")
        ]
        assert len(terminal) == 1
        event = terminal[0]["event"]
        assert event["kind"] == f"context.compaction.{outcome}"
        assert event["compaction_id"] == started["compaction_id"]
        assert event["run_id"] == started["run_id"] == handle.run_id
        assert event["step_id"] == started["step_id"]
        assert event["duration_ms"] >= 0
        assert terminal[0]["task_id"] == (identity if kind == "task" else None)
        assert "private summarizer" not in json.dumps(event)
        if outcome == "completed":
            assert event["after"]["input_tokens"] == 300
            assert event["summary"]["operation"] == "created"
            assert event["summary"]["added_steps"][0]["step_id"] == prior[0].step_id
            assert [step["step_id"] for step in event["retained_steps"]] == [prior[1].step_id]
            assert [step["step_id"] for step in event["omitted_steps"]] == [prior[0].step_id]
            assert event["strategies_completed"] == ["history_trim", "rolling_summary"]
        else:
            assert "after" not in event and "summary" not in event
            assert event["strategies_attempted"] == ["history_trim", "rolling_summary"]
            assert event["strategies_completed"] == ["history_trim"]
            if outcome == "failed":
                assert event["error_code"] == "context.compaction.failed"
        history = await RunHistory(projects.database, recovered.sessions).read(project_id, kind, identity)
        persisted = [record.data for record in original.events if record.run_id == handle.run_id]
        assert [item.event.model_dump(mode="json") for item in history.events] == persisted
        if outcome == "completed":
            assert any(isinstance(item.event, ContextCompactionCompletedEvent) for item in history.events)
        for _, payload, _ in live + replay:
            TypeAdapter(ProjectEvent).validate_python(payload)
        assert projects.snapshot(project_id) == before
        assert await recovered.sessions.snapshot(session.session_id) == original
        assert recovered.scopes == {}
        await recovered.close()
    finally:
        release.set()
        await handle.aclose()
        await coordinator.close()
        await model.aclose()


@pytest.mark.parametrize("seed_count, compact_at", [(0, 350), (1, 250)])
async def test_native_compaction_noop_does_not_emit_a_stage(projects, seed_count, compact_at):
    coordinator = Coordinator(projects, None)
    project_id, execution, identity, session = target_for(projects, coordinator, "execution")

    async def unexpected_summary(*_):
        pytest.fail("A no-op must not invoke summarization")

    model = ModelBoundary()
    runner, agent, limits = runner_for(model, unexpected_summary, compact_at=compact_at)
    for index in range(seed_count):
        seed = await start_run(runner, agent, limits, session, f"seed-{index}")
        await seed.result()
    handle = await start_run(runner, agent, limits, session, execution.invocation_id)
    assert (await handle.result()).state == "succeeded"
    page = await RunHistory(projects.database, coordinator.sessions).read(project_id, "execution", identity)
    assert page.events
    assert not any(event.event.kind.startswith("context.compaction.") for event in page.events)
    await coordinator.close()
    await model.aclose()


class ManyChunks(ModelBoundary):
    def __init__(self):
        super().__init__()
        self.waiting = asyncio.Event()
        self.release = asyncio.Event()

    async def stream(self, request):
        self.requests.append(request)
        for index in range(220):
            yield OpenAIStreamChunk(
                model=self.model,
                choices=(OpenAIStreamChoice(delta=OpenAIStreamDelta(content=f"{index},")),),
            )
        self.waiting.set()
        await self.release.wait()
        yield OpenAIStreamChunk(
            model=self.model,
            choices=(OpenAIStreamChoice(delta=OpenAIStreamDelta(content="done"), finish_reason="stop"),),
        )


@pytest.mark.parametrize("kind", ["execution", "task"])
async def test_history_paginates_beyond_live_window_and_merges_live_tail(projects, tmp_path, kind):
    coordinator = Coordinator(projects, None)
    project_id, execution, identity, session = target_for(projects, coordinator, kind)
    history = RunHistory(projects.database, coordinator.sessions)
    empty = await history.read(project_id, kind, identity)
    assert empty.events == [] and empty.has_more is False and empty.next_cursor
    model = ManyChunks()
    runner, agent, limits = runner_for(model)
    handle = await start_run(
        runner, agent, limits, session, execution.invocation_id if kind == "execution" else identity
    )
    try:
        await asyncio.wait_for(model.waiting.wait(), 10)
        first = await history.read(project_id, kind, identity, after_cursor=empty.next_cursor, limit=200)
        assert len(first.events) == 200 and first.has_more
        live = await collect(
            ProjectStream(
                projects.database, coordinator.sessions, coordinator.task_records, ProjectCursor(project_id)
            )
        )
        overlap = [data["event"]["event_id"] for name, data, _ in live if name == "run.event"]
        assert {item.event.event_id for item in first.events} <= set(overlap)
        model.release.set()
        assert (await handle.result()).state == "succeeded"
        second = await history.read(project_id, kind, identity, after_cursor=first.next_cursor)
        assert second.has_more is False
        assert second.events[-1].event.kind == "message.text.delta"
        assert second.events[-1].event.delta == "219,"
        assert not {item.event.event_id for item in first.events} & {
            item.event.event_id for item in second.events
        }
        newest = await history.read(project_id, kind, identity, after_cursor=second.next_cursor)
        assert newest.events[-1].event.kind == "run.completed" and newest.has_more is False
        all_events = first.events + second.events + newest.events
        assert [event.sequence for event in all_events] == list(range(1, len(all_events) + 1))
        tail = await history.read(project_id, kind, identity, after_cursor=newest.next_cursor)
        assert tail.events == [] and tail.next_cursor == newest.next_cursor
        # Keep the business history while moving this work outside the live observer window.
        if kind == "execution":
            for index in range(ROOT_HISTORY):
                projects.send(
                    project_id,
                    SendMessage(command_id=f"later-{index}", text="Later work", attachment_version_ids=[]),
                )
        else:
            with projects.database.connect(write=True) as connection:
                for index in range(TASK_HISTORY):
                    task = AgentTask(
                        task_id=f"later-task-{index}",
                        project_id=project_id,
                        execution_id=execution.execution_id,
                        title="Later task",
                        instructions="Later work",
                        state="succeeded",
                        output="Done",
                        session_id=f"later-session-{index}",
                    )
                    projects.database.put(connection, "agent_task", task.task_id, task)
        # Terminal projection is required for the work to leave the active live window.
        with projects.database.connect(write=True) as connection:
            if kind == "execution":
                projects.database.put(
                    connection,
                    "execution",
                    execution.execution_id,
                    execution.model_copy(update={"state": "succeeded", "run_id": handle.run_id}),
                )
            else:
                task = projects.database.get(connection, identity, AgentTask)
                projects.database.put(
                    connection,
                    "agent_task",
                    identity,
                    task.model_copy(update={"state": "succeeded", "run_id": handle.run_id}),
                )
        unseen = await collect(
            ProjectStream(
                projects.database, coordinator.sessions, coordinator.task_records, ProjectCursor(project_id)
            )
        )
        assert not any(
            name == "run.event" and data["event"]["run_id"] == handle.run_id for name, data, _ in unseen
        )
        recovered = Coordinator(projects, None)
        before = projects.snapshot(project_id)
        app = create_app(tmp_path, recovered)
        app.state.owner = SimpleNamespace(coordinator=recovered)
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app), base_url="http://testserver"
        ) as client:
            response = await client.get(history_address(project_id, kind, identity), params={"limit": 500})
            assert response.status_code == 200
            restored = RunEventPage.model_validate(response.json())
            assert restored.events == all_events and not restored.has_more
            assert await history.read(project_id, kind, identity, after_cursor=restored.next_cursor) == tail
        assert projects.snapshot(project_id) == before and recovered.scopes == {}
        assert len(model.requests) == 1
        await recovered.close()
    finally:
        model.release.set()
        await handle.aclose()
        await coordinator.close()
        await model.aclose()


@pytest.mark.parametrize("kind", ["execution", "task"])
async def test_history_http_enforces_project_resource_and_cursor_ownership(projects, tmp_path, kind):
    coordinator = Coordinator(projects, None)
    project_id, execution, identity, session = target_for(projects, coordinator, kind)
    other_id = projects.create(CreateProject(command_id="foreign", title="Other")).result["project_id"]
    history = RunHistory(projects.database, coordinator.sessions)
    page = await history.read(project_id, kind, identity)
    app = create_app(tmp_path, coordinator)
    app.state.owner = SimpleNamespace(coordinator=coordinator)
    address = history_address(project_id, kind, identity)
    before = projects.snapshot(project_id)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app), base_url="http://testserver") as client:
        assert (await client.get(history_address(other_id, kind, identity))).status_code == 404
        assert (await client.get(history_address(project_id, kind, "missing"))).status_code == 404
        nested = "h1." + base64.urlsafe_b64encode(("[" * 1200 + "0" + "]" * 1200).encode()).decode()
        for cursor in ("bad", "h1.!", "h1." + "x" * 4097, nested):
            response = await client.get(address, params={"after_cursor": cursor})
            assert response.status_code == 400 and response.json()["error"]["code"] == "invalid_cursor"
        for limit in (0, 501):
            assert (await client.get(address, params={"limit": limit})).status_code == 422
        data = json.loads(
            base64.urlsafe_b64decode(page.next_cursor[3:] + "=" * (-len(page.next_cursor[3:]) % 4))
        )
        for index, replacement in (
            (0, True),
            (1, other_id),
            (2, "other-kind"),
            (3, "other-work"),
            (4, "other-session"),
        ):
            foreign_data = list(data)
            foreign_data[index] = replacement
            foreign = "h1." + base64.urlsafe_b64encode(json.dumps(foreign_data).encode()).decode().rstrip("=")
            assert (await client.get(address, params={"after_cursor": foreign})).status_code == 400
        data[-1] = "missing-original-event"
        expired = "h1." + base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip("=")
        response = await client.get(address, params={"after_cursor": expired})
        assert response.status_code == 409 and response.json()["error"]["code"] == "history_unavailable"
    assert projects.snapshot(project_id) == before
    assert coordinator.scopes == {}
    await coordinator.close()
