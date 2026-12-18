from collections.abc import Sequence

from mistune import create_markdown
from pydantic import JsonValue, TypeAdapter

PUBLICATION_MARKDOWN = create_markdown(renderer="ast", plugins=["strikethrough", "table"])
TOKEN_LIST = TypeAdapter(list[dict[str, JsonValue]])
type Token = dict[str, JsonValue]


def token_children(token: Token) -> list[Token]:
    """Read the validated AST's nested token sequence."""
    children = token.get("children", [])
    return [child for child in children if isinstance(child, dict)] if isinstance(children, list) else []


def token_string(token: Token, key: str) -> str:
    """Read a textual AST field without coercing unrelated token metadata."""
    value = token.get(key)
    return value if isinstance(value, str) else ""


def has_markdown(tokens: Sequence[Token]) -> bool:
    """Recognize explicit structure while leaving ordinary stars and hashtags literal."""
    for token in tokens:
        attrs = token.get("attrs")
        if (
            token.get("type")
            in {
                "heading",
                "block_quote",
                "block_code",
                "thematic_break",
                "table",
                "strong",
                "codespan",
                "link",
                "image",
                "strikethrough",
            }
            or (token.get("type") == "list" and isinstance(attrs, dict) and attrs.get("ordered") is False)
            or has_markdown(token_children(token))
        ):
            return True
    return False


def inline_text(tokens: Sequence[Token]) -> str:
    """Flatten inline formatting and preserve usable link destinations and literal arithmetic."""
    parts: list[str] = []
    for index, token in enumerate(tokens):
        kind = token.get("type")
        children = token_children(token)
        text = inline_text(children) if children else token_string(token, "raw")
        if kind in {"softbreak", "linebreak"}:
            text = "\n"
        elif kind in {"link", "image"}:
            attrs = token.get("attrs")
            url = token_string(attrs, "url") if isinstance(attrs, dict) else ""
            text = f"{text}（{url}）" if text and url and text != url else (url or text)
        elif kind == "emphasis" and index > 0 and index + 1 < len(tokens):
            before = token_string(tokens[index - 1], "raw")[-1:]
            after = token_string(tokens[index + 1], "raw")[:1]
            if before.isascii() and before.isalnum() and after.isascii() and after.isalnum():
                text = f"*{text}*"
        parts.append(text)
    return "".join(parts)


def block_text(token: Token) -> str:
    """Render one complete block using plain paragraphs, bullets, numbering, and table rows."""
    kind = token.get("type")
    children = token_children(token)
    if kind in {"blank_line", "thematic_break"}:
        return ""
    if kind == "list":
        attrs = token.get("attrs")
        attrs = attrs if isinstance(attrs, dict) else {}
        start = attrs.get("start", 1)
        start = start if isinstance(start, int) else 1
        delimiter = token_string(token, "bullet")
        lines = []
        for index, item in enumerate(children, start):
            content = blocks_text(token_children(item))
            prefix = f"{index}{delimiter} " if attrs.get("ordered") else "• "
            lines.append(prefix + content.replace("\n", "\n  "))
        return "\n".join(lines)
    if kind in {"block_quote", "list_item"}:
        return blocks_text(children)
    if kind in {"table", "table_body"}:
        return "\n".join(block_text(child) for child in children)
    if kind in {"table_head", "table_row"}:
        return "｜".join(inline_text(token_children(child)) for child in children)
    if children:
        return inline_text(children)
    return token_string(token, "raw").rstrip("\n")


def blocks_text(tokens: Sequence[Token]) -> str:
    """Keep paragraph boundaries while omitting purely decorative Markdown blocks."""
    parts: list[str] = []
    separator = ""
    for token in tokens:
        if token.get("type") in {"blank_line", "thematic_break"}:
            separator = "\n\n" if parts else ""
            continue
        text = block_text(token)
        if text:
            parts.append(separator + text)
            separator = "\n\n" if token.get("type") == "list" else "\n"
    return "".join(parts)


def plain_publication(text: str) -> str:
    """Convert unmarked legacy or model Markdown while preserving already ordinary text verbatim."""
    tokens = TOKEN_LIST.validate_python(PUBLICATION_MARKDOWN(text))
    if not has_markdown(tokens):
        return text
    return blocks_text(tokens)


def publication_projection(value: dict[str, JsonValue]) -> dict[str, JsonValue]:
    """Normalize a delivery-shaped response without rewriting retained records or command evidence."""
    text = value.get("publication_text")
    if not isinstance(value.get("delivery_id"), str) or not isinstance(text, str):
        return value
    return {
        **value,
        "publication_text": text if value.get("publication_format") == "plain" else plain_publication(text),
        "publication_format": "plain",
    }
