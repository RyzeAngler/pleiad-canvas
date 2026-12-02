import asyncio
import sqlite3
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass

from fastapi import FastAPI
from pleiad.models.openai.client import OpenAIModelClient
from pleiad.runtime.limits import RunLimits
from pleiad.tools.base import FunctionTool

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
from canvas.infrastructure.persistence.database import Database
from canvas.infrastructure.providers.chat import openai_chat_options
from canvas.runtime.context import conversation_limits
from canvas.runtime.coordinator import Coordinator
from canvas.runtime.host import Owner, WorkspaceLock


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
    lock: WorkspaceLock
    coordinator: Coordinator | None

    @classmethod
    def create(cls, settings: Settings, coordinator: Coordinator | None = None) -> "Services":
        """Compose workspace services without opening a database or starting background work."""
        if coordinator is None:
            database = Database(settings.workspace / "product.sqlite3")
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
            WorkspaceLock(settings.workspace),
            coordinator,
        )

    def model_binding(self, connection: sqlite3.Connection) -> tuple[str, str]:
        """Freeze the active text binding inside the product acceptance transaction."""
        binding = self.management.binding(connection, "text")
        if binding is None:
            raise CanvasError(409, "model_not_configured", "请配置文本模型。")
        return binding

    def image_binding(self, connection: sqlite3.Connection) -> tuple[str, str] | None:
        """Pin the image configuration independently of the text binding."""
        return self.management.binding(connection, "image")

    def vision_binding(self, connection: sqlite3.Connection) -> tuple[str, str] | None:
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
        self.lock.acquire()
        try:
            self.database.initialize()
            self.management.initialize()
            binding = (
                Coordinator(
                    self.projects,
                    None,
                    self.model_client,
                    self.image_tool,
                    lambda execution: delivery_tool(self.deliveries, execution),
                )
                if self.coordinator is None
                else self.coordinator
            )
            owner = Owner(self.projects, binding)
            app.state.owner = owner
            app.state.models = self.management
            try:
                async with asyncio.TaskGroup() as group:
                    group.create_task(owner.run())
                    group.create_task(self.management.run_tests())
                    try:
                        yield
                    finally:
                        await owner.shutdown()
                        await self.management.shutdown()
            finally:
                await binding.close()
        finally:
            self.lock.release()
