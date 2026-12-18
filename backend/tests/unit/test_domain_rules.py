"""Unit tests for pure domain algorithms, cursor codecs, URL masking, and Pillow layout."""

import io
from urllib.parse import unquote

import allure
import pytest
from PIL import Image

from app.agents.runtime.tool_arguments import ToolArgumentNormalizer, format_schema_validation_error
from app.core.exceptions import CanvasError
from app.domains.deliveries.publication import plain_publication
from app.domains.deliveries.router import artwork_content_disposition
from app.domains.events.cursor import InvalidCursor, ProjectCursor
from app.domains.system.auth import mask_base_url
from app.integrations.imaging import fit_layer, render_artwork
from tests.factories import ArtworkFactory, TextLayerFactory
from tests.fixtures import png_bytes


@allure.feature("Unit Rules")
@allure.story("URL Masking & RFC 5987 Content-Disposition")
def test_mask_base_url_and_content_disposition():
    assert mask_base_url("https://ark.cn-beijing.volces.com/api/v3") == "https://a***k.c***g.v***s.com/•••"
    assert mask_base_url("http://192.168.1.50:8080/v1") == "http://•••.•••.•••.•••/•••"
    assert mask_base_url("http://[::1]:8000/v1") == "http://•••/•••"
    assert mask_base_url("not-a-url") == "•••"

    header = artwork_content_disposition("art_1", '新品: "主图/1"*?')
    assert header.startswith('inline; filename="art_1.png"; filename*=UTF-8\'\'')
    decoded = unquote(header.split("UTF-8''", 1)[1])
    assert decoded == "新品 主图 1.png"

    fallback = artwork_content_disposition("art_2", "///")
    assert fallback == "inline; filename=\"art_2.png\"; filename*=UTF-8''art_2.png"


@allure.feature("Unit Rules")
@allure.story("SSE Cursor Encoding & Tamper Rejection")
def test_project_cursor_roundtrip_and_rejection():
    cursor = ProjectCursor("project_123", product=42, sessions={"sess_1": ("run_9", 7)})
    encoded = cursor.encode()
    decoded = ProjectCursor.decode(encoded, "project_123")
    assert decoded == cursor

    with pytest.raises(InvalidCursor):
        ProjectCursor.decode(encoded, "project_other")
    with pytest.raises(InvalidCursor):
        ProjectCursor.decode("invalid-prefix", "project_123")
    with pytest.raises(InvalidCursor):
        ProjectCursor.decode("v1." + ("A" * 16001), "project_123")


@allure.feature("Unit Rules")
@allure.story("Publication Normalization & Pillow Text Composition")
def test_plain_publication_and_pillow_render():
    assert plain_publication("# 标题\n- **核心卖点**：磨砂质感") == "标题\n• 核心卖点：磨砂质感"
    assert plain_publication("5 * 3 #新品") == "5 * 3 #新品"

    layer = TextLayerFactory.build(text="极简质感", x=0.06, y=0.08, width=0.7, height=0.25, font_size=36)
    font, lines, line_height = fit_layer(layer, 512, 512)
    assert len(lines) >= 1
    assert line_height > 0
    assert font is not None

    overflow_layer = TextLayerFactory.build(
        text="超长文本" * 80, x=0.05, y=0.05, width=0.1, height=0.03, font_size=24
    )
    with pytest.raises(CanvasError) as exc:
        fit_layer(overflow_layer, 128, 128)
    assert exc.value.code == "text_overflow"

    rendered = render_artwork(
        png_bytes(512, 512), ArtworkFactory.build(layers=[layer])
    )
    with Image.open(io.BytesIO(rendered)) as img:
        assert img.size == (512, 512)


@allure.feature("Unit Rules")
@allure.story("Tool Argument Normalizer & Safe Error Formatting")
def test_tool_argument_normalizer_and_safe_error_formatter():
    schema = {
        "type": "object",
        "properties": {
            "brief": {
                "type": "object",
                "properties": {"title": {"type": "string"}},
                "required": ["title"],
            }
        },
        "required": ["brief"],
    }
    normalized = ToolArgumentNormalizer(schema).normalize({"brief": '{"title": "Cup"}'})
    assert normalized == {"brief": {"title": "Cup"}}

    from jsonschema import Draft202012Validator

    errors = list(Draft202012Validator(schema).iter_errors({"brief": {"secret_field": "secret_val"}}))
    formatted = format_schema_validation_error(errors[0])
    assert "brief.title" in formatted
    assert "secret_val" not in formatted
