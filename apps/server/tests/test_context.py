import asyncio
import json

import pytest
from canvas.runtime.context import ConversationTokenCounter, conversation_limits, history_summarizer
from canvas.runtime.coordinator import Coordinator
from canvas.runtime.host import Owner
from pleiad.context.budget import BudgetGuard, ContextBudget, ContextCountInput
from pleiad.context.compaction.compactor import ContextCompactor
from pleiad.context.errors import ContextCompactionError
from pleiad.context.selection.models import ContextView
from pleiad.contracts import ContractModel
from pleiad.messages.message import AssistantMessage, UserMessage
from pleiad.models.openai.request import OpenAIRequest
from pleiad.models.openai.response import (
    OpenAIChoice,
    OpenAIResponse,
    OpenAIResponseMessage,
    OpenAIStreamChoice,
    OpenAIStreamChunk,
    OpenAIStreamDelta,
    OpenAIStreamFunction,
    OpenAIStreamToolCall,
    OpenAIUsage,
)
from pleiad.sessions.model_step import ModelStep
from pleiad.tools.base import FunctionTool
from pleiad.tools.contracts import ToolDescriptor

from tests.conftest import ModelBoundary
from tests.test_owner import enqueue


class SummaryModel(ModelBoundary):
    def __init__(self, finish_reason="stop"):
        super().__init__()
        self.summary_requests = []
        self.finish_reason = finish_reason

    async def complete(self, request):
        self.summary_requests.append(OpenAIRequest.model_validate(request))
        return OpenAIResponse(
            id="summary",
            model=self.model,
            choices=(
                OpenAIChoice(
                    message=OpenAIResponseMessage(
                        content="用户要求蓝色羽绒服；已生成 av_preserved，不可重复生图；待完成文案和排版。"
                    ),
                    finish_reason=self.finish_reason,
                ),
            ),
        )


def history_steps():
    return tuple(
        ModelStep(
            step_id=f"step-{index}",
            run_id="run",
            sequence=index,
            run_sequence=index,
            agent_id="coordinator",
            state="completed",
            messages=(
                UserMessage(content="蓝色羽绒服，外观保持原样。" * 30),
                AssistantMessage(content="已生成 av_preserved，用户修改过标题。" * 20),
            ),
        )
        for index in range(1, 6)
    )


async def test_context_threshold_summarizes_history_and_preserves_sources():
    model = SummaryModel()
    steps = history_steps()
    before = [step.model_dump_json() for step in steps]
    compactor = ContextCompactor(
        BudgetGuard(
            ContextBudget(window_tokens=5000, output_reserve=500, compact_at=3500, recent_tokens=1800),
            ConversationTokenCounter(),
        )
    )
    result = await compactor.compact(
        steps,
        instructions="完成商品图文",
        input_messages=(UserMessage(content="继续完成排版"),),
        tools=(),
        context_view=ContextView(()),
        summarizer=history_summarizer(model),
    )
    assert len(model.summary_requests) == 1
    assert result.state is not None
    assert "av_preserved" in result.state.summary and "待完成" in result.state.summary
    assert not result.budget.exceeds_window
    assert len(result.messages) < sum(len(step.messages) for step in steps)
    assert [step.model_dump_json() for step in steps] == before
    request = model.summary_requests[0]
    assert request.tools is None and "已生成 av_preserved" in request.messages[-1].content
    assert request.max_completion_tokens == 4096
    assert request.max_tokens is None


async def test_truncated_summary_is_rejected_instead_of_losing_history():
    model = SummaryModel("length")
    with pytest.raises(ContextCompactionError):
        await history_summarizer(model)(None, history_steps())


def test_chinese_context_is_not_counted_as_four_characters_per_token():
    text = "羽绒服商品资料" * 100
    count = ConversationTokenCounter().count(
        ContextCountInput(
            instructions="",
            messages=(UserMessage(content=text),),
            tools=(),
            context_view=ContextView(()),
        )
    )
    assert count >= len(text)


class ProgressArguments(ContractModel):
    step: int


class LongWorkflowModel(SummaryModel):
    async def stream(self, request):
        request = OpenAIRequest.model_validate(request)
        self.requests.append(request)
        step = len(self.requests)
        calls = (
            (
                OpenAIStreamToolCall(
                    index=0,
                    id=f"progress-{step}",
                    function=OpenAIStreamFunction(
                        name="record_progress", arguments=json.dumps({"step": step})
                    ),
                ),
            )
            if step <= 40
            else ()
        )
        yield OpenAIStreamChunk(
            model=self.model,
            choices=(
                OpenAIStreamChoice(
                    delta=OpenAIStreamDelta(content=None if calls else "图文已完成", tool_calls=calls)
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
            usage=OpenAIUsage(prompt_tokens=100, completion_tokens=512, total_tokens=612),
        )


async def test_canvas_workflow_continues_past_old_step_and_total_output_caps(projects, tmp_path):
    project_id, execution = enqueue(projects)
    model = LongWorkflowModel()

    async def progress(context, arguments):
        return {"completed_step": arguments["step"]}

    tool = FunctionTool(
        ToolDescriptor(name="record_progress", code="record_progress", description="Record progress"),
        progress,
        ProgressArguments,
    )
    coordinator = Coordinator(projects, model, image_tool=lambda execution: tool)
    try:
        await asyncio.wait_for(Owner(projects, coordinator).execute(execution), timeout=30)
        state = projects.snapshot(project_id)
        assert state.executions[0].state == "succeeded"
        assert state.executions[0].usage["model_calls"] == 41
        assert state.executions[0].usage["budget_output_tokens"] == 41 * 512
        assert state.messages[-1].text == "图文已完成"
        assert all(request.max_completion_tokens == 8192 for request in model.requests)
    finally:
        await coordinator.close()


async def test_canvas_runner_uses_summary_when_history_crosses_context_threshold(projects, tmp_path):
    project_id, execution = enqueue(projects)
    execution = execution.model_copy(
        update={"model_configuration_id": "context-model", "model_binding_fingerprint": "context-binding"}
    )
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "execution", execution.execution_id, execution)
    model = LongWorkflowModel()
    limits = conversation_limits().model_copy(
        update={
            "context_budget": ContextBudget(
                window_tokens=40_000, output_reserve=8192, compact_at=25_000, recent_tokens=16_000
            )
        }
    )

    async def progress(context, arguments):
        return {"step": arguments["step"], "result": "已生成 av_preserved，等待汇总；" * 120}

    tool = FunctionTool(
        ToolDescriptor(name="record_progress", code="record_progress", description="Record progress"),
        progress,
        ProgressArguments,
    )
    coordinator = Coordinator(projects, None, lambda execution: (model, limits), lambda execution: tool)
    try:
        await asyncio.wait_for(Owner(projects, coordinator).execute(execution), timeout=30)
        assert projects.snapshot(project_id).executions[0].state == "succeeded"
        assert model.summary_requests
        assert any("不可重复生图" in str(request.messages) for request in model.requests)
    finally:
        await coordinator.close()
