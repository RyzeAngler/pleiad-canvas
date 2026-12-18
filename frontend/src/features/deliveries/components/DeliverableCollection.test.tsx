import { artworkDownloadFilename, deliverySchema, type Delivery } from "@/lib/domain/delivery";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  DeliverableCollection,
} from "@/features/deliveries/components/DeliverableCollection";
import type { AssetVersion } from "@/lib/api";
const delivery: Delivery = {
  delivery_id: "delivery_1",
  execution_id: "execution_1",
  revision: 1,
  title: "随行杯图文",
  publication_text: "独立的发布正文",
  publication_format: "plain",
  artworks: [
    {
      artwork_id: "artwork_1",
      title: "社交封面",
      asset_version_id: "version_1",
      layers: [
        {
          layer_id: "title_1",
          kind: "title",
          text: "把清新放在手边",
          x: 0.06,
          y: 0.06,
          width: 0.7,
          height: 0.3,
          font_size: 64,
          font_family: "serif",
          color: "#183c2b",
          align: "left",
        },
      ],
    },
  ],
};
const version = {
  asset_version_id: "version_1",
  asset_id: "asset_1",
  role: "generated",
  width: 1024,
  height: 1024,
} as AssetVersion;
let execute = vi.fn();
beforeEach(() => {
  localStorage.clear();
  execute = vi.fn().mockResolvedValue(true);
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockImplementation((url: string) =>
        url.endsWith("/session")
          ? Promise.resolve(
              new Response(JSON.stringify({ csrf_token: "test" })),
            )
          : new Promise(() => {}),
      ),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function view(value = delivery) {
  return (
    <DeliverableCollection
      delivery={value}
      projectId="project_1"
      versions={[version]}
      execute={execute}
      locked={false}
    />
  );
}
it("updates editable title in the preview and thumbnail, with undo and redo", async () => {
  render(view());
  fireEvent.click(screen.getByRole("button", { name: /社交封面/ }));
  fireEvent.change(screen.getByLabelText("标题 1"), {
    target: { value: "新的标题" },
  });
  await waitFor(() => {
    const previews = vi
      .mocked(fetch)
      .mock.calls.filter(([url]) => String(url).endsWith("/previews"));
    expect(previews).toHaveLength(1);
    expect(
      JSON.parse(String(previews[0][1]?.body)).artwork.layers[0].text,
    ).toBe("新的标题");
  });
  fireEvent.click(screen.getByRole("button", { name: "撤销编辑" }));
  expect((screen.getByLabelText("标题 1") as HTMLTextAreaElement).value).toBe(
    "把清新放在手边",
  );
  fireEvent.click(screen.getByRole("button", { name: "重做编辑" }));
  expect((screen.getByLabelText("标题 1") as HTMLTextAreaElement).value).toBe(
    "新的标题",
  );
  expect(screen.queryByRole("textbox", { name: "发布正文" })).toBeNull();
});
it("saves structured layers and separate publication copy, retaining edits after reload", async () => {
  const mounted = render(view());
  fireEvent.click(screen.getByRole("button", { name: /社交封面/ }));
  fireEvent.change(screen.getByLabelText("标题 1"), {
    target: { value: "人工标题" },
  });
  fireEvent.click(screen.getByRole("tab", { name: "发布正文" }));
  fireEvent.change(screen.getByRole("textbox", { name: "发布正文" }), {
    target: { value: "人工发布正文" },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存作品集" }));
  await waitFor(() => expect(execute).toHaveBeenCalledOnce());
  const body = execute.mock.calls[0][0].body;
  expect(body.artworks[0].layers[0].text).toBe("人工标题");
  expect(body.publication_text).toBe("人工发布正文");
  expect(body.expected_revision).toBe(1);
  mounted.unmount();
  render(
    view({
      ...delivery,
      revision: 2,
      publication_text: body.publication_text,
      artworks: body.artworks,
    }),
  );
  expect(screen.getByText("人工发布正文")).toBeTruthy();
});
it("preserves a human draft when a later coordinator update arrives", () => {
  const mounted = render(view());
  fireEvent.click(screen.getByRole("button", { name: /社交封面/ }));
  fireEvent.change(screen.getByLabelText("标题 1"), {
    target: { value: "保留人工修改" },
  });
  mounted.rerender(
    view({ ...delivery, revision: 2, publication_text: "迟到模型正文" }),
  );
  expect((screen.getByLabelText("标题 1") as HTMLTextAreaElement).value).toBe(
    "保留人工修改",
  );
  expect(screen.getByText(/当前编辑草稿已保留/)).toBeTruthy();
});
it("serializes automatic saves while retaining changes made during a save and undoing at the current revision", async () => {
  let finish: (value: boolean) => void = () => {};
  execute.mockImplementationOnce(
    () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  );
  render(view());
  fireEvent.click(screen.getByRole("button", { name: /社交封面/ }));
  fireEvent.change(screen.getByLabelText("标题 1"), {
    target: { value: "第一处修改" },
  });
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByLabelText("标题 1"), {
    target: { value: "保存期间的新修改" },
  });
  finish(true);
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(2), {
    timeout: 2000,
  });
  expect(execute.mock.calls[1][0].body.expected_revision).toBe(2);
  expect(execute.mock.calls[1][0].body.artworks[0].layers[0].text).toBe(
    "保存期间的新修改",
  );
  await waitFor(() => expect(screen.queryByText("保存中…")).toBeNull());
  fireEvent.click(screen.getByRole("button", { name: "撤销编辑" }));
  fireEvent.click(screen.getByRole("button", { name: "保存作品集" }));
  await waitFor(() => expect(execute).toHaveBeenCalledTimes(3));
  expect(execute.mock.calls[2][0].body.expected_revision).toBe(3);
});
it("restores an unsaved human draft after a newer external revision arrives", () => {
  const mounted = render(view());
  fireEvent.click(screen.getByRole("button", { name: /社交封面/ }));
  fireEvent.change(screen.getByLabelText("标题 1"), {
    target: { value: "刷新后仍保留" },
  });
  mounted.unmount();
  render(view({ ...delivery, revision: 2 }));
  fireEvent.click(screen.getByRole("button", { name: /社交封面/ }));
  expect((screen.getByLabelText("标题 1") as HTMLTextAreaElement).value).toBe(
    "刷新后仍保留",
  );
  expect(screen.getByText(/当前编辑草稿已保留/)).toBeTruthy();
});

it("opens a separate plain-text workspace, retains drafts on return, and restores focus", async () => {
  render(view());
  const edit = screen.getByRole("button", { name: "编辑文案" });
  edit.focus();
  fireEvent.click(edit);
  expect(screen.getByRole("region", { name: "编辑作品集" })).toBeTruthy();
  expect(
    screen.getByRole("tab", { name: "发布正文" }).getAttribute("aria-selected"),
  ).toBe("true");
  fireEvent.change(screen.getByRole("textbox", { name: "发布正文" }), {
    target: { value: "继续修改的纯文本" },
  });
  fireEvent.click(screen.getByRole("button", { name: "专注编辑" }));
  expect(
    document.querySelector(".editor-preview-pane")?.hasAttribute("hidden"),
  ).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "返回结果" }));
  await waitFor(() => expect(document.activeElement).toBe(edit));
  fireEvent.click(edit);
  expect(
    (screen.getByRole("textbox", { name: "发布正文" }) as HTMLTextAreaElement)
      .value,
  ).toBe("继续修改的纯文本");
});
it("collapses long overview copy and copies its entire plain-text contents", async () => {
  const text = Array.from(
    { length: 12 },
    (_, i) => `发布正文第${i + 1}段`,
  ).join("\n\n");
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  render(view({ ...delivery, publication_text: text }));
  const expand = screen.getByRole("button", { name: "展开正文" });
  expect(expand.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(expand);
  expect(
    screen
      .getByRole("button", { name: "收起正文" })
      .getAttribute("aria-expanded"),
  ).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "复制正文" }));
  await waitFor(() => expect(writeText).toHaveBeenCalledWith(text));
  expect(await screen.findByRole("button", { name: "已复制" })).toBeTruthy();
});
it("edits and saves publication-only work without an image", async () => {
  render(view({ ...delivery, artworks: [] }));
  expect(screen.queryByRole("button", { name: "展开正文" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "编辑文案" }));
  fireEvent.change(screen.getByRole("textbox", { name: "发布正文" }), {
    target: { value: "只有正文 **保留字面星号**" },
  });
  fireEvent.click(screen.getByRole("button", { name: "保存作品集" }));
  await waitFor(() => expect(execute).toHaveBeenCalledOnce());
  expect(execute.mock.calls[0][0].body.publication_text).toBe(
    "只有正文 **保留字面星号**",
  );
  expect(execute.mock.calls[0][0].body.publication_format).toBe("plain");
  expect(execute.mock.calls[0][0].body.artworks).toEqual([]);
});
it("keeps restored legacy drafts local until the user edits or explicitly saves", async () => {
  localStorage.setItem(
    "canvas:project_1:delivery:delivery_1",
    JSON.stringify({
      draft: {
        ...delivery,
        publication_format: undefined,
        publication_text: "### 人工旧稿\n\n**亮面蓝色**",
      },
      dirty: true,
    }),
  );
  render(view());
  fireEvent.click(screen.getByRole("button", { name: "编辑文案" }));
  expect(
    (screen.getByRole("textbox", { name: "发布正文" }) as HTMLTextAreaElement)
      .value,
  ).toBe("人工旧稿\n\n亮面蓝色");
  await new Promise((resolve) => setTimeout(resolve, 750));
  expect(execute).not.toHaveBeenCalled();
});

