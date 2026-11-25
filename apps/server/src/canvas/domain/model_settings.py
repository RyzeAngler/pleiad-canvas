from typing import Literal

from pydantic import Field

from canvas.domain.common import JsonMap, Record, now

type ModelRole = Literal["text", "vision", "image"]


type ModelApiTypeName = Literal[
    "openai_chat_completions", "openai_images", "volcengine_chat", "volcengine_images"
]


type CheckName = Literal["conversation", "tool_calling", "image_input", "image_generate", "reference_edit"]


REQUIRED_CHECKS: dict[ModelRole, set[str]] = {
    "text": {"conversation", "tool_calling"},
    "vision": {"image_input"},
    "image": {"image_generate", "reference_edit"},
}


class ModelConfiguration(Record):
    """Persist an immutable nonsecret model binding and opaque credential identity."""

    configuration_id: str
    role: ModelRole
    configuration_number: int
    api_type: ModelApiTypeName
    base_url: str
    model_name: str
    timeout_seconds: float
    text_options: JsonMap | None
    image_options: JsonMap | None
    credential_version_id: str | None
    binding_fingerprint: str
    created_at: str = Field(default_factory=now)
