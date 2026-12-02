import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass

from fastapi import FastAPI
from pleiad.models.openai.client import OpenAIModelClient
from pleiad.orchestration.collaboration.errors import CollaborationStorageError
from pleiad.runtime.limits import RunLimits
from pleiad.sessions.errors import SessionStorageError
from pleiad.tools.base import FunctionTool
from psycopg import Error as PostgresError

from canvas.agents.tools.deliveries import delivery_tool
from canvas.agents.tools.images import ImageTools
from canvas.application.assets.resolver import ProjectImageResolver
from canvas.application.assets.service import Assets
from canvas.application.credits.service import CreditService
from canvas.application.deliveries.service import Deliveries
from canvas.application.model_settings.service import ModelManagement
from canvas.application.projects.service import Projects
from canvas.bootstrap.settings import Settings
from canvas.domain.errors import CanvasError
from canvas.domain.executions import Execution
from canvas.infrastructure.content.store import ContentStore
from canvas.infrastructure.persistence.connection import Connection
from canvas.infrastructure.persistence.database import Database
from canvas.infrastructure.persistence.pg_sdk import PostgresCollaborationStore, PostgresSessionStore
from canvas.infrastructure.persistence.postgres import PostgresEngine
from canvas.infrastructure.persistence.postgres_owner import PostgresOwnerLock
from canvas.infrastructure.providers.chat import openai_chat_options
from canvas.runtime.context import conversation_limits
from canvas.runtime.coordinator import Coordinator
from canvas.runtime.host import Owner
from canvas.runtime.ownership import WorkspaceOwnerLock

LOGGER = logging.getLogger(__name__)


class OwnershipLost(RuntimeError):
    """Signal that this process must stop its runtime tasks."""


@dataclass(frozen=True)
class PostgresJournals:
    """Hold the two SDK stores that must initialize after the product schema."""

    sessions: PostgresSessionStore
    collaborations: PostgresCollaborationStore

    def initialize(self) -> None:
        """Install SDK tables before starting recovery."""
        self.sessions.initialize()
        self.collaborations.initialize()


