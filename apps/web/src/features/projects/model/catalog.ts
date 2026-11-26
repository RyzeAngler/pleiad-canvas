import type { Project } from "../../../shared/api/index";

export function sortProjects(projects: readonly Project[]): Project[] {
  return projects.map((project, index) => ({ project, index })).sort((left, right) => {
    const archived = Number(Boolean(left.project.archived_at)) - Number(Boolean(right.project.archived_at));
    if (archived) return archived;
    const leftParsed = Date.parse(left.project.created_at ?? "");
    const rightParsed = Date.parse(right.project.created_at ?? "");
    const leftTime = Number.isFinite(leftParsed) ? leftParsed : -Infinity;
    const rightTime = Number.isFinite(rightParsed) ? rightParsed : -Infinity;
    if (leftTime !== rightTime) return rightTime - leftTime;
    return right.index - left.index;
  }).map(({ project }) => project);
}

const TITLE_PREFIX =
  /^(?:(?:请帮我|帮我|请|这是我们新上市的|这是新上市的|为这款|给这款|针对这款|将这款|把这款|这款|我们|想要|做一套|打造一套|策划一套)\s*)+/u;
const TITLE_CLAUSE_SPLIT = /[，。！？!?,;；：:\n]/u;
const TITLE_ACTION_SPLIT = /^(.{4,}?)(?:策划|制作|设计|生成|做一套|打造一套|准备上新|拍摄)/u;

export function deriveProjectTitle(prompt: string, recipeLabel?: string): string {
  const firstClause = prompt.trim().replace(TITLE_PREFIX, "").split(TITLE_CLAUSE_SPLIT)[0] ?? "";
  const subjectMatch = firstClause.match(TITLE_ACTION_SPLIT);
  const clean = (subjectMatch ? subjectMatch[1] : firstClause).replace(/[：:、\s]+$/u, "").trim();
  const suffix = recipeLabel ? ` · ${recipeLabel.replace(/^新品全套/, "").replace(/图文$/, "")}` : "";
  return `${(clean || "商品创作").slice(0, Math.max(6, 20 - suffix.length))}${suffix}`.slice(0, 20);
}

export const RECENT_PAGE_SIZE = 6;

export function paginateProjects<T>(
  items: readonly T[],
  requestedPage: number,
  pageSize = RECENT_PAGE_SIZE,
): { items: T[]; page: number; totalPages: number; total: number } {
  const safeSize = Math.max(1, Math.floor(pageSize));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const page = Math.min(Math.max(1, Math.floor(requestedPage || 1)), totalPages);
  const start = (page - 1) * safeSize;
  return { items: items.slice(start, start + safeSize), page, totalPages, total };
}

export function visiblePageNumbers(current: number, totalPages: number): Array<number | "ellipsis"> {
  if (totalPages <= 5) return Array.from({ length: totalPages }, (_, index) => index + 1);
  if (current <= 3) return [1, 2, 3, 4, "ellipsis", totalPages];
  if (current >= totalPages - 2) return [1, "ellipsis", totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  return [1, "ellipsis", current - 1, current, current + 1, "ellipsis", totalPages];
}

export function projectDate(project: Project): string {
  const date = new Date(project.created_at ?? "");
  return Number.isNaN(date.getTime()) ? "日期未知" : new Intl.DateTimeFormat("zh-CN", {
    month: "short", day: "numeric",
  }).format(date);
}
