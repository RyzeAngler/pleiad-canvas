from pleiad.contracts import ContractModel
from pydantic import Field

from app.domains.conversations.a2ui_models import SurfaceDefinition
from app.domains.deliveries.models import Artwork
from app.domains.projects.creative_models import CreativeBrief, LayoutSpec, ReviewChecks


class SaveBrief(ContractModel):
    """Replace decisions with optimistic revision control."""

    expected_revision: int = Field(default=0, ge=0)
    brief: CreativeBrief


class PresentClarificationUI(ContractModel):
    """Publish a structured card for the current saved needs-input brief."""

    surface: SurfaceDefinition


class PreviewComposition(ContractModel):
    """Render an exact candidate for visual review before publishing."""

    artwork: Artwork
    layout: LayoutSpec


class RecordReview(ContractModel):
    """Let a visual reviewer attest only to an image supplied in its input."""

    preview_version_id: str
    checks: ReviewChecks
    findings: str = Field(min_length=1, max_length=3000)
