from pleiad.context.rendering import ContextRenderer
from pleiad.context.selection.models import ContextView
from pleiad.messages.images import ImageBlock, ImageReference
from pleiad.messages.message import Message, TextBlock, UserMessage

from app.domains.conversations.execution_models import Execution


def input_blocks(text: str, execution: Execution) -> str | tuple[TextBlock | ImageBlock, ...]:
    """Project frozen image identities into real SDK multimodal message blocks."""
    images = execution.input_snapshot.get("images", [])
    if not isinstance(images, list) or not images:
        return text
    return (
        TextBlock(text=text),
        *(ImageBlock(image=ImageReference.model_validate(image)) for image in images),
    )


class TextContextRenderer(ContextRenderer):
    """Project retained image history as traceable references for text-only agents."""

    def render_messages(
        self,
        messages: tuple[Message, ...],
        *,
        input_messages: tuple[UserMessage, ...],
        context_view: ContextView,
    ) -> tuple[Message, ...]:
        """Keep the journal intact while excluding pixels from every text request."""
        rendered = super().render_messages(messages, input_messages=input_messages, context_view=context_view)
        result: list[Message] = []
        for message in rendered:
            if isinstance(message, UserMessage) and isinstance(message.content, tuple):
                blocks = tuple(
                    TextBlock(text=f"[附件引用 {block.image.reference}]")
                    if isinstance(block, ImageBlock)
                    else block
                    for block in message.content
                )
                message = message.model_copy(update={"content": blocks})
            result.append(message)
        return tuple(result)
