import asyncio
import json
from collections.abc import Callable
from functools import partial

from pleiad.agent.agent import Agent
from pleiad.models.openai.client import OpenAIModelClient
from pleiad.orchestration.collaboration.endpoint import MemberEndpoint
from pleiad.orchestration.collaboration.store import CollaborationStore
from pleiad.runtime.handle import RunHandle
from pleiad.runtime.limits import RunLimits
from pleiad.sessions.backends.sqlite import SqliteSessionStore
from pleiad.sessions.input import InputEnvelope
from pleiad.sessions.session import Session
from pleiad.sessions.store import SessionStore
from pleiad.tools.base import FunctionTool

from app.agents.prompts import COORDINATOR_PROMPT as PROMPT
from app.agents.runtime.collaboration import ProjectCollaboration, bind_tools
from app.agents.runtime.context import conversation_limits, model_visible_snapshot
from app.agents.runtime.controls import TaskControls
from app.agents.runtime.notifications import ProjectUpdates
from app.agents.runtime.tasks import TaskRecords
from app.domains.conversations.creative_service import current_brief
from app.domains.conversations.execution_models import Execution
from app.domains.projects.models import Project
from app.domains.projects.service import Projects


class Coordinator:
    """Bind project conversations to persistent SDK collaboration and multimodal Runners."""

    def __init__(
        self,
        projects: Projects,
        model: OpenAIModelClient | None,
        model_lookup: Callable[[Execution], tuple[OpenAIModelClient, RunLimits]] | None = None,
        image_tool: Callable[[Execution], FunctionTool | tuple[FunctionTool, ...] | None] | None = None,
        delivery_tool: Callable[[Execution], FunctionTool] | None = None,
        *,
        sessions: SessionStore | None = None,
        collaborations: CollaborationStore | None = None,
    ) -> None:
        """Bind SDK persistence and an optional explicitly configured model."""
        self.updates = ProjectUpdates()
        self.projects = projects
        self.workspace = projects.database.workspace
        self.sessions = (
            SqliteSessionStore(self.workspace / "sessions.sqlite3") if sessions is None else sessions
        )
        self.model = model
        self.model_lookup = model_lookup
        self.image_tool = image_tool
        self.delivery_tool = delivery_tool
        self.bindings: dict[str, tuple[Agent, RunLimits]] = {}
        self.binding_lock = asyncio.Lock()
        self.agent = (
            None if model is None else Agent(name="canvas-coordinator", model=model, prompt=PROMPT, tools=())
        )
        self.task_records = TaskRecords(
            projects.database, self.sessions, self.member_endpoint, collaborations=collaborations
        )
        self.scopes: dict[str, ProjectCollaboration] = {}
        self.scope_lock = asyncio.Lock()
        self.controls = TaskControls(self.task_records, self.scope)

    def member_endpoint(self, project_id: str) -> MemberEndpoint | None:
        """Read an already owned endpoint without opening or recovering a scope."""
        scope = self.scopes.get(project_id)
        if scope is None or not scope.ready.is_set() or scope.stopping.is_set() or scope.failure is not None:
            return None
        return scope.group.root

    async def scope(self, project: Project) -> ProjectCollaboration:
        """Acquire a single service-owned collaboration scope for this project."""
        async with self.scope_lock:
            scope = self.scopes.get(project.project_id)
            if scope is None:
                scope = ProjectCollaboration(
                    project,
                    self.projects,
                    self.task_records,
                    self.binding,
                    self.image_tool,
                    self.vision_binding,
                    self.delivery_tool,
                    partial(self.updates.notify, project.project_id),
                )
                scope.task = asyncio.create_task(
                    scope.run(), name=f"canvas-collaboration-{project.project_id}"
                )
                self.scopes[project.project_id] = scope
            await scope.ready.wait()
            if scope.failure is not None:
                raise scope.failure
            return scope

    async def recover(self) -> None:
        """Recover scope journals only after the deployment acquired its workspace lock."""
        with self.task_records.database.connect() as connection:
            projects = self.task_records.database.all_projects(connection)
        for project in projects:
            if await self.task_records.collaborations.read(project.project_id) is not None:
                await self.scope(project)
        await self.task_records.recover()

    def check_scopes(self) -> None:
        """Surface owned task failures rather than silently losing collaboration updates."""
        for scope in self.scopes.values():
            if scope.task is not None and scope.task.done():
                scope.task.result()

    async def binding(self, execution: Execution) -> tuple[Agent, RunLimits] | None:
        """Resolve only the immutable binding accepted for this execution.

        Args:
            execution: Product execution with a fixed configuration identity.

        Returns:
            The bound agent and limits, or None for an unconfigured embedded run.

        Raises:
            RuntimeError: If a pinned configuration lacks its runtime resolver.
        """
        configuration_id = execution.model_configuration_id
        if configuration_id is None:
            if self.agent is None:
                return None
            return self.agent, conversation_limits()
        async with self.binding_lock:
            if configuration_id not in self.bindings:
                if self.model_lookup is None:
                    raise RuntimeError("A pinned model configuration requires its resolver")
                model, limits = await asyncio.to_thread(self.model_lookup, execution)
                agent = Agent(
                    name=f"canvas-coordinator-{configuration_id}", model=model, prompt=PROMPT, tools=()
                )
                self.bindings[configuration_id] = agent, limits
        return self.bindings[configuration_id]

    async def vision_binding(self, execution: Execution) -> tuple[Agent, RunLimits] | None:
        """Resolve a pinned visual model independently of the text coordinator."""
        if execution.vision_configuration_id is None:
            return None
        return await self.binding(
            execution.model_copy(
                update={
                    "model_configuration_id": execution.vision_configuration_id,
                    "model_binding_fingerprint": execution.vision_binding_fingerprint,
                }
            )
        )

    def session(self, project: Project) -> Session:
        """Return the one permanent SDK Session for the given project."""
        return Session(project.main_session_id, self.sessions)

    async def start(self, project: Project, execution: Execution) -> RunHandle:
        """Enqueue the frozen setup, intent provenance, and image roles with the user message.

        Raises:
            RuntimeError: If the model has not been configured.
        """
        binding = await self.binding(execution)
        if binding is None:
            raise RuntimeError("The coordinator model is not configured")
        agent, limits = binding
        scope = await self.scope(project)
        brief = current_brief(scope.resolver.projects, project.project_id)
        runtime_execution = execution.model_copy(
            update={
                "input_snapshot": {
                    **execution.input_snapshot,
                    "creative_brief": None if brief is None else brief.model_dump(mode="json"),
                }
            }
        )
        agent, runner = bind_tools(
            agent,
            scope.root_tools(runtime_execution),
            scope.resolver,
            event_sink=partial(self.updates.notify, project.project_id),
        )
        session = self.session(project)
        await session.enqueue(
            InputEnvelope(
                input_id=runtime_execution.message_id,
                kind="user",
                source="canvas",
                content=json.dumps(
                    model_visible_snapshot(runtime_execution.input_snapshot), ensure_ascii=False
                ),
                causation_id=runtime_execution.execution_id,
            )
        )
        return await runner.start(
            agent,
            session=session,
            invocation_id=runtime_execution.invocation_id,
            input_ids=(runtime_execution.message_id,),
            input_mode="batch",
            limits=limits,
        )

    async def close(self) -> None:
        """Release the provider client after all owned runs have settled."""
        try:
            async with asyncio.TaskGroup() as group:
                for scope in self.scopes.values():
                    group.create_task(scope.close())
        finally:
            if self.model is not None:
                await self.model.aclose()
            for binding in self.bindings.values():
                await binding[0].model.aclose()
