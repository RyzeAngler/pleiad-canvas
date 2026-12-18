from typing import Annotated, Literal, Self

from pydantic import (
    Field,
    StringConstraints,
    model_validator,
)

from app.core.types import Identifier, NonBlank, Record, now
from app.domains.deliveries.publication import plain_publication


class TextLayer(Record):
    """Place editable copy within a normalized region of its background image."""

    layer_id: Identifier
    kind: Literal["title", "subtitle", "selling_point"] = "title"
    text: str = Field(max_length=2000)
    x: float = Field(default=0.06, ge=0, lt=1)
    y: float = Field(default=0.06, ge=0, lt=1)
    width: float = Field(default=0.7, gt=0, le=1)
    height: float = Field(default=0.3, gt=0, le=1)
    font_size: int = Field(default=64, ge=8, le=512)
    line_height: float = Field(default=1.35, ge=1, le=2)
    font_family: Literal["sans", "serif"] = "sans"
    color: Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")] = "#183c2b"
    align: Literal["left", "center", "right"] = "left"

    @model_validator(mode="after")
    def validate_region(self) -> Self:
        """Keep the complete text region inside its image."""
        if self.x + self.width > 1.000001 or self.y + self.height > 1.000001:
            raise ValueError("Text region must fit within the image")
        return self


class Artwork(Record):
    """Bind one deliverable purpose to an exact background and editable copy."""

    artwork_id: Identifier
    title: NonBlank
    asset_version_id: Identifier
    layers: list[TextLayer] = Field(default_factory=list, max_length=20)

    @model_validator(mode="after")
    def validate_layers(self) -> Self:
        """Reject ambiguous editable layer identities."""
        if len({layer.layer_id for layer in self.layers}) != len(self.layers):
            raise ValueError("Layer identities must be unique")
        return self


class Delivery(Record):
    """Persist the coordinator's consolidated editable portfolio for one turn."""

    delivery_id: Identifier
    project_id: str
    execution_id: Identifier
    title: NonBlank
    revision: int = Field(default=1, ge=1)
    publication_format: Literal["plain"] | None = None
    publication_text: str = Field(default="", max_length=20000)
    artworks: list[Artwork] = Field(default_factory=list, max_length=24)
    edited_by_user: bool = False
    created_at: str = Field(default_factory=now)

    @model_validator(mode="after")
    def normalize_publication(self) -> Self:
        """Project legacy copy as plain text while retaining explicitly plain content literally."""
        if self.publication_format is None:
            object.__setattr__(self, "publication_text", plain_publication(self.publication_text))
        object.__setattr__(self, "publication_format", "plain")
        return self
