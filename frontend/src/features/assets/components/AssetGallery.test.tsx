import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { AssetVersion, Snapshot } from "@/lib/api";
import { AssetGallery } from "@/features/assets/components/AssetGallery";

afterEach(cleanup);

const current = {
  asset_version_id: "generated_1",
  asset_id: "asset_1",
  project_id: "project_1",
  parent_version_id: "normalized_1",
  content_hash: "a".repeat(64),
  mime: "image/png",
  width: 1200,
  height: 1600,
  role: "generated",
  availability: "ready",
  provenance: {},
} as AssetVersion;

const reference = {
  ...current,
  asset_version_id: "normalized_1",
  parent_version_id: "original_1",
  role: "normalized_reference",
} as AssetVersion;

it("labels the comparison source and current selection while both images load", () => {
  const snapshot = {
    asset_versions: [reference, current],
    annotation_sets: [],
    selections: [],
  } as unknown as Snapshot;

  render(
    <MemoryRouter>
      <AssetGallery
        projectId="project_1"
        versions={[current]}
        snapshot={snapshot}
        locked={false}
        execute={vi.fn(async () => true)}
        onReference={vi.fn()}
        title="生成作品"
      />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole("button", { name: "对比" }));
  expect(screen.getByText("对比参考 · 参考图")).toBeTruthy();
  expect(screen.getByText("当前选中 · V1")).toBeTruthy();
  expect(screen.getByText("正在加载对比图片")).toBeTruthy();
  expect(screen.getByText("正在加载当前图片")).toBeTruthy();

  fireEvent.load(screen.getByAltText("左侧参考图"));
  fireEvent.load(screen.getByAltText("右侧V1"));
  expect(screen.queryByText("正在加载对比图片")).toBeNull();
  expect(screen.queryByText("正在加载当前图片")).toBeNull();
});
