from typing import Literal

from pydantic import (
    Field,
)

from app.core.types import Record, now
from app.domains.assets.models import AnnotationSet
from app.domains.conversations.a2ui_models import SurfaceSubmission


class Message(Record):
    """Keep formal chat order independent of product event order."""

    message_id: str
    project_id: str
    chat_sequence: int = Field(ge=1)
    role: Literal["user", "assistant"]
    text: str
    attachment_version_ids: list[str]
    execution_id: str
    referenced_task_ids: list[str] = Field(default_factory=list)
    annotation_references: list[AnnotationSet] = Field(default_factory=list)
    a2ui_submission: SurfaceSubmission | None = None
    created_at: str = Field(default_factory=now)
