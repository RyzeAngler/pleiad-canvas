import { expect, it } from "vitest";
import { publicationPlainText } from "@/lib/domain/publication-text";
import { deliverySchema } from "@/lib/domain/delivery";

it.each([
  ["~~旧款~~", "旧款"],
  ["`#话题`", "#话题"],
  ["---", ""],
  ["[https://example.com](https://example.com)", "https://example.com"],
  ["*斜体正文*", "*斜体正文*"],
  ["**标题**", "标题"],
  [
    "![商品图](https://example.com/p.png)",
    "商品图（https://example.com/p.png）",
  ],
  ["[详情][p]\n\n[p]: https://example.com", "详情（https://example.com）"],
  ["# 标题\n正文", "标题\n正文"],
  ["# 标题\n\n正文", "标题\n\n正文"],
  ["# 参数\n90*60*10\na*b*c", "参数\n90*60*10\na*b*c"],
])(
  "normalizes legacy copy %s using the API conversion boundaries",
  (source, expected) => {
    expect(publicationPlainText(source)).toBe(expected);
  },
);
it.each([
  "~~旧款~~",
  "`#话题`",
  "---",
  "[详情](https://example.com)",
  "**标题**",
])("keeps explicitly plain human text literal for %s", (source) => {
  expect(
    deliverySchema.parse({
      delivery_id: "one",
      execution_id: "one",
      title: "文案",
      revision: 1,
      publication_text: source,
      publication_format: "plain",
      artworks: [],
    }).publication_text,
  ).toBe(source);
});
