import asyncio
import json
from collections.abc import Awaitable, Callable
from dataclasses import replace
from functools import partial
from typing import Literal, cast

from pleiad.agent.agent import Agent
from pleiad.budgets import BudgetLedger
from pleiad.contracts import ContractModel, JsonObject, ToolRef
from pleiad.events.contracts import EventSink
from pleiad.messages.images import ImageBlock
from pleiad.messages.message import TextBlock
from pleiad.models.openai.client import OpenAIModelClient
from pleiad.orchestration.collaboration.binding import CollaborationHost, WorkAdmission, WorkBinding
from pleiad.orchestration.collaboration.contracts import (
    CollaborationLimits,
    MessageRequest,
    SpawnRequest,
    WorkPermit,
    WorkProposal,
    WorkRejection,
)
from pleiad.orchestration.collaboration.endpoint import MemberEndpoint
from pleiad.orchestration.collaboration.group import CollaborationGroup
from pleiad.orchestration.collaboration.tools import collaboration_tools
from pleiad.runtime.execution.loop import AgentLoop
from pleiad.runtime.limits import RunLimits
from pleiad.runtime.policy import HostPolicy
from pleiad.runtime.runner import Runner
from pleiad.sessions.input import InputEnvelope
from pleiad.sessions.session import Session
from pleiad.skills.loader import SkillLoader
from pleiad.tools.base import FunctionTool, ToolFailure, ToolOutput
from pleiad.tools.contracts import ToolContext, ToolDescriptor, ToolPolicy
from pleiad.tools.errors import ToolExecutionFailedError
from pleiad.tools.registry import ToolRegistry
from pydantic import Field

from app.agents.prompts import specialist_prompt
from app.agents.runtime.context import (
    ConversationTokenCounter,
    conversation_limits,
    history_summarizer,
    model_visible_snapshot,
)
from app.agents.runtime.images import TextContextRenderer, input_blocks
from app.agents.runtime.tasks import TaskRecords
from app.agents.runtime.tool_runtime import CanvasToolRuntime
from app.agents.tools.creative import CreativeTools
from app.core.exceptions import CanvasError
from app.domains.assets.resolver import ProjectImageResolver
from app.domains.conversations.creative_service import current_brief
from app.domains.conversations.execution_models import Execution
from app.domains.conversations.task_models import AgentTask
from app.domains.projects.models import Project
from app.domains.projects.service import Projects
from app.domains.projects.turn_context import (
    image_descriptor,
    indexed_references,
    reference_descriptor,
)


class SpawnTask(ContractModel):
    """Describe a member assignment without allowing model-selected authority."""

    role: Literal["text", "vision"] = "text"
    image_version_ids: list[str] = Field(
        default_factory=list,
        max_length=16,
        description="For vision: exact project image IDs to inspect, including new backgrounds/previews. "
        "Omit to use frozen project references and current attachments. "
        "Text specialists never receive pixels.",
    )
    title: str = Field(min_length=1, max_length=80)
    instructions: str = Field(
        min_length=1,
        max_length=12000,
        description="State the objective, allowed facts/inputs, scope and exclusions, output format, "
        "and completion criteria. Specify whether image generation is requested; avoid overlapping tasks.",
    )


class FollowupTask(ContractModel):
    """Continue an existing member using the current root Run's authority."""

    member_id: str = Field(min_length=1)
    title: str | None = Field(
        default=None,
        min_length=1,
        max_length=80,
        description="Short action title for new work. Active work keeps its existing title.",
    )
    image_version_ids: list[str] = Field(default_factory=list, max_length=16)
    instructions: str = Field(
        min_length=1,
        max_length=12000,
        description="Describe the specific continuation or correction and required deliverable, "
        "including constraints that must remain unchanged.",
    )
    expected_run_id: str | None = None


def load_tool(tool: FunctionTool, descriptor: ToolDescriptor) -> FunctionTool:
    """Keep the SDK endpoint's scope and ledger shared across registry loads."""
    if tool.descriptor != descriptor:
        raise ValueError("Unexpected tool binding")

    async def execute(context: ToolContext, arguments: JsonObject) -> ToolOutput:
        """Return expected product validation failures for the model to correct."""
        try:
            return await tool.execute(context, arguments)
        except CanvasError as error:
            return ToolFailure(
                error=ToolExecutionFailedError(error.message),
                output={"status": error.code, "reason": error.message, "details": error.details},
            )

    return FunctionTool(
        descriptor,
        execute,
        tool.parameters_type,
        policy=tool.policy,
        required_permissions=tool.required_permissions,
        budget_ledger=tool.budget_ledger,
        execution_scope=tool.execution_scope,
    )


