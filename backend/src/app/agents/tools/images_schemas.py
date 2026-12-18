from pleiad.contracts import ContractModel
from pydantic import Field


class CreateImages(ContractModel):
    """Request a bounded image operation using exact project reference identities."""

    prompt: str = Field(min_length=1, max_length=12000)
    reference_version_ids: list[str] = Field(default_factory=list, max_length=12)
    count: int = Field(default=1, ge=1, le=3)
    revises_version_id: str | None = Field(
        default=None,
        description="Exact generated version to revise. Leave empty for a distinct composition.",
    )
    purpose: str = Field(default="", max_length=200)
