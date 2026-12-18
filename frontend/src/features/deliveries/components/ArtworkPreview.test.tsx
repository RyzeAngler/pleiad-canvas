import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Artwork, Delivery } from "@/lib/domain/delivery";
import { ArtworkPreview } from "@/features/deliveries/components/ArtworkPreview";

const artwork: Artwork = {
  artwork_id: "artwork_1",
  title: "商品主图",
  asset_version_id: "version_1",
  layers: [
    {
      layer_id: "title_1",
      kind: "title",
      text: "秋冬上新",
      x: 0.1,
      y: 0.2,
      width: 0.3,
      height: 0.2,
      font_size: 64,
      font_family: "sans",
      color: "#ffffff",
      align: "left",
    },
  ],
};

const delivery: Delivery = {
  delivery_id: "delivery_1",
  execution_id: "execution_1",
  title: "交付",
  revision: 2,
  publication_text: "正文",
  publication_format: "plain",
  artworks: [artwork],
};

beforeEach(() => {
  vi.stubGlobal("PointerEvent", MouseEvent);
  Element.prototype.setPointerCapture = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function view(onMoveLayer = vi.fn()) {
  return render(
    <ArtworkPreview
      projectId="project_1"
      delivery={delivery}
      artwork={artwork}
      modified={false}
      interactive={{
        activeLayerId: "title_1",
        locked: false,
        onSelectLayer: vi.fn(),
        onMoveLayer,
      }}
    />,
  );
}

it("keeps guides unavailable until the real preview image has loaded", () => {
  const rendered = view();
  const preview = rendered.container.querySelector(".artwork-preview")!;
  const image = screen.getByAltText("商品主图");

  expect(preview.getAttribute("data-image-state")).toBe("loading");
  expect(preview.getAttribute("aria-busy")).toBe("true");
  expect(screen.getByText("正在加载作品预览")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "画布图层：标题" })).toBeNull();

  fireEvent.load(image);
  expect(preview.getAttribute("data-image-state")).toBe("loaded");
  expect(preview.getAttribute("aria-busy")).toBe("false");
  expect(screen.queryByText("正在加载作品预览")).toBeNull();
  expect(screen.getByRole("button", { name: "画布图层：标题" })).toBeTruthy();
});

describe.each([
  ["1:1", 300, 300],
  ["3:4", 300, 400],
  ["16:9", 320, 180],
])("%s artwork stage", (_ratio, width, height) => {
  it("normalizes drag movement against the rendered image bounds", () => {
    const onMoveLayer = vi.fn();
    const rendered = view(onMoveLayer);
    fireEvent.load(screen.getByAltText("商品主图"));
    const stage = rendered.container.querySelector(".artwork-stage")!;
    vi.spyOn(stage, "getBoundingClientRect").mockReturnValue({
      left: 0,
      top: 0,
      width,
      height,
    } as DOMRect);
    const layer = screen.getByRole("button", { name: "画布图层：标题" });

    fireEvent.pointerDown(layer, {
      button: 0,
      pointerId: 1,
      clientX: 40,
      clientY: 40,
    });
    fireEvent.pointerMove(layer, {
      pointerId: 1,
      clientX: 40 + width * 0.1,
      clientY: 40 + height * 0.1,
    });
    fireEvent.pointerUp(layer, { pointerId: 1 });

    expect(onMoveLayer).toHaveBeenCalledWith("title_1", 0.2, 0.3);
  });
});
