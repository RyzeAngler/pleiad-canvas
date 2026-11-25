import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectSetupBar } from "./ProjectSetupBar";
import { ProjectSetupDrawer } from "./ProjectSetupDrawer";
import { createSetupDraft, setupValues, type SetupValues } from "../model/setup";
import type { useProjectSetup } from "../hooks/useProjectSetup";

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
