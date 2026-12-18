from pleiad.contracts import ContractModel
from pydantic import Field

from app.domains.deliveries.models import Artwork


class SubmitDelivery(ContractModel):
    """Consolidate finished copy and independently editable image compositions."""

    title: str = Field(min_length=1, max_length=200)
    publication_text: str = Field(
        default="",
        max_length=20000,
        description="Ready-to-publish plain text. Keep paragraphs, ordinary numbering, emoji and hashtags. "
        "Do not use Markdown headings, emphasis markers, decorative rules, tables or code fences.",
    )
    artworks: list[Artwork] = Field(default_factory=list, max_length=24)
    reviewed_preview_ids: list[str] = Field(
        default_factory=list,
        max_length=24,
        description="Preferred for images: exact approved preview IDs returned by preview_artwork. "
        "The host restores their original background and editable layers. Leave artworks empty.",
    )
