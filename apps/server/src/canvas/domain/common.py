from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import (
    BaseModel,
    ConfigDict,
    JsonValue,
    StringConstraints,
)

type Identifier = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{1,128}$")]


type NonBlank = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]


type JsonMap = dict[str, JsonValue]


type ImageMime = Literal["image/png", "image/jpeg", "image/webp"]


def identity(prefix: str) -> str:
    """Create an opaque host-owned identifier."""
    return f"{prefix}_{uuid4().hex}"


def now() -> str:
    """Return an ISO 8601 UTC timestamp."""
    return datetime.now(UTC).isoformat()


class Record(BaseModel):
    """Validate immutable persisted product facts and reject unknown fields."""

    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)