def bind_tools(
    agent: Agent,
    tools: tuple[FunctionTool, ...],
    resolver: ProjectImageResolver,
    *,
    vision: bool = False,
    event_sink: EventSink | None = None,
) -> tuple[Agent, Runner]:
    """Compose real SDK tools, image resolution, and one member recipe."""
    registry = ToolRegistry()
    for tool in tools:
        registry.register(tool.descriptor, partial(load_tool, tool))
    bound = replace(agent, tools=tuple(ToolRef(tool.descriptor.code) for tool in tools))
    runtime = CanvasToolRuntime()
    if not isinstance(agent.model, OpenAIModelClient):
        raise ValueError("Canvas requires an OpenAI-compatible model binding")
    return bound, Runner(
        tools=registry,
        skills=SkillLoader(),
        tool_runtime=runtime,
        host_policy=HostPolicy(timeout_seconds=None, max_model_steps=None, max_output_tokens=None),
        loop=AgentLoop(runtime, context_renderer=None if vision else TextContextRenderer()),
        history_summarizer=history_summarizer(agent.model),
        image_resolver=resolver,
        token_counter=ConversationTokenCounter(),
        event_sink=event_sink,
    )


class ProjectCollaboration:
    """Own one project's persistent SDK scope across conversation invocations."""

    def __init__(
        self,
        project: Project,
        projects: Projects,
        records: TaskRecords,
        binding: Callable[[Execution], Awaitable[tuple[Agent, RunLimits] | None]],
        image_tool: Callable[[Execution], FunctionTool | tuple[FunctionTool, ...] | None] | None,
        vision_binding: Callable[[Execution], Awaitable[tuple[Agent, RunLimits] | None]] | None = None,
        delivery_tool: Callable[[Execution], FunctionTool] | None = None,
        event_sink: EventSink | None = None,
    ) -> None:
        """Keep runtime lifetime, model ownership and product authorization separate."""
        self.project = project
        self.records = records
        self.binding = binding
        self.image_tool = image_tool
        self.vision_binding = vision_binding
        self.delivery_tool = delivery_tool
        self.event_sink = event_sink
        self.resolver = ProjectImageResolver(projects, project.project_id)
        self.group = CollaborationGroup(
            project.project_id,
            root_session=Session(project.main_session_id, records.sessions),
            sessions=records.sessions,
            store=records.collaborations,
            host=CollaborationHost(self.admit, self.rebind),
            budgets=BudgetLedger(),
            limits=CollaborationLimits(max_active_runs=4, max_queued_work=8, max_members=128, max_depth=1),
            close_on_exit=False,
        )
        self.ready = asyncio.Event()
        self.stopping = asyncio.Event()
        self.failure: BaseException | None = None
        self.task: asyncio.Task[None] | None = None

    async def run(self) -> None:
        """Recover only under the host's workspace lock and own all scope tasks."""
        try:
            persisted = await self.records.collaborations.read(self.project.project_id)
            if persisted is not None:
                await self.group.recover(expected_epoch=persisted.owner_epoch)
            async with self.group:
                await self.records.sync(self.project.project_id)
                self.ready.set()
                while not self.stopping.is_set():
                    await self.records.sync(self.project.project_id)
                    try:
                        await asyncio.wait_for(self.stopping.wait(), timeout=0.2)
                    except TimeoutError:
                        continue
            await self.records.sync(self.project.project_id)
        except BaseException as error:
            self.failure = error
            raise
        finally:
            self.ready.set()

    async def close(self) -> None:
        """Ask the owning task to settle and detach while retaining member history."""
        self.stopping.set()
        if self.task is not None:
            await self.task

    async def execution(self, proposal: WorkProposal) -> Execution:
        """Find the accepted root execution from its original SDK invocation."""
        if proposal.authority.run_id is None:
            raise ValueError("Work requires a root Run")
        snapshot = await self.records.sessions.run(self.project.main_session_id, proposal.authority.run_id)
        with self.records.database.connect() as connection:
            executions = self.records.database.records(
                connection, self.project.project_id, "execution", Execution
            )
        execution = next((item for item in executions if item.invocation_id == snapshot.invocation_id), None)
        if execution is None:
            raise ValueError("The owning product execution is missing")
        return execution

    def member_role(self, member_id: str) -> str:
        """Retain visual membership across followups and recovered Work admissions."""
        return (
            "vision"
            if any(
                work.proposal.member_id == member_id
                and work.permit is not None
                and work.permit.binding_key.endswith(":vision")
                for work in self.group.state.works.values()
            )
            else "text"
        )

    async def work_binding(
        self,
        execution: Execution,
        endpoint: MemberEndpoint,
        role: str = "text",
        image_version_ids: list[str] | None = None,
    ) -> WorkBinding | WorkRejection:
        """Recheck project access and bind the exact accepted model and image tools."""
        with self.records.database.connect() as connection:
            project = self.records.database.get(connection, execution.project_id, Project)
        if project.archived_at is not None:
            return WorkRejection(code="project_archived", message="The project is archived")
        try:
            if role == "vision":
                selected = None if self.vision_binding is None else await self.vision_binding(execution)
            else:
                selected = await self.binding(execution)
        except CanvasError as error:
            return WorkRejection(code=error.code, message=str(error))
        if selected is None:
            return WorkRejection(code="model_not_configured", message=f"{role} model is unavailable")
        agent, limits = selected
        tools = tuple(
            tool
            for tool in collaboration_tools(endpoint)
            if tool.descriptor.name in {"send_message", "list_agents"}
        )
        provided = None if self.image_tool is None else self.image_tool(execution)
        images = (provided,) if isinstance(provided, FunctionTool) else (provided or ())
        if role == "vision":
            tools += (
                CreativeTools(self.resolver.projects, execution).review_tool(
                    image_version_ids or [], self.group.session(endpoint.member_id).session_id
                ),
            )
        else:
            tools += tuple(tool for tool in images if tool.descriptor.name == "create_images")
        child = Agent(
            name="canvas-specialist",
            model=agent.model,
            tools=(),
            prompt=specialist_prompt(endpoint.member_id, role),
        )
        child, runner = bind_tools(
            child, tools, self.resolver, vision=role == "vision", event_sink=self.event_sink
        )
        return WorkBinding(
            child, runner, f"canvas:{execution.execution_id}" + (":vision" if role == "vision" else "")
        )

    async def admit(self, proposal: WorkProposal, endpoint: MemberEndpoint) -> WorkAdmission | WorkRejection:
        """Register one product task per SDK Work before any model request."""
        if proposal.profile_id != "worker" or proposal.actor_id != self.group.root.member_id:
            return WorkRejection(code="profile_denied", message="Only root-owned Canvas workers are allowed")
        execution = await self.execution(proposal)
        content = proposal.content.content
        raw = (
            content
            if isinstance(content, str)
            else "\n".join(block.text for block in content if isinstance(block, TextBlock))
        )
        payload = json.loads(raw)
        role = payload.get("role", self.member_role(proposal.member_id))
        image_version_ids = payload.get("image_version_ids", [])
        bound = await self.work_binding(execution, endpoint, role, image_version_ids)
        if isinstance(bound, WorkRejection):
            return bound
        selected = (
            await self.vision_binding(execution)
            if role == "vision" and self.vision_binding is not None
            else await self.binding(execution)
        )
        if selected is None:
            raise ValueError("An accepted binding disappeared")
        limits = selected[1]
        assignment = payload["assignment"]
        if not isinstance(assignment, str):
            raise ValueError("Canvas assignment must be text")
        self.records.create(
            AgentTask(
                task_id=proposal.work_id,
                project_id=execution.project_id,
                execution_id=execution.execution_id,
                title=payload.get("title") or self.group.state.members[proposal.member_id].title,
                instructions=assignment,
                role=role,
                image_version_ids=image_version_ids,
                scope_id=proposal.scope_id,
                member_id=proposal.member_id,
                session_id=proposal.session_id,
            )
        )
        return WorkAdmission(
            WorkPermit(
                authorization_ref=proposal.work_id,
                binding_key=bound.binding_key,
                limits=conversation_limits(limits.max_response_output_tokens),
            ),
            bound,
        )

    async def rebind(
        self, proposal: WorkProposal, permit: WorkPermit, endpoint: MemberEndpoint
    ) -> WorkBinding | WorkRejection:
        """Reauthorize queued or resumed Work without changing its product binding."""
        task = self.records.task(self.project.project_id, proposal.work_id)
        with self.records.database.connect() as connection:
            execution = self.records.database.get(connection, task.execution_id, Execution)
        if permit.authorization_ref != task.task_id or permit.binding_key not in {
            f"canvas:{execution.execution_id}",
            f"canvas:{execution.execution_id}:vision",
        }:
            return WorkRejection(code="binding_changed", message="The original work binding changed")
        return await self.work_binding(
            execution,
            endpoint,
            "vision" if task.role == "vision" or permit.binding_key.endswith(":vision") else "text",
            task.image_version_ids,
        )

    def work_input(
        self,
        execution: Execution,
        role: str,
        instructions: str,
        image_ids: list[str],
        *,
        title: str | None = None,
    ) -> str | tuple[TextBlock | ImageBlock, ...]:
        """Resolve exact scoped image bytes for each Work, including newly rendered previews."""
        if role != "vision" and image_ids:
            raise CanvasError(422, "invalid_request", "只有视觉专员可以接收图片像素。")
        snapshot = dict(execution.input_snapshot)
        brief = current_brief(self.resolver.projects, execution.project_id)
        snapshot["creative_brief"] = None if brief is None else brief.model_dump(mode="json")
        frozen_references = indexed_references(snapshot)
        selected = image_ids
        if role == "vision" and not selected:
            attachments = snapshot.get("images", [])
            selected = list(frozen_references) or (
                [
                    image["reference"]
                    for image in attachments
                    if isinstance(image, dict) and isinstance(image.get("reference"), str)
                ]
                if isinstance(attachments, list)
                else []
            )
            if not selected and brief is not None:
                selected = list(brief.brief.product_reference_ids)
        images = []
        selected_references = []
        review_targets = []
        with self.records.database.connect() as connection:
            for image_id in dict.fromkeys(selected):
                version = self.resolver.projects.version(
                    connection, execution.project_id, cast(str, image_id)
                )
                self.resolver.projects.content.read(version)
                images.append(image_descriptor(version))
                selected_references.append(
                    frozen_references.get(version.asset_version_id)
                    or reference_descriptor(
                        version, kind=version.reference_kind or "general", source="visual_assignment"
                    )
                )
                if role == "vision" and version.role == "preview":
                    review_targets.append(
                        {
                            "preview_version_id": version.asset_version_id,
                            "background_version_id": version.parent_version_id,
                            "artwork": version.provenance.get("artwork"),
                            "layout": version.provenance.get("layout"),
                        }
                    )
        if role == "vision":
            snapshot["images"] = images
            snapshot["selected_image_references"] = selected_references
        return input_blocks(
            json.dumps(
                {
                    "role": role,
                    "assignment": instructions,
                    **({"title": title.strip()} if title else {}),
                    "product_context": model_visible_snapshot(snapshot),
                    "image_version_ids": list(dict.fromkeys(selected)),
                    "review_targets": review_targets,
                },
                ensure_ascii=False,
            ),
            execution.model_copy(update={"input_snapshot": snapshot if role == "vision" else {}}),
        )

    def root_tools(self, execution: Execution) -> tuple[FunctionTool, ...]:
        """Bind model-facing commands to the trusted root, injecting frozen image context."""
        endpoint = self.group.root

        async def spawn(context: ToolContext, arguments: JsonObject) -> JsonObject:
            request = SpawnTask.model_validate(arguments)
            result = await endpoint.spawn(
                SpawnRequest(
                    request_id=context.call_id,
                    profile_id="worker",
                    title=request.title,
                    content=InputEnvelope(
                        input_id=context.call_id,
                        kind="user",
                        source="canvas",
                        content=self.work_input(
                            execution, request.role, request.instructions, request.image_version_ids
                        ),
                    ),
                ),
                context,
            )
            await self.records.sync(execution.project_id)
            return result.model_dump(mode="json")

        async def followup(context: ToolContext, arguments: JsonObject) -> JsonObject:
            request = FollowupTask.model_validate(arguments)
            role = self.member_role(request.member_id)
            result = await endpoint.followup(
                MessageRequest(
                    request_id=context.call_id,
                    member_id=request.member_id,
                    expected_run_id=request.expected_run_id,
                    content=InputEnvelope(
                        input_id=context.call_id,
                        kind="user",
                        source="canvas",
                        content=self.work_input(
                            execution,
                            role,
                            request.instructions,
                            request.image_version_ids,
                            title=request.title,
                        ),
                    ),
                ),
                context,
            )
            await self.records.sync(execution.project_id)
            return result.model_dump(mode="json")

        tools = tuple(
            tool
            for tool in collaboration_tools(endpoint)
            if tool.descriptor.name not in {"spawn_agent", "followup_task"}
        )
        for name, description, function, schema in (
            (
                "spawn_agent",
                "Create an independent Canvas specialist. Returns member_id and work_id; "
                "acceptance is not completion.",
                spawn,
                SpawnTask,
            ),
            (
                "followup_task",
                "Continue a known member, reusing its Session. For active work supply expected_run_id. "
                "Idle work uses this root Run's new budget.",
                followup,
                FollowupTask,
            ),
        ):
            tools += (
                FunctionTool(
                    ToolDescriptor(name=name, code=name, description=description),
                    function,
                    schema,
                    budget_ledger=self.group.budgets,
                    execution_scope=endpoint.execution_scope,
                    policy=ToolPolicy(timeout_seconds=65, parallel_safe=True),
                ),
            )
        provided = None if self.image_tool is None else self.image_tool(execution)
        images = (provided,) if isinstance(provided, FunctionTool) else (provided or ())
        tools += images
        tools += CreativeTools(self.resolver.projects, execution).tools()
        if self.delivery_tool is not None:
            tools += (self.delivery_tool(execution),)
        return tools
