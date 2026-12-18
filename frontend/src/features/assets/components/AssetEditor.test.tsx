import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AssetEditor } from "@/features/assets/components/AssetEditor";
import type { AnnotationSet } from "@/lib/domain/annotations";
import { type AssetVersion } from "@/lib/api";
import { draftKey } from "@/lib/storage/local";

const version: AssetVersion = {
  asset_version_id: "version_a",
  asset_id: "asset_a",
  project_id: "project_a",
  parent_version_id: "original_a",
  content_hash: "a".repeat(64),
  mime: "image/png",
  width: 200,
  height: 100,
  role: "generated",
  availability: "ready",
  provenance: {},
};
const execute = vi.fn(async () => true);

beforeEach(() => {
  const values = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  vi.stubGlobal("PointerEvent", MouseEvent);
  Element.prototype.setPointerCapture = vi.fn();
  execute.mockReset();
  execute.mockResolvedValue(true);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function editor(current = version, saved?: AnnotationSet) {
  return (
    <MemoryRouter>
      <AssetEditor
        key={current.asset_version_id}
        projectId="project_a"
        assetId="asset_a"
        versionId={current.asset_version_id}
        versions={[current]}
        annotationSet={saved}
        onReference={vi.fn()}
        locked={false}
        execute={execute}
      />
    </MemoryRouter>
  );
}

function markPoint() {
  if (screen.queryByRole("button", { name: "点选" }) === null)
    fireEvent.click(screen.getByRole("button", { name: "批注" }));
  const stage = screen.getByAltText("编辑中的商品图").parentElement!;
  vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 200, height: 100 } as DOMRect);
  fireEvent.pointerDown(stage, { clientX: 100, clientY: 50 });
  fireEvent.pointerUp(stage, { clientX: 100, clientY: 50 });
}

it("shows a gentle loading state and identifies the current artwork source", () => {
  render(editor());
  const image = screen.getByAltText("编辑中的商品图");
  expect(image.getAttribute("data-image-state")).toBe("loading");
  expect(screen.getByRole("status")).toHaveProperty(
    "textContent",
    "正在加载当前作品",
  );
  expect(screen.getByText("当前作品")).toBeTruthy();
  expect(screen.getByText("V1")).toBeTruthy();

  fireEvent.load(image);
  expect(image.getAttribute("data-image-state")).toBe("loaded");
  expect(screen.queryByText("正在加载当前作品")).toBeNull();
});

it("saves a real point mark in image coordinates with the original revision", async () => {
  render(editor());
  fireEvent.click(screen.getByRole("button", { name: "批注" }));
  const stage = screen.getByAltText("编辑中的商品图").parentElement!;
  vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
    left: 10,
    top: 20,
    width: 200,
    height: 100,
  } as DOMRect);
  fireEvent.pointerDown(stage, { clientX: 60, clientY: 70 });
  fireEvent.pointerUp(stage, { clientX: 60, clientY: 70 });
  const input = await screen.findByLabelText("修改意见 1");
  expect((input as HTMLTextAreaElement).maxLength).toBe(2000);
  fireEvent.change(input, { target: { value: "去掉背景叶子" } });
  fireEvent.click(screen.getByRole("button", { name: "加入对话" }));
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
  const operation = execute.mock.calls[0] as unknown as [
    {
      path: string;
      body: { expected_revision: number; notes: Record<string, unknown>[] };
    },
  ];
  expect(operation[0].path).toBe(
    "/projects/project_a/asset-versions/version_a/annotations",
  );
  expect(operation[0].body.expected_revision).toBe(0);
  expect(operation[0].body.notes[0]).toMatchObject({
    kind: "point",
    x: 0.25,
    y: 0.5,
    width: null,
    height: null,
    text: "去掉背景叶子",
  });
});

it("normalizes a rectangular selection and keeps its bounds within the image", async () => {
  render(editor());
  fireEvent.click(screen.getByRole("button", { name: "批注" }));
  fireEvent.click(screen.getByRole("button", { name: "框选" }));
  const stage = screen.getByAltText("编辑中的商品图").parentElement!;
  vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
    left: 10,
    top: 20,
    width: 200,
    height: 100,
  } as DOMRect);
  fireEvent.pointerDown(stage, { clientX: 30, clientY: 30 });
  fireEvent.pointerUp(stage, { clientX: 170, clientY: 100 });
  fireEvent.change(await screen.findByLabelText("修改意见 1"), {
    target: { value: "背景调暖" },
  });
  fireEvent.click(screen.getByRole("button", { name: "加入对话" }));
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
  const body = (
    execute.mock.calls[0] as unknown as [
      {
        body: {
          notes: { x: number; y: number; width: number; height: number }[];
        };
      },
    ]
  )[0].body;
  expect(body.notes[0].x).toBeCloseTo(0.1);
  expect(body.notes[0].y).toBeCloseTo(0.1);
  expect(body.notes[0].width).toBeCloseTo(0.7);
  expect(body.notes[0].height).toBeCloseTo(0.7);
});

