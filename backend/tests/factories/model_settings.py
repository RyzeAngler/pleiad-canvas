"""Polyfactory factories for model-management commands."""

from polyfactory import Use
from pydantic import SecretStr

from app.domains.model_settings.schemas import (
    ActivateModels,
    ActivateRole,
    CredentialChange,
    DeactivateModel,
    SaveModel,
    TestModel,
)
from tests.factories.base import CanvasModelFactory, next_id


class ReplaceCredentialFactory(CanvasModelFactory[CredentialChange]):
    """Generate valid CredentialChange payloads with replacement API keys."""

    __model__ = CredentialChange

    operation = "replace"
    api_key = Use(lambda: SecretStr("sk-test-polyfactory-key-1234"))


class SaveTextModelFactory(CanvasModelFactory[SaveModel]):
    """Generate valid SaveModel payloads for OpenAI-compatible text/vision roles."""

    __model__ = SaveModel

    command_id = Use(next_id, "cmd_model")
    expected_revision = 1
    base_configuration_id = None
    api_type = "openai_chat_completions"
    base_url = "https://api.example-provider.test/v1"
    model_name = "gpt-4o-mini"
    timeout_seconds = 30.0
    text_options = Use(lambda: {"max_output_tokens": 2048})
    image_options = None
    credential_change = Use(ReplaceCredentialFactory.build)


class SaveImageModelFactory(CanvasModelFactory[SaveModel]):
    """Generate valid SaveModel payloads for OpenAI-compatible image roles."""

    __model__ = SaveModel

    command_id = Use(next_id, "cmd_img_model")
    expected_revision = 1
    base_configuration_id = None
    api_type = "openai_images"
    base_url = "https://api.example-provider.test/v1"
    model_name = "gpt-image-1"
    timeout_seconds = 30.0
    text_options = None
    image_options = Use(
        lambda: {"size": "1024x1024", "quality": "auto", "max_images_per_execution": 4}
    )
    credential_change = Use(ReplaceCredentialFactory.build)


class TestModelFactory(CanvasModelFactory[TestModel]):
    """Generate valid TestModel payloads."""

    __model__ = TestModel

    command_id = Use(next_id, "cmd_test_model")
    configuration_id = Use(next_id, "cfg")
    checks = Use(lambda: ["conversation", "tool_calling"])
    max_provider_calls = 3


class ActivateRoleFactory(CanvasModelFactory[ActivateRole]):
    """Generate valid ActivateRole entries."""

    __model__ = ActivateRole

    role = "text"
    expected_revision = 2
    configuration_id = Use(next_id, "cfg")
    test_ids = Use(lambda: [next_id("mtest")])


class ActivateModelsFactory(CanvasModelFactory[ActivateModels]):
    """Generate valid ActivateModels commands."""

    __model__ = ActivateModels

    command_id = Use(next_id, "cmd_act_models")
    roles = Use(lambda: [ActivateRoleFactory.build()])


class DeactivateModelFactory(CanvasModelFactory[DeactivateModel]):
    """Generate valid DeactivateModel commands."""

    __model__ = DeactivateModel

    command_id = Use(next_id, "cmd_deact")
    expected_revision = 3
