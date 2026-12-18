import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { A2UISurface, SubmitSurfaceAction } from "@/lib/api";
import { A2UISurfaceCard } from "@/features/a2ui/components/A2UISurfaceCard";

const surface: A2UISurface = {
  surface_id: "surface_a",
  project_id: "project_a",
  execution_id: "execution_a",
  catalog_id: "pleiad.canvas.clarification.v1",
  revision: 1,
  state: "open",
  title: "确认创作偏好",
  root_id: "root",
  data_model: { answers: { person_mode: "none", channels: ["xiaohongshu"] } },
  components: [
    { id: "root", type: "Column", gap: "md", children: ["person", "channels", "note", "image", "submit"] },
    {
      id: "person", type: "ChoicePicker", selectionMode: "single",
      required: true, allowCustom: false, label: "人物模式", bind: "/answers/person_mode",
      options: [
        { value: "none", label: "无人物", recommended: true },
        { value: "hands_only", label: "仅手部", recommended: false },
      ],
    },
    {
      id: "channels", type: "ChoicePicker", selectionMode: "multiple",
      required: false, allowCustom: true, label: "目标渠道", bind: "/answers/channels",
      options: [{ value: "xiaohongshu", label: "小红书", recommended: true }],
    },
    { id: "note", type: "TextField", label: "补充说明", bind: "/answers/note", required: true, multiline: true, maxLength: 200 },
    { id: "image", type: "AssetSlotPicker", label: "场景参考", bind: "/answers/style_assets", referenceKind: "style", maxFiles: 1 },
    { id: "submit", type: "Button", variant: "primary", label: "确认并继续", actionId: "submit_clarification" },
  ],
};

const response = (value: unknown) => Promise.resolve(new Response(JSON.stringify(value)));
const key = "canvas:project_a:surface:surface_a";
const reload = vi.fn(async () => {});
const fetchMock = vi.fn();
beforeEach(() => {
  localStorage.clear();
  reload.mockClear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("restores bound choices and uploads across refresh and retries the same unconfirmed command", async () => {
  const requests: SubmitSurfaceAction[] = [];
  fetchMock.mockImplementation((url: string, options?: RequestInit) => {
    if (url.endsWith("/session")) return response({ csrf_token: "csrf_a" });
    if (url.endsWith("/uploads")) {
      const form = options?.body as FormData;
      expect(form.get("reference_kind")).toBe("style");
      return response({
        command_id: form.get("command_id"), event_sequence: 1, duplicate: false,
        result: { asset_version: { asset_version_id: "version_a" } },
      });
    }
    const body = JSON.parse(String(options?.body)) as SubmitSurfaceAction;
    requests.push(body);
    if (requests.length === 1) return Promise.reject(new TypeError("offline"));
    return response({
      command_id: body.command_id, event_sequence: 2, duplicate: true,
      result: { surface_id: "surface_a", state: "submitted", revision: 2 },
    });
  });
  const first = render(<A2UISurfaceCard surface={surface} locked={false} reload={reload} />);
  expect((screen.getByRole("radio", { name: /无人物/ }) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "确认并继续" }));
  expect((await screen.findByText(/请填写或选择/)).textContent).toContain("补充说明");
  expect(fetchMock).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("radio", { name: "仅手部" }));
  fireEvent.click(screen.getByRole("button", { name: "自定义" }));
  fireEvent.change(screen.getByLabelText("目标渠道 · 自定义选项"), { target: { value: "品牌官网" } });
  fireEvent.click(screen.getByRole("button", { name: "添加" }));
  fireEvent.change(screen.getByLabelText("补充说明"), { target: { value: "偏冷色自然光" } });
  fireEvent.change(screen.getByLabelText("场景参考 · 选择图片"), {
    target: { files: [new File(["png"], "scene.png", { type: "image/png" })] },
  });
  await screen.findByAltText("场景参考 1");
  first.unmount();

  const refreshed = render(<A2UISurfaceCard surface={surface} locked={false} reload={reload} />);
  expect((screen.getByRole("radio", { name: "仅手部" }) as HTMLInputElement).checked).toBe(true);
  expect((screen.getByRole("checkbox", { name: "品牌官网" }) as HTMLInputElement).checked).toBe(true);
  expect((screen.getByLabelText("补充说明") as HTMLTextAreaElement).value).toBe("偏冷色自然光");
  expect(screen.getByAltText("场景参考 1").getAttribute("src")).toContain("version_a");
  fireEvent.click(screen.getByRole("button", { name: "确认并继续" }));
  await screen.findByRole("button", { name: "核验并重试原请求" });
  expect(requests[0].values).toEqual({ answers: {
    person_mode: "hands_only", channels: ["xiaohongshu", "品牌官网"],
    note: "偏冷色自然光", style_assets: ["version_a"],
  } });
  expect(requests[0].attachment_version_ids).toEqual(["version_a"]);
  refreshed.unmount();

  render(<A2UISurfaceCard surface={surface} locked={false} reload={reload} />);
  fireEvent.click(screen.getByRole("button", { name: "核验并重试原请求" }));
  await screen.findByText("已确认创作偏好");
  expect(requests[1]).toEqual(requests[0]);
  expect(reload).toHaveBeenCalledOnce();
  const summary = screen.getByText("已确认创作偏好").closest("summary")!;
  expect(within(summary).getByText("品牌官网")).toBeTruthy();
  expect(summary.closest("details")?.open).toBe(false);
  await waitFor(() => expect(localStorage.getItem(key)).toBeNull());
});

it("replaces stale controls and degrades an unknown component safely", async () => {
  const first = render(<A2UISurfaceCard surface={surface} locked={false} reload={reload} />);
  fireEvent.change(screen.getByLabelText("补充说明"), { target: { value: "本地修改" } });
  expect(localStorage.getItem(key)).toContain("本地修改");
  first.rerender(<A2UISurfaceCard surface={{ ...surface, state: "superseded", revision: 2 }} locked={false} reload={reload} />);
  expect(screen.getByText("这张澄清卡片已被新消息替代")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "确认并继续" })).toBeNull();
  await waitFor(() => expect(localStorage.getItem(key)).toBeNull());
  first.unmount();

  const unknown = { ...surface, components: [
    ...surface.components.filter((component) => component.id !== "note"),
    { id: "note", type: "Script", text: "<img onerror=alert(1)>" },
  ] } as unknown as A2UISurface;
  render(<A2UISurfaceCard surface={unknown} locked={false} reload={reload} />);
  expect(screen.getByText(/暂不支持显示/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "确认并继续" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByText(/onerror/)).toBeNull();
});
