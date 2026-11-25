from typing import Annotated, Literal, Self, TypedDict
from urllib.parse import urlsplit, urlunsplit

from pleiad.models.images.volcengine import FLASH_MODEL, PRO_MODEL
from pydantic import Field, SecretStr, StringConstraints, model_validator

from canvas.contracts.http.commands import Command
from canvas.domain.common import Identifier, JsonMap, Record
from canvas.domain.model_settings import CheckName, ModelApiTypeName, ModelConfiguration, ModelRole


class CredentialChange(Record):
    """Express an explicit update to a draft's credential reference."""

    operation: Literal["keep", "replace", "clear"]
    api_key: SecretStr | None = None

    @model_validator(mode="after")
    def validate_secret(self) -> Self:
        """Require a nonblank key only for an explicit replacement."""
        if self.operation == "replace":
            if self.api_key is None or not self.api_key.get_secret_value().strip():
                raise ValueError("A replacement API key is required")
        elif self.api_key is not None:
            raise ValueError("Only replace accepts an API key")
        return self


class SaveModel(Command):
    """Save a complete versioned model draft under optimistic concurrency."""

    expected_revision: int = Field(ge=1)
    base_configuration_id: Identifier | None
    api_type: ModelApiTypeName
    base_url: Annotated[str, StringConstraints(min_length=1, max_length=2000)]
    model_name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    timeout_seconds: float = Field(default=120, gt=0, le=600)
    text_options: JsonMap | None = None
    image_options: JsonMap | None = None
    credential_change: CredentialChange

    @model_validator(mode="after")
    def validate_url_and_options(self) -> Self:
        """Validate the protocol boundary and restrict options to implemented fields."""
        parsed = urlsplit(self.base_url)
        if (
            parsed.scheme not in {"http", "https"}
            or not parsed.hostname
            or parsed.username is not None
            or parsed.password is not None
            or parsed.query
            or parsed.fragment
        ):
            raise ValueError("Use an HTTP service root without credentials, query or fragment")
        port = parsed.port
        hostname = parsed.hostname.lower()
        host = f"[{hostname}]" if ":" in hostname else hostname
        if port is not None and (parsed.scheme, port) not in {("http", 80), ("https", 443)}:
            host = f"{host}:{port}"
        normalized = urlunsplit((parsed.scheme.lower(), host, parsed.path.rstrip("/"), "", ""))
        object.__setattr__(self, "base_url", normalized)
        if self.api_type in {"openai_chat_completions", "volcengine_chat"}:
            if self.image_options is not None:
                raise ValueError("Text models cannot have image options")
            if self.text_options is not None:
                if set(self.text_options) != {"max_output_tokens"}:
                    raise ValueError("Only max_output_tokens is supported for text models")
                limit = self.text_options["max_output_tokens"]
                if type(limit) is not int or not 1 <= limit <= 32768:
                    raise ValueError("max_output_tokens must be an integer between 1 and 32768")
        else:
            if self.api_type == "volcengine_images" and self.model_name not in {FLASH_MODEL, PRO_MODEL}:
                raise ValueError("The installed SDK supports Seedream 5.0 Flash and Pro model IDs only")
            if self.text_options is not None:
                raise ValueError("Image models cannot have text options")
            if self.image_options is not None:
                if set(self.image_options) - {"size", "quality", "watermark", "max_images_per_execution"}:
                    raise ValueError("Unsupported image option")
                watermark = self.image_options.get("watermark", False)
                if type(watermark) is not bool:
                    raise ValueError("watermark must be boolean")
                budget = self.image_options.get("max_images_per_execution", 8)
                if type(budget) is not int or not 1 <= budget <= 24:
                    raise ValueError("Image budget must be between 1 and 24")
                size = self.image_options.get("size", "1024x1024")
                quality = self.image_options.get("quality", "auto")
                sizes = {"auto", "1024x1024", "1024x1536", "1536x1024"}
                if self.api_type == "volcengine_images":
                    sizes |= {"1536x1536", "2048x2048"}
                    if quality != "auto":
                        raise ValueError("Seedream does not support quality controls")
                if size not in sizes:
                    raise ValueError("Image size is unsupported")
                if quality not in {"auto", "low", "medium", "high"}:
                    raise ValueError("Image quality is unsupported")
        return self


class TestModel(Command):
    """Authorize one bounded test of an exact immutable draft."""

    configuration_id: Identifier
    checks: list[CheckName] = Field(min_length=1, max_length=3)
    max_provider_calls: int = Field(ge=1, le=3)

    @model_validator(mode="after")
    def validate_checks(self) -> Self:
        """Reject duplicate check identities instead of silently merging them."""
        if len(self.checks) != len(set(self.checks)):
            raise ValueError("Checks must be unique")
        return self


