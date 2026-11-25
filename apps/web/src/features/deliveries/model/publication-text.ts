import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { Definition, RootContent } from "mdast";

const parser = unified().use(remarkParse).use(remarkGfm);
const explicitFormatting = new Set([
  "heading",
  "blockquote",
  "code",
  "thematicBreak",
  "table",
  "strong",
  "inlineCode",
  "link",
  "image",
  "linkReference",
  "imageReference",
  "delete",
]);

function hasMarkdown(node: RootContent): boolean {
  return (
    explicitFormatting.has(node.type) ||
    (node.type === "list" && !node.ordered) ||
    ("children" in node &&
      node.children.some((child) => hasMarkdown(child as RootContent)))
  );
}

/** Convert unmarked historical copy using the same structural boundaries as the API. */
export function publicationPlainText(value: string): string {
  const root = parser.parse(value);
  if (!root.children.some(hasMarkdown)) return value;
  const definitions = new Map(
    root.children
      .filter((node): node is Definition => node.type === "definition")
      .map((node) => [node.identifier.toLowerCase(), node.url]),
  );
  function link(label: string, url: string): string {
    return label && url && label !== url ? `${label}（${url}）` : url || label;
  }
  function inline(node: RootContent): string {
    if ("value" in node) return node.value;
    if (node.type === "break") return "\n";
    if (node.type === "image") return link(node.alt ?? "", node.url);
    if (node.type === "imageReference")
      return link(
        node.alt ?? "",
        definitions.get(node.identifier.toLowerCase()) ?? "",
      );
    if (!("children" in node)) return "";
    if (node.type === "emphasis" && node.position) {
      const start = node.position.start.offset ?? 0;
      const end = node.position.end.offset ?? 0;
      if (
        /[A-Za-z0-9]/.test(value[start - 1] ?? "") &&
        /[A-Za-z0-9]/.test(value[end] ?? "")
      )
        return value.slice(start, end);
    }
    const label = node.children
      .map((child) => inline(child as RootContent))
      .join("");
    if (node.type === "link") return link(label, node.url);
    if (node.type === "linkReference")
      return link(label, definitions.get(node.identifier.toLowerCase()) ?? "");
    return label;
  }
  function block(node: RootContent): string {
    if (node.type === "list")
      return node.children
        .map((item, index) => {
          const offset = item.position?.start.offset ?? 0;
          const marker = value.slice(offset).match(/^\s*(\d+[.)])\s/)?.[1];
          const prefix = node.ordered
            ? (marker ?? `${(node.start ?? 1) + index}.`)
            : "•";
          return `${prefix} ${blocks(item.children).replace(/\n/g, "\n  ")}`;
        })
        .join("\n");
    if (node.type === "blockquote" || node.type === "listItem")
      return blocks(node.children);
    if (node.type === "table")
      return node.children
        .map((row) => row.children.map((cell) => inline(cell)).join("｜"))
        .join("\n");
    if (node.type === "code") return node.value.replace(/\n+$/, "");
    return inline(node);
  }
  function blocks(nodes: RootContent[]): string {
    const parts: string[] = [];
    let previous: RootContent | undefined;
    let decorativeBreak = false;
    for (const node of nodes) {
      if (node.type === "definition") continue;
      if (node.type === "thematicBreak") {
        decorativeBreak = true;
        continue;
      }
      const text = block(node);
      if (!text) continue;
      const gap = value.slice(
        previous?.position?.end.offset ?? 0,
        node.position?.start.offset ?? 0,
      );
      const separator =
        decorativeBreak || previous?.type === "list" || /\n[ \t]*\n/.test(gap)
          ? "\n\n"
          : "\n";
      parts.push((parts.length ? separator : "") + text);
      previous = node;
      decorativeBreak = false;
    }
    return parts.join("");
  }
  return blocks(root.children);
}
