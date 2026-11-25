import asyncio
import json
import re

import pytest
from canvas.contracts.http.commands import Command, ControlTask, SendMessage
from canvas.domain.errors import CanvasError
from canvas.domain.tasks import AgentTask
from canvas.runtime.coordinator import Coordinator
from canvas.runtime.host import Owner
from pleiad.models.errors import ModelTimeoutError
from pleiad.models.openai.request import OpenAIRequest
from pleiad.models.openai.response import (
    OpenAIStreamChoice,
    OpenAIStreamChunk,
    OpenAIStreamDelta,
    OpenAIStreamFunction,
    OpenAIStreamToolCall,
    OpenAIUsage,
)
from pleiad.orchestration.collaboration.contracts import EventCursor

from tests.conftest import ModelBoundary
from tests.test_owner import enqueue


class DelegatingModel(ModelBoundary):
    def __init__(self):
        super().__init__()
        self.children = 0
        self.children_started = asyncio.Event()
        self.release = asyncio.Event()
        self.fail_children = False

    async def stream(self, request):
        request = OpenAIRequest.model_validate(request)
        self.requests.append(request)
        calls = []
        if str(request.messages[0].content).startswith("Complete the delegated"):
            self.children += 1
            if self.children == 2:
                self.children_started.set()
            await self.release.wait()
            if self.fail_children:
                if "完成核对资料" in str(request.messages[-1].content):
                    raise ModelTimeoutError()
                text = "另一项任务已独立完成"
            text = "已核对提供的商品资料"
        else:
            tools = [message for message in request.messages if message.role == "tool"]
            if not tools:
                text = "我会分别核对资料和整理文案。"
                calls = [
                    OpenAIStreamToolCall(
                        index=index,
                        id=f"spawn-{index}",
                        function=OpenAIStreamFunction(
                            name="spawn_agent",
                            arguments=json.dumps({"title": title, "instructions": f"完成{title}"}),
                        ),
                    )
                    for index, title in enumerate(["核对资料", "整理文案"])
                ]
            else:
                spawn = [
                    json.loads(m.content)["output"] for m in tools if m.tool_call_id.startswith("spawn-")
                ]
                waits = [json.loads(m.content)["output"] for m in tools if m.tool_call_id.startswith("wait-")]
                results = [
                    json.loads(m.content)["output"] for m in tools if m.tool_call_id.startswith("result-")
                ]
                terminal = {
                    e["member_id"]
                    for value in waits
                    for e in value["events"]
                    if e["kind"] in {"work.terminal", "work.unknown"}
                }
                text = ""
                if len(results) == 2:
                    text = "两个任务均已返回，资料已核对。"
                elif all(value["member_id"] in terminal for value in spawn):
                    calls = [
                        OpenAIStreamToolCall(
                            index=i,
                            id=f"result-{i}",
                            function=OpenAIStreamFunction(
                                name="read_agent_result", arguments=json.dumps({"work_id": value["work_id"]})
                            ),
                        )
                        for i, value in enumerate(spawn)
                    ]
                else:
                    scope = re.search(r"project_[a-f0-9]+", str(request.messages)).group()
                    after = waits[-1]["cursor"] if waits else {"scope_id": scope, "sequence": 0}
                    calls = [
                        OpenAIStreamToolCall(
                            index=0,
                            id=f"wait-{len(waits)}",
                            function=OpenAIStreamFunction(
                                name="wait_agents",
                                arguments=json.dumps(
                                    {"member_ids": [v["member_id"] for v in spawn], "after": after}
                                ),
                            ),
                        )
                    ]
        yield OpenAIStreamChunk(
            model=self.model,
            choices=(
                OpenAIStreamChoice(
                    delta=OpenAIStreamDelta(
                        content=text, tool_calls=tuple(calls), reasoning_content="private-provider-reasoning"
                    )
                ),
            ),
        )
        yield OpenAIStreamChunk(
            model=self.model,
            choices=(
                OpenAIStreamChoice(
                    delta=OpenAIStreamDelta(), finish_reason="tool_calls" if calls else "stop"
                ),
            ),
            usage=OpenAIUsage(prompt_tokens=10, completion_tokens=6, total_tokens=16),
        )


