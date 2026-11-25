from typing import Annotated, Literal, Self

from pydantic import (
    Field,
    StringConstraints,
    model_validator,
)

from canvas.domain.common import Identifier, ImageMime, JsonMap, Record, now

type ReferenceSlot = Literal["product", "person", "style"]
type ReferenceKind = Literal["product", "person", "style", "general"]


class AssetVersion(Record):
    """Identify immutable original or orientation-normalized image content."""

    asset_version_id: str
    asset_id: str
    project_id: str
    parent_version_id: str | None
    content_hash: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
    mime: ImageMime
    width: int = Field(ge=1)
    height: int = Field(ge=1)
    role: Literal["reference", "normalized_reference", "generated", "preview"]
    reference_kind: ReferenceKind | None = None
    availability: Literal["ready", "unavailable"] = "ready"
    provenance: JsonMap
    created_at: str = Field(default_factory=now)


class ImageNote(Record):
    """Bind a modification request to normalized image coordinates."""

    note_id: Identifier
    kind: Literal["point", "rectangle"]
    x: float = Field(ge=0, le=1)
    y: float = Field(ge=0, le=1)
    width: float | None = Field(default=None, gt=0, le=1)
    height: float | None = Field(default=None, gt=0, le=1)
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]

    @model_validator(mode="after")
    def validate_region(self) -> Self:
        """Require a complete rectangle within the image or a dimensionless point."""
        if self.kind == "point":
            if self.width is not None or self.height is not None:
                raise ValueError("Point notes cannot have width or height")
        elif self.width is None or self.height is None:
            raise ValueError("Rectangle notes require width and height")
        elif self.x + self.width > 1 or self.y + self.height > 1:
            raise ValueError("Rectangle notes must fit within the image")
        return self


class AnnotationSet(Record):
    """Persist the current modification draft for one exact image version."""

    annotation_set_id: str
    project_id: str
    asset_version_id: str
    revision: int = Field(ge=1)
    notes: list[ImageNote]


class AssetSelection(Record):
    """Identify the exact adopted version of a project image."""

    selection_id: str
    project_id: str
    asset_id: str
    asset_version_id: str
    revision: int = Field(ge=1)


class ExportArchive(Record):
    """Freeze a downloadable archive and its exact source version manifest."""

    export_id: str
    project_id: str
    asset_version_ids: list[str]
    task_ids: list[str] = Field(default_factory=list)
    execution_id: str | None = None
    content_hash: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
    created_at: str = Field(default_factory=now)
