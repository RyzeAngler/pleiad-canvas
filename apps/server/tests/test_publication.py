import pytest
from canvas.domain.publication import plain_publication


@pytest.mark.parametrize(
    "text",
    [
        "浅绿色随行杯\n\n放在窗边的木桌上。\n#随行杯 #日常好物 ✨",
        "90*60*10，a*b*c，2 ** 3，¥39 * 2，A_B_C\n1. 普通编号\n2. 第二项",
        "https://example.com/a_b?price=39&size=2*3\n#新品 #小红书",
        "标注 * 仅代表选填\n未配对的**保持原样\n尾部空格  \n",
        "3) 选颜色\n4) 看尺寸\n",
    ],
)
def test_ordinary_publication_text_is_preserved_verbatim(text):
    assert plain_publication(text) == text
    assert plain_publication(plain_publication(text)) == text


def test_markdown_publication_keeps_content_paragraphs_hashtags_and_usable_links():
    text = (
        "### 上新文案\n\n**把清新放在手边**\n\n---\n\n"
        "- 浅绿色杯身\n- 黑色杯盖\n\n3) 窗边办公\n4) 日常相伴\n\n"
        "> 保留外观描述\n\n[查看详情](https://example.com/cup)\n\n"
        "#随行杯 #日常好物 ✨"
    )
    expected = (
        "上新文案\n\n把清新放在手边\n\n• 浅绿色杯身\n• 黑色杯盖\n\n"
        "3) 窗边办公\n4) 日常相伴\n\n保留外观描述\n\n"
        "查看详情（https://example.com/cup）\n\n#随行杯 #日常好物 ✨"
    )
    assert plain_publication(text) == expected
    assert plain_publication(expected) == expected


def test_markdown_tables_preserve_every_cell_and_mixed_arithmetic_stays_literal():
    text = (
        "### 尺寸与价格\n\n90*60*10，a*b*c，¥39 * 2\n\n"
        "| 项目 | 内容 |\n| --- | --- |\n| 款式 | 浅绿色 |\n| 价格 | ¥39 |"
    )
    assert (
        plain_publication(text)
        == "尺寸与价格\n\n90*60*10，a*b*c，¥39 * 2\n\n项目｜内容\n款式｜浅绿色\n价格｜¥39"
    )


def test_nested_lists_inline_code_and_strikethrough_preserve_underlying_content():
    text = "- **标题**\n  - 子项\n\n`#话题` 与 ~~旧款~~\n\n```text\n按字面保留 **符号**\n```"
    assert plain_publication(text) == "• 标题\n  • 子项\n\n#话题 与 旧款\n\n按字面保留 **符号**"
