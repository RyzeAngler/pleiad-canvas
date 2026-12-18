import json
from typing import Annotated, Literal, Self

from pydantic import (
    Field,
    StringConstraints,
    model_validator,
)

from app.core.types import Identifier, JsonMap, NonBlank, Record
from app.domains.assets.models import ImageNote
from app.domains.conversations.a2ui_catalog import ActionId
from app.domains.deliveries.models import Artwork
from app.domains.projects.models import Fact, ProjectSetupValues, TurnOverrides


class Command(Record):
    """Carry a stable identity across transport retries."""

    command_id: Identifier


class ControlTask(Command):
    """Target the exact observed Work/Run without granting permission to start another."""

    action: Literal["followup", "interrupt"]
    expected_run_id: Identifier
    text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=12000)] = ""

    @model_validator(mode="after")
    def validate_action(self) -> Self:
        """Require followup text and reject irrelevant interrupt payloads."""
        if self.action == "followup" and not self.text:
            raise ValueError("Followup requires text")
        if self.action == "interrupt" and self.text:
            raise ValueError("Interrupt cannot carry text")
        return self


class TaskControlRecord(Record):
    """Retain a product control intent across the SDK/product commit boundary."""

    project_id: str
    task_id: str
    command: ControlTask
    digest: str
    result: JsonMap | None = None


class CreateProject(Command):
    """Create a named product workspace."""

    title: NonBlank


class UpdateProject(Command):
    """Rename or archive a workspace using optimistic concurrency."""

    expected_revision: int = Field(ge=1)
    title: NonBlank
    archived: bool


class SaveProjectSetup(Command, ProjectSetupValues):
    """Save user-authored creative defaults against the observed setup revision."""

    expected_revision: int = Field(ge=0)


class AnnotationReference(Record):
    """Select the exact saved annotation revision included in a message."""

    asset_version_id: Identifier
    revision: int = Field(ge=1)


class SendMessage(Command):
    """Accept text, image-only input, or both into the main conversation."""

    text: str = Field(max_length=20000)
    attachment_version_ids: list[Identifier] = Field(max_length=12)
    target_execution_id: None = None
    referenced_task_ids: list[Identifier] = Field(default_factory=list, max_length=12)
    annotation_references: list[AnnotationReference] = Field(default_factory=list, max_length=12)
    turn_overrides: TurnOverrides | None = None

    @model_validator(mode="after")
    def validate_input(self) -> Self:
        """Require meaningful content and reject duplicate image references."""
        if not self.text.strip() and not self.attachment_version_ids:
            raise ValueError("Text or an attachment is required")
        if len(set(self.attachment_version_ids)) != len(self.attachment_version_ids):
            raise ValueError("Attachment references must be unique")
        if len(set(self.referenced_task_ids)) != len(self.referenced_task_ids):
            raise ValueError("Task references must be unique")
        versions = [ref.asset_version_id for ref in self.annotation_references]
        if len(set(versions)) != len(versions) or not set(versions).issubset(self.attachment_version_ids):
            raise ValueError("Annotation references require unique attached image versions")
        return self


class ReviseProduct(Command):
    """Save sourced user facts without converting model observations to facts."""

    expected_revision: int = Field(ge=1)
    facts: list[Fact] = Field(max_length=100)
    references: list[Identifier] = Field(max_length=12)


class SaveAnnotations(Command):
    """Replace a version's modification draft under optimistic concurrency."""

    expected_revision: int = Field(ge=0)
    notes: list[ImageNote] = Field(max_length=100)

    @model_validator(mode="after")
    def validate_notes(self) -> Self:
        """Reject ambiguous duplicate note identities."""
        if len({note.note_id for note in self.notes}) != len(self.notes):
            raise ValueError("Note identities must be unique")
        return self


class SelectAsset(Command):
    """Adopt a specific version after checking the current selection revision."""

    expected_revision: int = Field(ge=0)
    asset_version_id: Identifier


class CreateExport(Command):
    """Request exact images and completed copy from one conversation turn."""

    asset_version_ids: list[Identifier] = Field(default_factory=list, max_length=100)
    delivery_id: Identifier | None = None
    task_ids: list[Identifier] = Field(default_factory=list, max_length=100)
    execution_id: Identifier | None = None

    @model_validator(mode="after")
    def validate_versions(self) -> Self:
        """Reject duplicate images in an export request."""
        if len(set(self.asset_version_ids)) != len(self.asset_version_ids):
            raise ValueError("Export versions must be unique")
        if len(set(self.task_ids)) != len(self.task_ids):
            raise ValueError("Export tasks must be unique")
        if not self.asset_version_ids and not self.task_ids and self.delivery_id is None:
            raise ValueError("Select an image or completed task to export")
        if self.task_ids and self.execution_id is None:
            raise ValueError("Copy exports require their conversation execution")
        return self


class ResumeExecution(Command):
    """Continue a blocked invocation that has never reached SDK acceptance."""

    expected_revision: int = Field(ge=1)


class SaveDelivery(Command):
    """Save the complete portfolio under optimistic concurrency."""

    expected_revision: int = Field(ge=1)
    title: NonBlank
    publication_format: Literal["plain"] | None = None
    publication_text: str = Field(max_length=20000)
    artworks: list[Artwork] = Field(max_length=24)

    @model_validator(mode="after")
    def validate_artworks(self) -> Self:
        """Reject duplicate artwork identities."""
        if len({artwork.artwork_id for artwork in self.artworks}) != len(self.artworks):
            raise ValueError("Artwork identities must be unique")
        return self


class PreviewArtwork(Record):
    """Render a validated local editing draft without persisting it."""

    artwork: Artwork


class SubmitSurfaceAction(Command):
    """Confirm one revision of an interactive clarification surface."""

    expected_revision: int = Field(ge=1, strict=True)
    action_id: ActionId
    values: JsonMap = Field(default_factory=dict)
    attachment_version_ids: list[Identifier] = Field(default_factory=list, max_length=12)

    @model_validator(mode="after")
    def validate_action(self) -> Self:
        """Discard no user data and reject duplicate attachment identities."""
        if self.action_id != "submit_clarification" and (self.values or self.attachment_version_ids):
            raise ValueError("This action does not accept edited values")
        try:
            json.dumps(self.values, allow_nan=False)
        except ValueError as error:
            raise ValueError("Surface values must be valid JSON") from error
        if len(set(self.attachment_version_ids)) != len(self.attachment_version_ids):
            raise ValueError("Attachment references must be unique")
        return self
