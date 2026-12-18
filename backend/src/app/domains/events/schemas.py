"""Typed project stream messages built from Pleiad's original run event classes."""

from typing import Annotated, Literal

from pleiad.events.context import (
    ContextCompactionCancelledEvent,
    ContextCompactionCompletedEvent,
    ContextCompactionFailedEvent,
    ContextCompactionStartedEvent,
)
from pleiad.events.message import (
    MessageAbortedEvent,
    MessageCompletedEvent,
    MessageRefusalDeltaEvent,
    MessageStartedEvent,
    MessageTextDeltaEvent,
    MessageToolCallDeltaEvent,
)
from pleiad.events.runtime import (
    HandoffCompletedEvent,
    HandoffStartedEvent,
    ModelCompletedEvent,
    ModelFailedEvent,
    ModelStartedEvent,
    ModelStepCompletedEvent,
    ModelStepStartedEvent,
    RunCancelledEvent,
    RunCompletedEvent,
    RunFailedEvent,
    RunPausedEvent,
    RunResumedEvent,
    RunStartedEvent,
    ToolCompletedEvent,
    ToolInterruptedEvent,
    ToolStartedEvent,
)
from pydantic import Field, TypeAdapter

from app.core.types import JsonMap, Record
from app.domains.assets.models import AnnotationSet, AssetSelection, AssetVersion, ExportArchive
from app.domains.conversations.a2ui_models import A2UISurface
from app.domains.conversations.execution_models import Execution
from app.domains.conversations.models import Message
from app.domains.conversations.task_models import AgentTask
from app.domains.deliveries.models import Delivery
from app.domains.projects.models import ProductRevision, Project, ProjectSetup
from app.domains.projects.responses import TaskDetail

type RunEventPayload = Annotated[
    RunStartedEvent
    | RunResumedEvent
    | RunCompletedEvent
    | RunFailedEvent
    | RunCancelledEvent
    | RunPausedEvent
    | ModelStepStartedEvent
    | ModelStepCompletedEvent
    | ModelStartedEvent
    | ModelCompletedEvent
    | ModelFailedEvent
    | ToolStartedEvent
    | ToolCompletedEvent
    | ToolInterruptedEvent
    | HandoffStartedEvent
    | HandoffCompletedEvent
    | MessageStartedEvent
    | MessageTextDeltaEvent
    | MessageToolCallDeltaEvent
    | MessageRefusalDeltaEvent
    | MessageCompletedEvent
    | MessageAbortedEvent
    | ContextCompactionStartedEvent
    | ContextCompactionCompletedEvent
    | ContextCompactionFailedEvent
    | ContextCompactionCancelledEvent,
    Field(discriminator="kind"),
]


class RunEvent(Record):
    """Associate an original run event with its owning project and durable position."""

    source: Literal["run"] = "run"
    project_id: str
    execution_id: str
    task_id: str | None = None
    session_id: str
    sequence: int = Field(ge=1)
    event: RunEventPayload


class EntityChange[Kind: str, Entity: Record](Record):
    """Bind each product entity kind to its exact serialized model."""

    source: Literal["product"] = "product"
    sequence: int = Field(ge=1)
    project_id: str
    type: str
    entity_id: str
    revision: int
    entity_kind: Kind
    entity: Entity
    project: Project


type ProductChangedEvent = Annotated[
    EntityChange[Literal["project"], Project]
    | EntityChange[Literal["message"], Message]
    | EntityChange[Literal["execution"], Execution]
    | EntityChange[Literal["asset_version"], AssetVersion]
    | EntityChange[Literal["product_revision"], ProductRevision]
    | EntityChange[Literal["project_setup"], ProjectSetup]
    | EntityChange[Literal["annotation_set"], AnnotationSet]
    | EntityChange[Literal["asset_selection"], AssetSelection]
    | EntityChange[Literal["agent_task"], AgentTask]
    | EntityChange[Literal["delivery"], Delivery]
    | EntityChange[Literal["a2ui_surface"], A2UISurface]
    | EntityChange[Literal["export_archive"], ExportArchive],
    Field(discriminator="entity_kind"),
]
product_change_adapter = TypeAdapter(ProductChangedEvent)


class TaskDetailEvent(Record):
    """Publish task control availability and input consumption."""

    source: Literal["task"] = "task"
    project_id: str
    task_id: str
    detail: TaskDetail


type ProjectEvent = Annotated[RunEvent | ProductChangedEvent | TaskDetailEvent, Field(discriminator="source")]


def project_event_schema() -> JsonMap:
    """Export the project stream contract without constructing an application."""
    return TypeAdapter(ProjectEvent).json_schema()
