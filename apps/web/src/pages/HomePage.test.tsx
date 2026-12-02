import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Home } from "./HomePage";
import { LAUNCH_RECIPES } from "../features/launchpad/model/recipes";
import { createLaunchOperation, persistOperation } from "../features/launchpad/model/launch-operation";
import { emptyLaunchpad } from "../features/launchpad/model/launchpad-draft";
import { write, type Project } from "../shared/api/index";

vi.mock("../shared/api/index", async (original) => ({ ...await original<object>(), read: vi.fn().mockResolvedValue({ asset_versions: [] }), write: vi.fn() }));
const refresh = vi.fn().mockResolvedValue(undefined);
const refreshCredits = vi.fn().mockResolvedValue(undefined);
const writeMock = vi.mocked(write);
const file = (name = "product.png") => new File(["image"], name, { type: "image/png" });
function mount(projects: Project[] = []) {
  return render(<StrictMode><MemoryRouter><Routes>
    <Route path="/" element={<Home projects={projects} projectsLoaded onProjectChange={refresh} onCreditsChanged={refreshCredits} />} />
    <Route path="/projects/:id" element={<p>工作台</p>} />
  </Routes></MemoryRouter></StrictMode>);
}
beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks();
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: vi.fn(() => "blob:preview"), revokeObjectURL: vi.fn() }));
  writeMock.mockImplementation(async (pending) => ({ command_id: String(pending.body.command_id), duplicate: false, event_sequence: 1,
    result: pending.path === "/projects" ? { project_id: "target" } : {},
  }));
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
it("assembles the ready composer and fills all four real recipe controls", () => {
  mount();
  expect((screen.getByRole("button", { name: "开始创作" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("button", { name: "选择参考图片" })).toBeTruthy();
  for (const recipe of LAUNCH_RECIPES) {
    fireEvent.click(screen.getByRole("button", { name: recipe.label }));
    expect((screen.getByLabelText("首页创作需求") as HTMLTextAreaElement).value).toBe(recipe.prompt);
    expect((screen.getByLabelText("画面比例") as HTMLSelectElement).value).toBe(recipe.aspectRatio ?? "");
    expect((screen.getByLabelText("叠字偏好") as HTMLSelectElement).value).toBe(recipe.textOverlay);
    fireEvent.click(screen.getByRole("button", { name: /创作设定/ }));
    expect((screen.getByLabelText(/默认视觉提示词/) as HTMLTextAreaElement).value).toBe(recipe.defaultPrompt);
    fireEvent.click(screen.getByRole("button", { name: /^渠道：/ }));
    for (const channel of recipe.channels) expect((screen.getByRole("checkbox", { name: channel === "xiaohongshu" ? "小红书封面" : "电商主图" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: /^渠道：/ }));
    fireEvent.click(screen.getByRole("button", { name: "收起" }));
  }
  expect(writeMock).not.toHaveBeenCalled();
});
it("handles IME Enter and Shift Enter then refreshes credits after a plain Enter submission", async () => {
  mount(); const editor = screen.getByLabelText("首页创作需求");
  fireEvent.change(editor, { target: { value: "测试商品" } });
  fireEvent.compositionStart(editor); fireEvent.keyDown(editor, { key: "Enter", isComposing: true });
  fireEvent.compositionEnd(editor); fireEvent.keyDown(editor, { key: "Enter", shiftKey: true });
  expect(writeMock).not.toHaveBeenCalled();
  fireEvent.keyDown(editor, { key: "Enter" });
  await screen.findByText("工作台"); expect(writeMock).toHaveBeenCalledTimes(2);
  expect(refreshCredits).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem("canvas:home")).toBeNull(); expect(localStorage.getItem("canvas:home-create")).toBeNull();
});
it("cycles thumbnail roles removes images and reclaims every object URL including unmount", () => {
  const mounted = mount();
  fireEvent.change(screen.getByLabelText("首页选择参考图片"), { target: { files: [file()] } });
  fireEvent.click(screen.getByRole("button", { name: /product.png：商品原图/ }));
  expect(screen.getByRole("button", { name: /product.png：风格/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /product.png：风格/ }));
  expect(screen.getByRole("button", { name: /product.png：人物/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /product.png：人物/ }));
  fireEvent.click(screen.getByRole("button", { name: "移除 product.png" }));
  fireEvent.paste(screen.getByLabelText("首页创作需求"), { clipboardData: { files: [file("paste.png")] } });
  expect(screen.getByAltText("paste.png")).toBeTruthy();
  mounted.unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(vi.mocked(URL.createObjectURL).mock.calls.length);
});
it("rejects invalid files and routes full-page drops to the chosen role", () => {
  mount();
  fireEvent.change(screen.getByLabelText("首页选择参考图片"), { target: { files: [new File(["x"], "bad.gif", { type: "image/gif" })] } });
  expect(screen.getByRole("alert").textContent).toContain("PNG");
  fireEvent.dragEnter(document, { dataTransfer: { types: ["Files"] } });
  const overlay = screen.getByRole("dialog", { name: "选择素材角色" });
  fireEvent.drop(within(overlay).getByText("风格 / 场景参考"), { dataTransfer: { types: ["Files"], files: [file("style.png")] } });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: /style.png：风格/ })).toBeTruthy();
  fireEvent.dragEnter(document, { dataTransfer: { types: ["Files"] } });
  fireEvent.keyDown(document, { key: "Escape" }); expect(screen.queryByRole("dialog")).toBeNull();
});
it("preserves failed launch target and reuses the message command without duplicate creation", async () => {
  writeMock.mockResolvedValueOnce({ command_id: "created", duplicate: false, event_sequence: 1, result: { project_id: "target" } }).mockRejectedValueOnce(new Error("暂时离线"));
  mount(); fireEvent.change(screen.getByLabelText("首页创作需求"), { target: { value: "商品需求" } });
  fireEvent.click(screen.getByRole("button", { name: "开始创作" }));
  await screen.findByText("暂时离线");
  expect(screen.getByRole("link", { name: "查看已创建项目" }).getAttribute("href")).toBe("/projects/target");
  fireEvent.click(screen.getByRole("button", { name: "重试原请求" }));
  await screen.findByText("工作台");
  expect(writeMock.mock.calls.filter(([pending]) => pending.path === "/projects")).toHaveLength(1);
  expect(writeMock.mock.calls[1][0]).toEqual(writeMock.mock.calls[2][0]);
});
it("restores text configuration target and missing file notice across refresh then accepts original reselection", async () => {
  const state = emptyLaunchpad(); state.text = "原始需求"; state.expanded = true; state.settings.brand_constraints = "真实";
  const operation = createLaunchOperation(state, [{ id: "asset", file: file(), role: "style" }], false); operation.target = "target";
  persistOperation(operation); mount();
  expect((screen.getByLabelText("首页创作需求") as HTMLTextAreaElement).value).toBe("原始需求");
  expect(screen.getByText(/文字和配置已恢复/)).toBeTruthy();
  expect(screen.queryByAltText("product.png")).toBeNull();
  fireEvent.change(screen.getByLabelText("首页选择参考图片"), { target: { files: [file()] } });
  expect(screen.getByRole("button", { name: /product.png：风格/ })).toBeTruthy();
  await waitFor(() => expect(screen.queryByText(/待重新选择/)).toBeNull());
  expect(writeMock).not.toHaveBeenCalled();
});
it("creates without a message and renders settings placeholders and suggested short names", async () => {
  mount(); fireEvent.change(screen.getByLabelText("首页创作需求"), { target: { value: "请帮我这款随行杯，秋冬上新" } });
  fireEvent.click(screen.getByRole("button", { name: /创作设定/ }));
  fireEvent.click(screen.getByRole("button", { name: "自动命名" }));
  expect((screen.getByLabelText("创作项目名") as HTMLInputElement).value).toBe("随行杯");
  expect(screen.getByLabelText("品牌合规与禁忌").getAttribute("placeholder")).toContain("极限词");
  fireEvent.change(screen.getByLabelText("已核实商品信息"), { target: { value: "300ml" } });
  fireEvent.click(screen.getByRole("button", { name: "仅创建并进入工作台" }));
  await screen.findByText("工作台");
  expect(writeMock.mock.calls.map(([pending]) => pending.path)).toEqual(["/projects", "/projects/target/setup"]);
});
it("submits the UI three-role queue through the existing upload API before setup and all-attachment message", async () => {
  writeMock.mockImplementation(async (pending, form) => ({ command_id: String(pending.body.command_id), duplicate: false, event_sequence: 1,
    result: pending.path === "/projects" ? { project_id: "target" } : form ? { asset_version: { asset_version_id: `uploaded-${form.get("reference_kind")}` } } : {},
  }));
  mount();
  fireEvent.change(screen.getByLabelText("首页选择参考图片"), { target: { files: [file(), file("style.png"), file("person.png")] } });
  fireEvent.click(screen.getByRole("button", { name: /style.png：商品原图/ }));
  fireEvent.click(screen.getByRole("button", { name: /person.png：商品原图/ }));
  fireEvent.click(screen.getByRole("button", { name: /person.png：风格/ }));
  fireEvent.click(screen.getByRole("button", { name: "新品全套上新" }));
  fireEvent.click(screen.getByRole("button", { name: "开始创作" }));
  await screen.findByText("工作台");
  expect(writeMock.mock.calls.map(([pending]) => pending.path)).toEqual(["/projects", "/projects/target/uploads", "/projects/target/uploads", "/projects/target/uploads", "/projects/target/setup", "/projects/target/messages"]);
  const uploads = writeMock.mock.calls.filter(([, form]) => form);
  expect(uploads.map(([, form]) => form!.get("reference_kind"))).toEqual(["product", "style", "person"]);
  expect(uploads.map(([pending, form]) => form!.get("command_id") === pending.body.command_id)).toEqual([true, true, true]);
  expect(writeMock.mock.calls[4][0].body).toMatchObject({ method: "PUT", product_reference_ids: ["uploaded-product"], style_reference_ids: ["uploaded-style"], person_reference_ids: ["uploaded-person"] });
  expect(writeMock.mock.calls[5][0].body).toMatchObject({ attachment_version_ids: ["uploaded-product", "uploaded-style", "uploaded-person"], turn_overrides: { aspect_ratio: "3:4", channels: ["ecommerce_main", "xiaohongshu"], text_overlay_preference: "with_text" } });
});
it("sorts recent project dates consistently, paginates six per page, and resets page on search", () => {
  const base = { revision: 1, main_session_id: "s", chat_sequence: 0 };
  const projects = Array.from({ length: 8 }, (_, index) => ({
    ...base,
    project_id: `p_${index + 1}`,
    title: index === 0 ? "旧项目" : `项目 ${index + 1}`,
    created_at: `2026-11-${String(index + 10).padStart(2, "0")}`,
  }));
  mount(projects);
  const recent = screen.getByRole("region", { name: "最近项目" });
  expect(within(recent).getAllByRole("link")).toHaveLength(6);
  expect(within(recent).getAllByRole("link")[0].textContent).toContain("11月17日");
  const pager = within(recent).getByRole("navigation", { name: "最近项目分页" });
  expect(within(pager).getByText("第 1 / 2 页")).toBeTruthy();
  fireEvent.click(within(pager).getByRole("button", { name: "下一页" }));
  expect(within(recent).getAllByRole("link")).toHaveLength(2);
  expect(within(pager).getByText("第 2 / 2 页")).toBeTruthy();
  const search = screen.getByLabelText("搜索项目");
  expect(search.parentElement?.querySelector("svg")).toBeTruthy();
  fireEvent.change(search, { target: { value: "旧项目" } });
  expect(within(recent).getAllByRole("link")).toHaveLength(1);
  expect(within(recent).queryByRole("navigation", { name: "最近项目分页" })).toBeNull();
});
