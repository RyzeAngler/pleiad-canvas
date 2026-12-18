from typing import Literal

from pleiad.contracts import ContractModel
from pydantic import Field

from app.core.types import JsonMap, Record
from app.domains.projects.creative_models import LayoutSpec, PersonMode


class ImageOperation(Record):
    """Retain one durable no-resubmit boundary and its actual installed outputs."""

    operation_id: str
    project_id: str
    execution_id: str
    configuration_id: str
    digest: str
    state: Literal["submitted", "succeeded", "failed", "unknown"]
    requested_count: int = Field(default=1, ge=1, le=3)
    purpose: str = ""
    asset_version_ids: list[str] = Field(default_factory=list)
    reason: str | None = None
    provider_request_id: str | None = None
    recovery_hash: str | None = None
    usage: JsonMap | None = None


class PlannedImage(Record):
    """Name a requested image and its business purpose before spending budget."""

    purpose: str = Field(min_length=1, max_length=200)
    reason: str = Field(min_length=1, max_length=1000)
    count: int = Field(default=1, ge=1, le=24)
    width: int = Field(ge=1, le=8192)
    height: int = Field(ge=1, le=8192)
    channel: str = Field(min_length=1, max_length=100)
    placement: str = Field(min_length=1, max_length=100)
    layout: LayoutSpec
    person_mode: PersonMode = "none"
    max_revisions: int = Field(default=1, ge=0, le=2)


class ImagePlan(ContractModel):
    """Authorize a bounded set of image purposes for one conversation turn."""

    images: list[PlannedImage] = Field(min_length=1, max_length=24)
    brief_revision: int = Field(default=0, ge=0)