it.each([
  [
    "### 上新\n\n**亮面蓝色**\n\n- 连帽\n- 短款",
    "上新\n\n亮面蓝色\n\n• 连帽\n• 短款",
  ],
  ["[详情](https://example.com)", "详情（https://example.com）"],
  [
    "#随行杯 #日常\na*b*c\n2 * 3\n¥39\nhttps://example.com\n1. 第一",
    "#随行杯 #日常\na*b*c\n2 * 3\n¥39\nhttps://example.com\n1. 第一",
  ],
])(
  "converts legacy publication copy without changing plain product facts",
  (source, expected) => {
    expect(
      deliverySchema.parse({
        ...delivery,
        publication_format: undefined,
        publication_text: source,
      }).publication_text,
    ).toBe(expected);
  },
);
it("keeps intentionally literal markup in publication drafts explicitly marked plain", () => {
  const source = "**字面星号**\n# 真实输入";
  expect(
    deliverySchema.parse({
      ...delivery,
      publication_format: "plain",
      publication_text: source,
    }).publication_text,
  ).toBe(source);
});

it("allows clearing and retyping font size cleanly, and applies color swatches and position presets", () => {
  render(view());
  fireEvent.click(screen.getByRole("button", { name: /社交封面/ }));
  const sizeInput = screen.getByLabelText("字号 1") as HTMLInputElement;
  expect(sizeInput.value).toBe("64");
  fireEvent.change(sizeInput, { target: { value: "4" } });
  expect(sizeInput.value).toBe("4");
  fireEvent.change(sizeInput, { target: { value: "48" } });
  expect(sizeInput.value).toBe("48");
  fireEvent.blur(sizeInput);
  expect(sizeInput.value).toBe("48");

  fireEvent.click(screen.getByRole("button", { name: "纯白 1" }));
  expect((screen.getByLabelText("文字颜色 1") as HTMLInputElement).value).toBe("#ffffff");

  fireEvent.click(screen.getByRole("button", { name: "左下" }));
  expect(screen.getByText(/6%, 70%|6%, 72%/)).toBeTruthy();
  expect(screen.getByRole("link", { name: "下载图片" }).getAttribute("download")).toBe("社交封面.png");
});

it("formats safe readable PNG download filenames from artwork title or id fallback", () => {
  expect(artworkDownloadFilename({ artwork_id: "hero_1", title: "秋冬上新电商主图" })).toBe("秋冬上新电商主图.png");
  expect(artworkDownloadFilename({ artwork_id: "hero_1", title: '主图/测试:"V1"' })).toBe("主图 测试 V1.png");
  expect(artworkDownloadFilename({ artwork_id: "hero_1", title: "   ...  " })).toBe("hero_1.png");
});