class ActivateRole(Record):
    """Identify one role and the exact tested configuration to activate."""

    role: ModelRole
    expected_revision: int = Field(ge=1)
    configuration_id: Identifier
    test_ids: list[Identifier] = Field(min_length=1, max_length=10)


class ActivateModels(Command):
    """Activate selected tested roles in one transaction."""

    roles: list[ActivateRole] = Field(min_length=1, max_length=3)

    @model_validator(mode="after")
    def validate_roles(self) -> Self:
        """Reject repeated role updates within one atomic command."""
        if len({entry.role for entry in self.roles}) != len(self.roles):
            raise ValueError("Activation roles must be unique")
        return self


class DeactivateModel(Command):
    """Stop admitting new work through a role while retaining existing bindings."""

    expected_revision: int = Field(ge=1)


class ModelReceipt(Record):
    """Acknowledge durable management effects independently of project events."""

    command_id: str
    duplicate: bool = False
    configuration_sequence: int
    result: JsonMap


class TextModelOptions(Record):
    """Implemented text generation options exposed by model settings."""

    max_output_tokens: int = Field(ge=1, le=32768)


class ImageModelOptions(TypedDict, total=False):
    """Implemented image options; omitted options retain provider defaults."""

    size: str
    quality: Literal["auto", "low", "medium", "high"]
    watermark: bool
    max_images_per_execution: Annotated[int, Field(ge=1, le=24)]


class ModelConfigurationView(Record):
    """Expose a saved binding without its credential value or storage reference."""

    configuration_id: str
    role: ModelRole
    configuration_number: int = Field(ge=1)
    api_type: ModelApiTypeName
    base_url: str
    model_name: str
    timeout_seconds: float = Field(gt=0)
    text_options: TextModelOptions | None
    image_options: ImageModelOptions | None
    api_key_set: bool
    binding_fingerprint: str
    created_at: str

    @classmethod
    def from_configuration(cls, configuration: ModelConfiguration) -> Self:
        """Remove the credential storage reference at the public projection boundary."""
        return cls.model_validate(
            {
                **configuration.model_dump(mode="json", exclude={"credential_version_id"}),
                "api_key_set": configuration.credential_version_id is not None,
            }
        )


class ModelCheckResult(Record):
    """Report one explicitly requested capability check."""

    name: CheckName
    state: Literal["not_tested", "passed"]


class ModelTestError(Record):
    """Expose safe diagnostics without credentials or signed image URLs."""

    code: str
    message: str
    provider_request_id: str | None = None


class ModelTestView(Record):
    """Expose durable capability evidence while excluding provider recovery secrets."""

    test_id: str
    role: ModelRole
    configuration_id: str
    binding_fingerprint: str
    adapter_version: int = Field(ge=1)
    state: Literal["queued", "running", "retrying_preview", "passed", "failed", "unknown"]
    checks: list[ModelCheckResult]
    max_provider_calls: int = Field(ge=1, le=3)
    provider_calls: int = Field(ge=0)
    preview_ids: list[str]
    error: ModelTestError | None
    can_retry_preview: bool
    created_at: str
    completed_at: str | None = None
    source_test_id: str | None = None
    source_configuration_id: str | None = None
    migration: Literal["verified_legacy_vision"] | None = None


class ModelTestSnapshot(ModelTestView):
    """Read one test together with the watermark for that exact read snapshot."""

    configuration_sequence: int = Field(ge=0)


class ModelRoleSnapshot(Record):
    """Read one role's draft, active binding, and recent evidence atomically."""

    role: ModelRole
    revision: int = Field(ge=1)
    draft: ModelConfigurationView | None
    active: ModelConfigurationView | None
    tests: list[ModelTestView]


class ModelSettingsSnapshot(Record):
    """Read selected model roles and their shared configuration watermark."""

    configuration_sequence: int = Field(ge=0)
    roles: list[ModelRoleSnapshot] = Field(min_length=1, max_length=3)

    @model_validator(mode="after")
    def unique_roles(self) -> Self:
        """Reject duplicated roles in a configuration snapshot."""
        if len({role.role for role in self.roles}) != len(self.roles):
            raise ValueError("Snapshot roles must be unique")
        return self


class ModelApiType(Record):
    """Describe one supported provider adapter and its implemented operations."""

    api_type: ModelApiTypeName
    label: str
    roles: list[ModelRole]
    parameters: list[str]
    operations: list[str]


class ModelApiTypes(Record):
    """List supported adapters and the fixed capability-test image."""

    items: list[ModelApiType]
    fixture_url: Annotated[str, StringConstraints(pattern=r"^/api/v1/admin/")]
