import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectSetupBar } from "@/features/project-setup/components/ProjectSetupBar";
import { ProjectSetupDrawer } from "@/features/project-setup/components/ProjectSetupDrawer";
import { createSetupDraft, legacyReferenceCount, setupValues, type SetupValues } from "@/lib/domain/setup";
import type { AssetVersion } from "@/lib/api";
import type { useProjectSetup } from "@/features/project-setup/hooks/useProjectSetup";

afterEach(cleanup);

function makeSetup(
  overrides: Partial<SetupValues> = {},
  extra: Partial<ReturnType<typeof useProjectSetup>> = {},
): ReturnType<typeof useProjectSetup> {
  const values = { ...createSetupDraft().values, ...overrides };
  return {
    values,
    saved: setupValues(),
    hasSaved: false,
    pending: null,
    dirty: false,
    busy: false,
    status: "",
    storageWarning: "",
    conflict: false,
    update: vi.fn(),
    save: vi.fn(async () => {}),
    upload: vi.fn(async () => {}),
    loadLatest: vi.fn(async () => {}),
    ...extra,
  };
}

describe("ProjectSetupBar", () => {
  it("shows style references and a read-only historical fallback without claiming zero product images", () => {
    const { rerender } = render(
      <ProjectSetupBar
        saved={{
          ...createSetupDraft().values,
          style_reference_ids: ["style_1", "style_2"],
        }}
        hasSaved
        open={false}
        onToggle={() => {}}
      />,
    );

    expect(screen.getByText("风格参考 ×2")).toBeTruthy();
    expect(screen.getByText("商品原图 ×0")).toBeTruthy();

    rerender(
      <ProjectSetupBar
        saved={setupValues()}
        hasSaved={false}
        historicalReferenceCount={3}
        open={false}
        onToggle={() => {}}
      />,
    );
    expect(screen.getByText("历史参考图 ×3")).toBeTruthy();
    expect(screen.queryByText("商品原图 ×0")).toBeNull();

    rerender(
      <ProjectSetupBar
        saved={setupValues()}
        hasSaved={false}
        open={false}
        onToggle={() => {}}
      />,
    );
    expect(screen.getByText("参考图未设定")).toBeTruthy();
  });

  it("counts only normalized legacy references for the display fallback", () => {
    const versions = [
      { asset_version_id: "original", role: "reference" },
      { asset_version_id: "normalized_1", role: "normalized_reference" },
      { asset_version_id: "normalized_2", role: "normalized_reference" },
      { asset_version_id: "generated", role: "generated" },
    ] as AssetVersion[];

    expect(legacyReferenceCount(versions)).toBe(2);
  });

  it("shows unsaved draft status and quick save when closed with dirty changes", () => {
    const onSave = vi.fn();
    const { rerender } = render(
      <ProjectSetupBar
        saved={setupValues()}
        hasSaved={false}
        open={false}
        dirty
        onSave={onSave}
        onToggle={() => {}}
      />,
    );

    expect(screen.getByText("有未保存修改")).toBeTruthy();
    const saveButton = screen.getByRole("button", { name: "保存设定" });
    fireEvent.click(saveButton);
    expect(onSave).toHaveBeenCalledOnce();

    rerender(
      <ProjectSetupBar
        saved={setupValues()}
        hasSaved={false}
        open
        dirty
        onSave={onSave}
        onToggle={() => {}}
      />,
    );
    expect(screen.getByText("有未保存修改")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "保存设定" })).toBeNull();
  });

  it("shows pending confirmation state and retry action when a save is pending", () => {
    const onSave = vi.fn();
    render(
      <ProjectSetupBar
        saved={setupValues()}
        hasSaved
        open={false}
        pending
        onSave={onSave}
        onToggle={() => {}}
      />,
    );

    expect(screen.getByText("保存待确认")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "核验并重试保存" }));
    expect(onSave).toHaveBeenCalledOnce();
  });
});

describe("ProjectSetupDrawer", () => {
  it("provides concrete placeholders for all project fact textareas", () => {
    render(
      <ProjectSetupDrawer
        projectId="project_a"
        setup={makeSetup()}
        readonly={false}
        onClose={() => {}}
      />,
    );

    expect(screen.getByLabelText("默认视觉提示词")).toHaveProperty(
      "placeholder",
      "填写跨轮次复用的视觉基调、光影氛围与构图规范，例如：极简棚拍、柔和侧光、保留商品真实材质与细节",
    );
    expect(screen.getByLabelText("品牌禁忌")).toHaveProperty(
      "placeholder",
      "填写必须遵守的品牌规范与禁用项，例如：禁止改动商品结构与包装标识，禁用医疗功效及极限词",
    );
    expect(screen.getByLabelText("已核实的商品卖点")).toHaveProperty(
      "placeholder",
      "仅填写已确认的商品规格、材质、成分及适用场景；未确认信息请留空",
    );
  });

  it("keeps existing person references visible and removable under none/hands_only mode without allowing new uploads", () => {
    const update = vi.fn();
    const setup = makeSetup(
      {
        default_person_mode: "none",
        person_reference_ids: ["person_v1"],
      },
      { update },
    );

    render(
      <ProjectSetupDrawer
        projectId="project_a"
        setup={setup}
        readonly={false}
        onClose={() => {}}
      />,
    );

    expect(screen.getByText(/当前人物模式不会使用人物参考照/)).toBeTruthy();
    expect(screen.getByAltText("人物照 1")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /上传人物照/ })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "移除人物照 1" }));
    expect(update).toHaveBeenCalledWith({ person_reference_ids: [] });
  });
});
