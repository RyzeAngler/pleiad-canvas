from typing import Annotated, Final, Literal, Self

from pydantic import (
    Field,
    StringConstraints,
    model_validator,
)

from app.core.types import Identifier, NonBlank, Record, now
from app.domains.assets.models import ReferenceSlot
from app.domains.projects.creative_models import (
    AspectRatio,
    PersonMode,
    TextOverlayPreference,
    UserDecisionSource,
)

REFERENCE_FIELDS: Final[dict[ReferenceSlot, str]] = {
    "product": "product_reference_ids",
    "person": "person_reference_ids",
    "style": "style_reference_ids",
}
REFERENCE_LIMITS: Final[dict[ReferenceSlot, int]] = {
    "product": 6,
    "person": 4,
    "style": 4,
}


class ProjectSetupValues(Record):
    """Hold shared input fields for user-authored project defaults."""

    product_reference_ids: list[Identifier] = Field(
        default_factory=list, max_length=REFERENCE_LIMITS["product"]
    )
    person_reference_ids: list[Identifier] = Field(
        default_factory=list, max_length=REFERENCE_LIMITS["person"]
    )
    style_reference_ids: list[Identifier] = Field(default_factory=list, max_length=REFERENCE_LIMITS["style"])
    default_person_mode: PersonMode = "none"
    default_channels: list[NonBlank] = Field(default_factory=list, max_length=6)
    text_overlay_preference: TextOverlayPreference = "auto"
    default_prompt: str = Field(default="", max_length=4000)
    brand_constraints: str = Field(default="", max_length=2000)
    product_notes: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def validate_unique_references(self) -> Self:
        """Give each exact image version one role across the setup slots."""
        versions = self.product_reference_ids + self.person_reference_ids + self.style_reference_ids
        if len(set(versions)) != len(versions):
            raise ValueError("Setup image versions must be unique across roles")
        if len(set(self.default_channels)) != len(self.default_channels):
            raise ValueError("Setup channels must be unique")
        return self


class ProjectSetup(ProjectSetupValues):
    """Version the project's durable user-confirmed creative defaults."""

    setup_id: Identifier
    project_id: Identifier
    revision: int = Field(default=1, ge=1)
    sources: dict[str, UserDecisionSource] = Field(default_factory=dict)
    updated_at: str = Field(default_factory=now)


class TurnOverrides(Record):
    """Carry explicit intent selections for one conversation turn."""

    person_mode: PersonMode | None = None
    channels: list[NonBlank] | None = Field(default=None, max_length=6)
    text_overlay_preference: TextOverlayPreference | None = None
    aspect_ratio: AspectRatio | None = None

    @model_validator(mode="after")
    def validate_unique_channels(self) -> Self:
        """Avoid repeating a target channel in one decision."""
        if self.channels is not None and len(set(self.channels)) != len(self.channels):
            raise ValueError("Turn channels must be unique")
        return self


class Project(Record):
    """Own a single product context and permanent main Session."""

    project_id: str
    title: str
    revision: int = Field(default=1, ge=1)
    main_session_id: str
    chat_sequence: int = Field(default=0, ge=0)
    archived_at: str | None = None
    created_at: str = Field(default_factory=now)


class Fact(Record):
    """Keep a user-confirmed product claim together with its source."""

    name: NonBlank
    value: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    source: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]


class ProductRevision(Record):
    """Freeze explicitly supplied facts and exact reference versions."""

    product_revision_id: str
    project_id: str
    revision_number: int = Field(ge=1)
    facts: list[Fact]
    references: list[str]
    created_by: Literal["user"] = "user"
    created_at: str = Field(default_factory=now)
