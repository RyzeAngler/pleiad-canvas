"""Request options for chat providers that need model-specific settings."""

from app.domains.model_settings.models import ModelConfiguration


def openai_chat_options(configuration: ModelConfiguration) -> dict[str, str]:
    """Enable function tools for GPT-5.6 Sol on the canonical OpenAI API root."""
    if (
        configuration.api_type == "openai_chat_completions"
        and configuration.base_url == "https://api.openai.com/v1"
        and configuration.model_name == "gpt-5.6-sol"
    ):
        return {"reasoning_effort": "none"}
    return {}
