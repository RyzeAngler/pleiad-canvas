import io
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from app.core.exceptions import CanvasError
from app.domains.deliveries.models import Artwork, TextLayer


def font_path(family: str) -> str:
    """Find an installed CJK font shared by preview and downloadable renders."""
    candidates = (
        ["/System/Library/Fonts/Supplemental/Songti.ttc"]
        if family == "serif"
        else ["/System/Library/Fonts/PingFang.ttc", "/System/Library/Fonts/STHeiti Light.ttc"]
    ) + [
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
        "/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc",
        "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
    ]
    for candidate in candidates:
        if Path(candidate).is_file():
            return candidate
    raise CanvasError(409, "font_unavailable", "请安装 Noto CJK 中文字体后预览或下载作品。")


def wrap_text(text: str, font: ImageFont.FreeTypeFont, width: float) -> list[str]:
    """Wrap explicit paragraphs and CJK text using the renderer's measured glyph widths."""
    lines: list[str] = []
    for paragraph in text.split("\n"):
        line = ""
        for character in paragraph:
            candidate = line + character
            if line and font.getlength(candidate) > width:
                lines.append(line)
                line = character
            else:
                line = candidate
        lines.append(line)
    return lines


def fit_layer(layer: TextLayer, width: int, height: int) -> tuple[ImageFont.FreeTypeFont, list[str], int]:
    """Shrink overflowing copy to a readable minimum or return a concrete layout error."""
    available_width, available_height = layer.width * width, layer.height * height
    minimum = min(layer.font_size, max(8, round(width * 0.012)))
    path = font_path(layer.font_family)
    for size in range(layer.font_size, minimum - 1, -1):
        font = ImageFont.truetype(path, size)
        lines = wrap_text(layer.text, font, available_width)
        line_height = max(1, round(size * layer.line_height))
        if len(lines) * line_height <= available_height and all(
            font.getlength(line) <= available_width for line in lines
        ):
            return font, lines, line_height
    raise CanvasError(422, "text_overflow", "文字超出排版区域，请缩短内容、减小字号或扩大文字区域。")


def render_artwork(background: bytes, artwork: Artwork) -> bytes:
    """Render editable layers once for both previews and PNG/ZIP downloads."""
    with Image.open(io.BytesIO(background)) as source:
        image = source.convert("RGB")
    draw = ImageDraw.Draw(image)
    for layer in artwork.layers:
        if not layer.text:
            continue
        font, lines, line_height = fit_layer(layer, image.width, image.height)
        x, y = layer.x * image.width, layer.y * image.height
        region_width = layer.width * image.width
        for line in lines:
            offset = {"left": 0, "center": 0.5, "right": 1}[layer.align]
            draw.text(
                (x + (region_width - font.getlength(line)) * offset, y),
                line,
                font=font,
                fill=layer.color,
                anchor="lt",
            )
            y += line_height
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return buffer.getvalue()
