import { describe, expect, it } from "vitest";
import type { Project } from "../../../shared/api/index";
import {
  deriveProjectTitle,
  paginateProjects,
  projectDate,
  RECENT_PAGE_SIZE,
  sortProjects,
  visiblePageNumbers,
} from "./catalog";

const project = (id: string, created_at?: string, archived_at?: string): Project => ({
  project_id: id, title: id, revision: 1, main_session_id: "session", chat_sequence: 0, created_at, archived_at,
});
describe("project catalog", () => {
  it("sorts latest first with archived projects last without mutating input", () => {
    const input = [project("old", "2026-11-01"), project("archived", "2026-11-27", "2026-11-28"), project("new", "2026-11-26")];
    expect(sortProjects(input).map((item) => item.project_id)).toEqual(["new", "old", "archived"]);
    expect(input[0].project_id).toBe("old");
    expect(sortProjects([])).toEqual([]);
    expect(sortProjects([input[0]])).toEqual([input[0]]);
  });
  it("uses reverse original order for missing or equal dates", () => {
    expect(sortProjects([project("a"), project("b")]).map((item) => item.project_id)).toEqual(["b", "a"]);
    expect(sortProjects([project("a", "bad"), project("b", "2026-11-26"), project("c", "2026-11-26")]).map((item) => item.project_id)).toEqual(["c", "b", "a"]);
  });
  it("derives short clean source-based names with an optional recipe", () => {
    expect(deriveProjectTitle("请帮我这款荷荷巴精华油，准备上新。", "秋冬上新")).toBe("荷荷巴精华油 · 秋冬上新");
    expect(deriveProjectTitle("这是我们新上市的随行杯！")).toBe("随行杯");
    expect(
      deriveProjectTitle(
        "为这款 30ml 山野冷压荷荷巴精华油策划秋冬上新视觉与文案：制作 1 张电商主图",
        "新品全套上新",
      ),
    ).toBe("30ml 山野冷压荷荷巴精华油 · 上新");
    expect(deriveProjectTitle("给这款陶瓷咖啡杯制作极简棚拍主图")).toBe("陶瓷咖啡杯");
    expect(deriveProjectTitle("针对这款复古帆布包生成小红书封面", "小红书种草图文")).toBe("复古帆布包 · 小红书种草");
    expect(deriveProjectTitle("很长的商品需求".repeat(20), "新品全套上新").length).toBeLessThanOrEqual(20);
    expect(deriveProjectTitle("")).toBe("商品创作");
  });
  it("formats dates consistently and never renders Invalid Date", () => {
    expect(projectDate(project("a", "2026-11-26"))).toBe("11月26日");
    expect(projectDate(project("a"))).toBe("日期未知");
  });
  it("paginates recent projects in slices of six and clamps out-of-range pages", () => {
    const items = Array.from({ length: 14 }, (_, index) => project(`p${index + 1}`));
    expect(RECENT_PAGE_SIZE).toBe(6);
    expect(paginateProjects(items, 1)).toMatchObject({ page: 1, totalPages: 3, total: 14 });
    expect(paginateProjects(items, 1).items).toHaveLength(6);
    expect(paginateProjects(items, 3).items.map((item) => item.project_id)).toEqual(["p13", "p14"]);
    expect(paginateProjects(items, 99).page).toBe(3);
    expect(paginateProjects(items, 0).page).toBe(1);
    expect(paginateProjects([], 2)).toEqual({ items: [], page: 1, totalPages: 1, total: 0 });
    expect(visiblePageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(visiblePageNumbers(4, 7)).toEqual([1, "ellipsis", 3, 4, 5, "ellipsis", 7]);
  });
});
