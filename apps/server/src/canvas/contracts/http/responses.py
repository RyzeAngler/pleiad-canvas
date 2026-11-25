from typing import Literal

from pydantic import (
    Field,
    field_validator,
)

from canvas.domain.a2ui import A2UISurface
from canvas.domain.assets import AnnotationSet, AssetSelection, AssetVersion
from canvas.domain.common import JsonMap, Record
from canvas.domain.conversations import Message
from canvas.domain.deliveries import Delivery
from canvas.domain.executions import Execution
from canvas.domain.projects import ProductRevision, Project, ProjectSetup
from canvas.domain.publication import publication_projection
from canvas.domain.tasks import AgentTask


class TaskDetail(Record):
    """Return task controls and input consumption; SDK events use the project stream."""

    task: AgentTask
    can_followup: bool = False
    can_interrupt: bool = False
    messages: list["TaskMessageStatus"] = Field(default_factory=list)


class TaskMessageStatus(Record):
    """Show durable control acceptance separately from actual model consumption."""

    command_id: str
    text: str
    state: Literal["pending", "received", "delivered", "consumed", "retained", "revoked", "rejected"]
    message_id: str | None = None
    step_id: str | None = None


class Receipt(Record):
    """Acknowledge an atomic command commit without implying task completion."""

    command_id: str
    duplicate: bool = False
    event_sequence: int
    result: JsonMap

    @field_validator("result")
    @classmethod
    def normalize_delivery_result(cls, value: JsonMap) -> JsonMap:
        """Return plain legacy delivery acknowledgements without changing other command results."""
        result = publication_projection(value)
        nested = result.get("delivery")
        if isinstance(nested, dict):
            result = {**result, "delivery": publication_projection(nested)}
        return result


class Snapshot(Record):
    """Return one consistent project view and global event watermark."""

    project: Project
    event_sequence: int
    messages: list[Message]
    executions: list[Execution]
    asset_versions: list[AssetVersion]
    product_revision: ProductRevision | None
    project_setup: ProjectSetup | None = None
    annotation_sets: list[AnnotationSet] = Field(default_factory=list)
    selections: list[AssetSelection] = Field(default_factory=list)
    agent_tasks: list[AgentTask] = Field(default_factory=list)
    deliveries: list[Delivery] = Field(default_factory=list)
    a2ui_surfaces: list[A2UISurface] = Field(default_factory=list)