it("restores notes only for their exact image version", async () => {
  const first = render(editor());
  markPoint();
  fireEvent.change(await screen.findByLabelText("修改意见 1"), {
    target: { value: "只改这一版" },
  });
  first.rerender(editor({ ...version, asset_version_id: "version_b" }));
  expect(screen.queryByLabelText("修改意见 1")).toBe(null);
  first.rerender(editor());
  fireEvent.click(
    await screen.findByRole("button", { name: "批注 1：只改这一版" }),
  );
  expect(
    ((await screen.findByLabelText("修改意见 1")) as HTMLTextAreaElement).value,
  ).toBe("只改这一版");
  expect(
    JSON.parse(
      localStorage.getItem(draftKey("project_a", "annotations:version_a"))!,
    ).notes[0].text,
  ).toBe("只改这一版");
});

it("keeps a stale note draft until the user explicitly loads the saved revision", async () => {
  const saved: AnnotationSet = {
    annotation_set_id: "annotations_a",
    project_id: "project_a",
    asset_version_id: "version_a",
    revision: 1,
    notes: [
      {
        note_id: "note_saved",
        kind: "point",
        x: 0.5,
        y: 0.5,
        width: null,
        height: null,
        text: "已保存意见",
      },
    ],
  };
  const page = render(editor(version, saved));
  fireEvent.click(
    await screen.findByRole("button", { name: "批注 1：已保存意见" }),
  );
  fireEvent.change(await screen.findByLabelText("修改意见 1"), {
    target: { value: "本地草稿" },
  });
  page.rerender(
    editor(version, {
      ...saved,
      revision: 2,
      notes: [{ ...saved.notes[0], text: "另一窗口已保存" }],
    }),
  );
  expect(
    (screen.getByLabelText("修改意见 1") as HTMLTextAreaElement).value,
  ).toBe("本地草稿");
  expect(screen.getByText("已保存的意见有更新")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "载入已保存意见" }));
  expect(
    (screen.getByLabelText("修改意见 1") as HTMLTextAreaElement).value,
  ).toBe("另一窗口已保存");
  fireEvent.change(screen.getByLabelText("修改意见 1"), {
    target: { value: "核对后调整" },
  });
  fireEvent.click(screen.getByRole("button", { name: "加入对话" }));
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
  expect(
    (
      execute.mock.calls[0] as unknown as [
        { body: { expected_revision: number } },
      ]
    )[0].body.expected_revision,
  ).toBe(2);
});

it("requires every note to contain an instruction before saving", async () => {
  render(editor());
  markPoint();
  fireEvent.click(screen.getByRole("button", { name: "加入对话" }));
  expect(await screen.findByRole("alert")).toHaveProperty(
    "textContent",
    "请填写每条修改意见",
  );
  expect(execute).not.toHaveBeenCalled();
  expect(screen.queryByText("比较")).toBe(null);
});

it("undoes and redoes note changes without changing their image binding", async () => {
  render(editor());
  markPoint();
  fireEvent.change(await screen.findByLabelText("修改意见 1"), {
    target: { value: "保留商品" },
  });
  fireEvent.click(screen.getByRole("button", { name: "撤销意见" }));
  expect(
    (screen.getByLabelText("修改意见 1") as HTMLTextAreaElement).value,
  ).toBe("");
  fireEvent.click(screen.getByRole("button", { name: "撤销意见" }));
  expect(screen.queryByLabelText("修改意见 1")).toBe(null);
  fireEvent.click(screen.getByRole("button", { name: "重做意见" }));
  fireEvent.click(screen.getByRole("button", { name: "重做意见" }));
  expect(
    (screen.getByLabelText("修改意见 1") as HTMLTextAreaElement).value,
  ).toBe("保留商品");
  expect(
    JSON.parse(
      localStorage.getItem(draftKey("project_a", "annotations:version_a"))!,
    ).notes[0].text,
  ).toBe("保留商品");
});