async def test_real_sdk_dynamic_children_join_and_public_records(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = DelegatingModel()
    coordinator = Coordinator(projects, model)
    owner = Owner(projects, coordinator)
    run = asyncio.create_task(owner.execute(execution))
    try:
        await asyncio.wait_for(model.children_started.wait(), timeout=5)
        await coordinator.task_records.sync(project_id)
        tasks = projects.snapshot(project_id).agent_tasks
        assert len(tasks) == 2
        assert {task.title for task in tasks} == {"核对资料", "整理文案"}
        assert all(task.state == "running" and task.run_id for task in tasks)
        assert len({task.task_id for task in tasks}) == 2
        assert projects.snapshot(project_id).executions[0].state == "running"
        detail = await coordinator.task_records.detail(project_id, tasks[0].task_id)
        assert detail.task.state == "running"
        with pytest.raises(CanvasError, match="任务不属于"):
            await coordinator.task_records.detail("other-project", tasks[0].task_id)
    finally:
        model.release.set()
        await asyncio.wait_for(run, timeout=5)
    snapshot = projects.snapshot(project_id)
    assert snapshot.executions[0].state == "succeeded"
    assert all(
        task.state == "succeeded" and task.output == "已核对提供的商品资料" for task in snapshot.agent_tasks
    )
    assert snapshot.messages[-1].text == "两个任务均已返回，资料已核对。"
    detail = await coordinator.task_records.detail(project_id, tasks[0].task_id)
    assert detail.task.output == "已核对提供的商品资料"
    assert "events" not in detail.model_dump()
    assert "private-provider-reasoning" not in detail.model_dump_json()
    original_requests = len(model.requests)
    with projects.database.connect(write=True) as connection:
        for task in snapshot.agent_tasks:
            projects.database.put(
                connection, "agent_task", task.task_id, task.model_copy(update={"state": "running"})
            )
    await coordinator.task_records.recover()
    assert all(task.state == "succeeded" for task in projects.snapshot(project_id).agent_tasks)
    assert len(model.requests) == original_requests
    await coordinator.close()


async def test_parent_cancellation_settles_all_real_children(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = DelegatingModel()
    coordinator = Coordinator(projects, model)
    owner = Owner(projects, coordinator)
    run = asyncio.create_task(owner.execute(execution))
    try:
        await asyncio.wait_for(model.children_started.wait(), timeout=5)
    finally:
        await owner.shutdown()
        await asyncio.wait_for(run, timeout=5)
    snapshot = projects.snapshot(project_id)
    assert snapshot.executions[0].state == "cancelled"
    assert len(snapshot.agent_tasks) == 2
    assert all(task.state == "cancelled" for task in snapshot.agent_tasks)


async def test_unknown_child_is_blocked_without_resubmission(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = ModelBoundary()
    coordinator = Coordinator(projects, model)
    coordinator.task_records.create(
        AgentTask(
            task_id="unknown-child",
            project_id=project_id,
            execution_id=execution.execution_id,
            title="整理文案",
            instructions="整理文案",
        )
    )
    await coordinator.task_records.recover()
    await coordinator.task_records.recover()
    task = projects.snapshot(project_id).agent_tasks[0]
    assert task.state == "blocked"
    assert task.reason == "执行中断，原调用结果待核实"
    assert model.requests == []


async def test_child_provider_failure_preserves_original_receipt_without_retry(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = DelegatingModel()
    model.fail_children = True
    coordinator = Coordinator(projects, model)
    owner = Owner(projects, coordinator)
    run = asyncio.create_task(owner.execute(execution))
    try:
        await asyncio.wait_for(model.children_started.wait(), timeout=5)
    finally:
        model.release.set()
        await asyncio.wait_for(run, timeout=5)
    tasks = projects.snapshot(project_id).agent_tasks
    assert len(tasks) == 2
    failed = next(task for task in tasks if task.title == "核对资料")
    cancelled = next(task for task in tasks if task.title == "整理文案")
    assert failed.state == "failed"
    assert failed.output == "" and failed.reason == "model.request.timed_out"
    assert cancelled.state == "succeeded" and cancelled.output
    requests = len(model.requests)
    await owner.recover()
    assert projects.snapshot(project_id).executions[0].state == "succeeded"
    assert len(model.requests) == requests
    assert [message.role for message in projects.snapshot(project_id).messages] == ["user", "assistant"]
    await coordinator.close()


async def test_active_followup_keeps_work_and_run_and_reports_consumption(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = DelegatingModel()
    coordinator = Coordinator(projects, model)
    owner = Owner(projects, coordinator)
    run = asyncio.create_task(owner.execute(execution))
    try:
        await asyncio.wait_for(model.children_started.wait(), 5)
        await coordinator.task_records.sync(project_id)
        original = projects.snapshot(project_id).agent_tasks[0]
        command = ControlTask(
            command_id="follow-live",
            action="followup",
            expected_run_id=original.run_id,
            text="请特别核对包装是否可回收",
        )
        accepted = await coordinator.controls.execute(project_id, original.task_id, command)
        assert accepted.result["route"] == "active_run"
        assert accepted.result["work_id"] == original.task_id
        assert accepted.result["run_id"] == original.run_id
        detail = await coordinator.task_records.detail(project_id, original.task_id)
        assert detail.messages[0].state == "delivered"
        assert len(projects.snapshot(project_id).agent_tasks) == 2
        model.release.set()
        await asyncio.wait_for(run, 5)
        detail = await coordinator.task_records.detail(project_id, original.task_id)
        assert detail.task.run_id == original.run_id and detail.task.state == "succeeded"
        assert detail.messages[0].state == "consumed" and detail.messages[0].step_id
        assert any("请特别核对包装是否可回收" in str(request.messages) for request in model.requests)
        calls = len(model.requests)
        replay = await coordinator.controls.execute(project_id, original.task_id, command)
        assert replay.duplicate and replay.result == accepted.result
        assert len(model.requests) == calls
        with pytest.raises(CanvasError, match="different input"):
            await coordinator.controls.execute(
                project_id, original.task_id, command.model_copy(update={"text": "不同内容"})
            )
    finally:
        model.release.set()
        await owner.shutdown()
        await asyncio.wait_for(run, 5)
        await coordinator.close()


async def test_interrupt_targets_exact_run_and_does_not_cancel_sibling(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = DelegatingModel()
    coordinator = Coordinator(projects, model)
    owner = Owner(projects, coordinator)
    run = asyncio.create_task(owner.execute(execution))
    try:
        await asyncio.wait_for(model.children_started.wait(), 5)
        await coordinator.task_records.sync(project_id)
        first, second = projects.snapshot(project_id).agent_tasks
        with pytest.raises(CanvasError, match="任务不属于"):
            await coordinator.controls.execute(
                "foreign",
                first.task_id,
                ControlTask(command_id="foreign", action="interrupt", expected_run_id=first.run_id),
            )
        rejected = await coordinator.controls.execute(
            project_id,
            first.task_id,
            ControlTask(command_id="stale", action="interrupt", expected_run_id="old-run"),
        )
        assert rejected.result["accepted"] is False and rejected.result["code"] == "run_mismatch"
        accepted = await coordinator.controls.execute(
            project_id,
            first.task_id,
            ControlTask(command_id="stop-one", action="interrupt", expected_run_id=first.run_id),
        )
        assert accepted.result["accepted"] is True
        assert (await coordinator.task_records.detail(project_id, first.task_id)).task.state == "cancelled"
        assert (await coordinator.task_records.detail(project_id, second.task_id)).task.state == "running"
        model.release.set()
        await asyncio.wait_for(run, 5)
        assert (await coordinator.task_records.detail(project_id, second.task_id)).task.state == "succeeded"
    finally:
        model.release.set()
        await owner.shutdown()
        await asyncio.wait_for(run, 5)
        await coordinator.close()


class ContinuingModel(DelegatingModel):
    def __init__(self):
        super().__init__()
        self.member = None
        self.followup_calls = 0
        self.root_release = asyncio.Event()
        self.followup_started = asyncio.Event()

    async def stream(self, request):
        request = OpenAIRequest.model_validate(request)
        if self.member is None or str(request.messages[0].content).startswith("Complete the delegated"):
            async for chunk in super().stream(request):
                yield chunk
            return
        self.requests.append(request)
        self.followup_calls += 1
        if self.followup_calls == 1:
            delta = OpenAIStreamDelta(
                tool_calls=(
                    OpenAIStreamToolCall(
                        index=0,
                        id="continue-member",
                        function=OpenAIStreamFunction(
                            name="followup_task",
                            arguments=json.dumps(
                                {
                                    "member_id": self.member,
                                    "title": "补充包装说明",
                                    "instructions": "在原方案上补充可回收包装说明",
                                }
                            ),
                        ),
                    ),
                )
            )
            finish = "tool_calls"
        else:
            self.followup_started.set()
            await self.root_release.wait()
            delta = OpenAIStreamDelta(content="已沿用原智能体完成补充。")
            finish = "stop"
        yield OpenAIStreamChunk(model=self.model, choices=(OpenAIStreamChoice(delta=delta),))
        yield OpenAIStreamChunk(
            model=self.model,
            choices=(OpenAIStreamChoice(delta=OpenAIStreamDelta(), finish_reason=finish),),
            usage=OpenAIUsage(prompt_tokens=10, completion_tokens=6, total_tokens=16),
        )


async def test_restart_followup_reuses_member_session_with_new_work_and_budget(projects, tmp_path):
    project_id, execution = enqueue(projects)
    first_model = DelegatingModel()
    first_model.release.set()
    first = Coordinator(projects, first_model)
    await Owner(projects, first).execute(execution)
    original = projects.snapshot(project_id).agent_tasks[0]
    await first.close()
    persisted = await first.task_records.collaborations.read(project_id)
    assert persisted.state == "open" and persisted.members[original.member_id].state == "open"
    model = ContinuingModel()
    model.member = original.member_id
    model.release.set()
    coordinator = Coordinator(projects, model)
    owner = Owner(projects, coordinator)
    await owner.recover()
    assert model.requests == []
    projects.send(
        project_id,
        SendMessage(
            command_id="next-round",
            text="继续这个智能体",
            attachment_version_ids=[],
            referenced_task_ids=[original.task_id],
        ),
    )
    next_execution = projects.snapshot(project_id).executions[-1]
    run = asyncio.create_task(owner.execute(next_execution))
    try:
        await asyncio.wait_for(model.followup_started.wait(), 5)
        scope = coordinator.scopes[project_id]
        cursor = EventCursor(scope_id=project_id)
        async with asyncio.timeout(5):
            while True:
                works = await scope.group.root.status(original.member_id)
                if len(works) == 2 and works[-1].phase == "terminal":
                    break
                cursor = (
                    await scope.group.root.wait((original.member_id,), after=cursor, timeout_seconds=1)
                ).cursor
        model.root_release.set()
        await asyncio.wait_for(run, 5)
        tasks = projects.snapshot(project_id).agent_tasks
        continued = next(task for task in tasks if task.execution_id == next_execution.execution_id)
        assert continued.member_id == original.member_id
        assert continued.session_id == original.session_id
        assert continued.task_id != original.task_id and continued.run_id != original.run_id
        assert continued.title == "补充包装说明" and original.title != continued.title
        assert continued.state == "succeeded"
        child = next(
            request
            for request in model.requests
            if str(request.messages[0].content).startswith("Complete the delegated")
        )
        assert "已核对提供的商品资料" in str(child.messages)
        assert "在原方案上补充可回收包装说明" in str(child.messages)
    finally:
        model.root_release.set()
        await owner.shutdown()
        await asyncio.wait_for(run, 5)
        await coordinator.close()


async def test_lost_product_ack_replays_sdk_followup_without_second_delivery(projects, tmp_path, monkeypatch):
    project_id, execution = enqueue(projects)
    model = DelegatingModel()
    coordinator = Coordinator(projects, model)
    owner = Owner(projects, coordinator)
    run = asyncio.create_task(owner.execute(execution))
    try:
        await asyncio.wait_for(model.children_started.wait(), 5)
        await coordinator.task_records.sync(project_id)
        task = projects.snapshot(project_id).agent_tasks[0]
        command = ControlTask(
            command_id="lost-ack", action="followup", expected_run_id=task.run_id, text="保留杯身颜色"
        )
        original = coordinator.controls.database.command

        def lost_ack(*args, **kwargs):
            raise OSError("product acknowledgement lost")

        monkeypatch.setattr(coordinator.controls.database, "command", lost_ack)
        with pytest.raises(OSError, match="acknowledgement"):
            await coordinator.controls.execute(project_id, task.task_id, command)
        monkeypatch.setattr(coordinator.controls.database, "command", original)
        model.release.set()
        await asyncio.wait_for(run, 5)
        accepted = await coordinator.controls.execute(project_id, task.task_id, command)
        assert accepted.result["accepted"] and accepted.result["run_id"] == task.run_id
        journal = await coordinator.sessions.snapshot(task.session_id)
        assert sum(item.envelope.content == "保留杯身颜色" for item in journal.inputs) == 1
    finally:
        model.release.set()
        await owner.shutdown()
        await asyncio.wait_for(run, 5)
        await coordinator.close()


async def test_user_stop_cancels_children_and_allows_next_main_turn(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = DelegatingModel()
    coordinator = Coordinator(projects, model)
    owner = Owner(projects, coordinator)
    run = asyncio.create_task(owner.execute(execution))
    try:
        await asyncio.wait_for(model.children_started.wait(), timeout=5)
        owner.cancel(project_id, execution.execution_id, Command(command_id="stop-team"))
        await asyncio.wait_for(run, timeout=5)
        state = projects.snapshot(project_id)
        assert state.executions[0].state == "cancelled"
        assert len(state.agent_tasks) == 2
        assert all(task.state == "cancelled" for task in state.agent_tasks)
        model.release.set()
        projects.send(
            project_id,
            SendMessage(command_id="next-team", text="重新整理商品资料", attachment_version_ids=[]),
        )
        await asyncio.wait_for(owner.execute(projects.snapshot(project_id).executions[-1]), timeout=5)
        assert projects.snapshot(project_id).executions[-1].state == "succeeded"
    finally:
        model.release.set()
        await owner.shutdown()
        await coordinator.close()