@dataclass
class Services:
    """Own concrete workspace dependencies and the runtime lifespan in one place."""

    settings: Settings
    database: Database
    content: ContentStore
    credits: CreditService
    projects: Projects
    assets: Assets
    deliveries: Deliveries
    management: ModelManagement
    lock: WorkspaceOwnerLock
    coordinator: Coordinator | None
    postgres_journals: PostgresJournals | None

    @classmethod
    def create(cls, settings: Settings, coordinator: Coordinator | None = None) -> "Services":
        """Compose workspace services without opening a database or starting background work."""
        postgres = settings.postgres
        database_lock = None
        journals = None
        if postgres is not None:
            if coordinator is not None:
                raise ValueError("PostgreSQL mode requires the application's managed coordinator")
            database_lock = PostgresOwnerLock(postgres.conninfo, postgres.schema)
            journals = PostgresJournals(
                PostgresSessionStore(postgres.conninfo, schema=postgres.schema),
                PostgresCollaborationStore(postgres.conninfo, schema=postgres.schema),
            )
        if coordinator is None:
            engine = None if postgres is None else PostgresEngine(postgres.conninfo, schema=postgres.schema)
            database = Database(settings.workspace / "product.sqlite3", engine=engine)
            content = ContentStore(settings.workspace / "content" / "sha256")
            credits = CreditService.from_env(database)
            projects = Projects(database, content, credits)
        else:
            if coordinator.workspace.resolve() != settings.workspace.resolve():
                raise ValueError("Coordinator and application must share the same workspace")
            projects = coordinator.projects
            database, content = projects.database, projects.content
            credits = projects.credits or CreditService.from_env(database)
            projects.credits = credits
        return cls(
            settings,
            database,
            content,
            credits,
            projects,
            Assets(projects),
            Deliveries(projects),
            ModelManagement(database, content),
            WorkspaceOwnerLock(settings.workspace, database_lock),
            coordinator,
            journals,
        )

    def model_binding(self, connection: Connection) -> tuple[str, str]:
        """Freeze the active text binding inside the product acceptance transaction."""
        binding = self.management.binding(connection, "text")
        if binding is None:
            raise CanvasError(409, "model_not_configured", "请配置文本模型。")
        return binding

    def image_binding(self, connection: Connection) -> tuple[str, str] | None:
        """Pin the image configuration independently of the text binding."""
        return self.management.binding(connection, "image")

    def vision_binding(self, connection: Connection) -> tuple[str, str] | None:
        """Freeze the independently configured visual understanding model."""
        return self.management.binding(connection, "vision")

    def image_tool(self, execution: Execution) -> tuple[FunctionTool, ...]:
        """Supply generation only when an activated binding was frozen at acceptance."""
        if execution.image_configuration_id is None:
            return ()
        tools = ImageTools(
            self.management,
            execution,
            ProjectImageResolver(self.projects, execution.project_id),
            credits=self.credits,
        )
        return tools.plan_tool(), tools.tool()

    def model_client(self, execution: Execution) -> tuple[OpenAIModelClient, RunLimits]:
        """Resolve the immutable accepted configuration and its original credential."""
        if execution.model_configuration_id is None:
            raise ValueError("A managed execution must identify its accepted configuration")
        configuration = self.management.configuration(execution.model_configuration_id)
        if (
            configuration.role not in {"text", "vision"}
            or configuration.binding_fingerprint != execution.model_binding_fingerprint
        ):
            raise CanvasError(409, "model_binding_changed", "执行所需的原模型配置不一致。")
        model = OpenAIModelClient(
            provider="volcengine" if configuration.api_type == "volcengine_chat" else "openai",
            model=configuration.model_name,
            api_key=self.management.credential(configuration),
            base_url=configuration.base_url,
            timeout_seconds=configuration.timeout_seconds,
            max_retries=0,
            image_input="supported" if configuration.role == "vision" else "unsupported",
            provider_options=(
                {"extra_body": {"thinking": {"type": "disabled"}}}
                if configuration.api_type == "volcengine_chat"
                else openai_chat_options(configuration) or None
            ),
        )
        limit = (
            8192 if configuration.text_options is None else configuration.text_options["max_output_tokens"]
        )
        if type(limit) is not int:
            raise ValueError("Stored output token limit must be an integer")
        return model, conversation_limits(limit)

    @asynccontextmanager
    async def lifespan(self, app: FastAPI) -> AsyncIterator[None]:
        """Hold ownership until the scheduler and model client have finished cleanup."""
        async with self.lock.hold():
            journals = self.postgres_journals
            try:
                self.database.initialize()
                if journals is not None:
                    journals.initialize()
                self.management.initialize()
            except (PostgresError, SessionStorageError, CollaborationStorageError):
                raise RuntimeError(
                    "Cannot initialize Canvas PostgreSQL persistence; check access and schema permissions"
                ) from None
            binding = (
                Coordinator(
                    self.projects,
                    None,
                    self.model_client,
                    self.image_tool,
                    lambda execution: delivery_tool(self.deliveries, execution),
                    sessions=None if journals is None else journals.sessions,
                    collaborations=None if journals is None else journals.collaborations,
                )
                if self.coordinator is None
                else self.coordinator
            )
            owner = Owner(self.projects, binding)
            app.state.owner = owner
            app.state.models = self.management
            stopping = asyncio.Event()
            async with asyncio.TaskGroup() as group:
                group.create_task(self._run_owner(owner, binding, stopping))
                try:
                    yield
                finally:
                    stopping.set()

    async def _run_owner(self, owner: Owner, binding: Coordinator, stopping: asyncio.Event) -> None:
        """Shut down normally while owned and cancel the runtime immediately on lock loss."""
        try:
            async with asyncio.TaskGroup() as group:
                scheduler = group.create_task(owner.run())
                model_tests = group.create_task(self.management.run_tests())
                monitor = group.create_task(self._monitor_ownership())
                await stopping.wait()
                await owner.shutdown()
                await self.management.shutdown()
                await scheduler
                await model_tests
                monitor.cancel()
        except* OwnershipLost:
            owner.stop()
            LOGGER.error("Lost Canvas database ownership; the runtime is unavailable until restart")
        finally:
            await binding.close()

    async def _monitor_ownership(self) -> None:
        """Cancel grouped runtime tasks if this process can no longer prove ownership."""
        await self.lock.wait_for_loss()
        raise OwnershipLost()
