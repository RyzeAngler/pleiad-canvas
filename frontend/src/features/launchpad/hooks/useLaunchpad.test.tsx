import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useLaunchpad } from "@/features/launchpad/hooks/useLaunchpad";
import { LAUNCH_RECIPES } from "@/features/launchpad/model/recipes";
import { write } from "@/lib/api";

vi.mock("@/lib/api", async (original) => ({ ...await original<object>(), write: vi.fn() }));
const refresh = vi.fn().mockResolvedValue(undefined);
const file = (name: string) => new File(["image"], name, { type: "image/png" });
const mount = () => renderHook(() => useLaunchpad(refresh), { wrapper: MemoryRouter });
beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks();
  vi.mocked(write).mockImplementation(async (pending) => ({ command_id: String(pending.body.command_id), duplicate: false, event_sequence: 1,
    result: pending.path === "/projects" ? { project_id: "target" } : {},
  }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });
it("fills and persists recipe values without creating a project", async () => {
  const { result } = mount();
  act(() => result.current.applyRecipe(LAUNCH_RECIPES[2]));
  expect(result.current.state.text).toBe(LAUNCH_RECIPES[2].prompt);
  expect(result.current.state.settings.default_prompt).toBe(LAUNCH_RECIPES[2].defaultPrompt);
  expect(result.current.state.settings.default_channels).toEqual(LAUNCH_RECIPES[2].channels);
  expect(result.current.state.aspectRatio).toBe("3:4");
  await waitFor(() => expect(JSON.parse(localStorage.getItem("canvas:home")!).recipeId).toBe("launch"));
  expect(write).not.toHaveBeenCalled();
});
it("blocks a role cycle into a full slot without changing queued assets", () => {
  const { result } = mount();
  act(() => result.current.addFiles([file("product.png")], "product"));
  act(() => result.current.addFiles(Array.from({ length: 4 }, (_, index) => file(`style${index}.png`)), "style"));
  act(() => result.current.cycleRole(result.current.assets[0].id));
  expect(result.current.assets[0].role).toBe("product"); expect(result.current.error).toContain("最多 4 张");
  act(() => result.current.removeAsset(result.current.assets[1].id));
  act(() => result.current.cycleRole(result.current.assets[0].id));
  expect(result.current.assets[0].role).toBe("style");
});
it("warns about lost pre-submit File bytes on reload rather than pretending they survived", () => {
  const first = mount();
  act(() => first.result.current.addFiles([file("product.png")], "product"));
  expect(localStorage.getItem("canvas:home")).toContain("product.png");
  first.unmount();
  const next = mount();
  expect(next.result.current.assets).toEqual([]); expect(next.result.current.warning).toContain("文件字节未保留");
});
it("does not create empty projects through create-only", async () => {
  const { result } = mount();
  expect(result.current.canCreateOnly).toBe(false);
  await act(() => result.current.launch({ sendInitialMessage: false }));
  expect(write).not.toHaveBeenCalled();
});
it("keeps in-memory command identity when storage is denied", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
  vi.mocked(write).mockResolvedValueOnce({ command_id: "c", duplicate: false, event_sequence: 1, result: { project_id: "target" } })
    .mockRejectedValueOnce(new Error("lost response"));
  const { result } = mount();
  act(() => result.current.update({ text: "需求" }));
  await act(() => result.current.launch({ sendInitialMessage: true }));
  expect(result.current.warning).toContain("当前页面"); expect(result.current.target).toBe("target");
  await act(() => result.current.launch({ sendInitialMessage: true }));
  expect(vi.mocked(write).mock.calls.filter(([pending]) => pending.path === "/projects")).toHaveLength(1);
  expect(vi.mocked(write).mock.calls[1][0]).toEqual(vi.mocked(write).mock.calls[2][0]);
});
it("quarantines malformed pending command identity without submitting a replacement", async () => {
  localStorage.setItem("canvas:home-create", "bad json");
  const { result } = mount();
  act(() => result.current.update({ text: "不能重复创建" }));
  await act(() => result.current.launch({ sendInitialMessage: true }));
  expect(result.current.error).toContain("不能安全创建新项目"); expect(write).not.toHaveBeenCalled();
});
