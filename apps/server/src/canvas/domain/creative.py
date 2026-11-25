"""Small, durable creative decisions shared by planning, generation and review."""

from typing import Literal, Self

from pydantic import Field, model_validator

from canvas.domain.common import Identifier, Record

type PersonMode = Literal["none", "hands_only", "body_without_face", "model_with_face"]
type TextOverlayPreference = Literal["auto", "with_text", "clean_no_text"]
type AspectRatio = Literal["1:1", "4:5", "3:4", "2:3", "9:16", "4:3", "3:2", "16:9"]


class UserDecisionSource(Record):
    """Identify the user command and exact revision, surface, or message behind a decision."""

    kind: Literal["project_setup", "turn_override", "a2ui_submission"]
    command_id: Identifier
    setup_id: Identifier | None = None
    setup_revision: int | None = Field(default=None, ge=1)
    message_id: Identifier | None = None
    surface_id: Identifier | None = None


class CreativeBrief(Record):
    """Retain decisions and their sources without requiring a complete marketing form."""

    intent: Literal["create", "edit", "continue"] = "create"
    status: Literal["needs_input", "ready"]
    requirements: str = Field(min_length=1, max_length=4000)
    product_reference_ids: list[Identifier] = Field(default_factory=list, max_length=10)
    preserve_product: bool = True
    person_mode: PersonMode = "none"
    person_evidence: str = Field(default="", max_length=1000)
    person_source_message_id: Identifier | None = None
    person_source: UserDecisionSource | None = None
    source_message_ids: list[Identifier] = Field(min_length=1, max_length=20)
    defaults: list[str] = Field(default_factory=list, max_length=10)
    open_questions: list[str] = Field(default_factory=list, max_length=3)

    @model_validator(mode="after")
    def validate_decisions(self) -> Self:
        """Require explicit unresolved questions and a source for adding people."""
        if (self.status == "needs_input") != bool(self.open_questions):
            raise ValueError("needs_input requires questions; ready must have none")
        if (
            self.person_mode != "none"
            and self.person_source is None
            and (not self.person_evidence.strip() or self.person_source_message_id is None)
        ):
            raise ValueError("A person requires a quoted user request or a confirmed user decision")
        if self.person_source is not None and (
            self.person_source_message_id is not None or self.person_evidence
        ):
            raise ValueError("Use a structured person source or a quoted message for one decision")
        return self


class SavedBrief(Record):
    """Version a project's brief and record the execution that last updated it."""

    brief_id: str
    project_id: str
    execution_id: str
    revision: int = Field(ge=1)
    brief: CreativeBrief


class Region(Record):
    """Describe a normalized composition region."""

    x: float = Field(ge=0, lt=1)
    y: float = Field(ge=0, lt=1)
    width: float = Field(gt=0, le=1)
    height: float = Field(gt=0, le=1)

    @model_validator(mode="after")
    def within_canvas(self) -> Self:
        """Reject regions extending outside the canvas."""
        if self.x + self.width > 1.000001 or self.y + self.height > 1.000001:
            raise ValueError("Region must fit within canvas")
        return self


class LayoutSpec(Record):
    """Connect the reading order to explicit reserved and protected regions."""

    family: Literal["product_only", "left_text", "top_text", "bottom_text", "detail"]
    reading_order: str = Field(min_length=1, max_length=500)
    text_regions: list[Region] = Field(default_factory=list, max_length=6)
    protected_regions: list[Region] = Field(default_factory=list, max_length=12)
    alignment: Literal["left", "center", "right"] = "left"


class ReviewChecks(Record):
    """Require an explicit visual verdict on each independent delivery criterion."""

    person_matches: bool
    product_matches: bool
    layout_matches: bool
    text_legible: bool
    copy_grounded: bool
    overall_quality: bool


class VisualReview(Record):
    """Retain the checked pixels, candidate digest and reviewing Run."""

    review_id: str
    project_id: str
    execution_id: str
    preview_version_id: str
    candidate_digest: str
    session_id: str
    run_id: str
    checks: ReviewChecks
    findings: str
