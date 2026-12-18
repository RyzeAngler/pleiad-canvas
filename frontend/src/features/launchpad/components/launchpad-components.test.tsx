import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptyLaunchpad } from "@/features/launchpad/model/launchpad-draft";
import { LaunchpadIntent } from "@/features/launchpad/components/LaunchpadIntent";
import { LaunchpadSetupPanel } from "@/features/launchpad/components/LaunchpadSetupPanel";
import { LaunchpadAssets } from "@/features/launchpad/components/LaunchpadAssets";
import { LaunchRecipes } from "@/features/launchpad/components/LaunchRecipes";
import { LaunchpadDropOverlay } from "@/features/launchpad/components/LaunchpadDropOverlay";
import { LAUNCH_RECIPES } from "@/features/launchpad/model/recipes";

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
});
afterEach(cleanup);
it("updates each intent control and toggles multi-channel membership without erasing settings", () => {
  function Harness() {
    const [state, setState] = useState(emptyLaunchpad);
    return <><LaunchpadIntent state={state} disabled={false} onChange={(patch) => setState((current) => ({ ...current, ...patch }))} /><output>{JSON.stringify(state)}</output></>;
  }
  render(<Harness />);
  fireEvent.change(screen.getByLabelText("人物模式"), { target: { value: "hands_only" } });
  fireEvent.click(screen.getByText("渠道：待选"));
  fireEvent.click(screen.getByLabelText("电商主图")); fireEvent.click(screen.getByLabelText("小红书封面"));
  fireEvent.change(screen.getByLabelText("画面比例"), { target: { value: "16:9" } });
  fireEvent.change(screen.getByLabelText("叠字偏好"), { target: { value: "clean_no_text" } });
  const value = JSON.parse(screen.getByRole("status").textContent!);
  expect(value).toMatchObject({ aspectRatio: "16:9", settings: { default_person_mode: "hands_only", default_channels: ["ecommerce_main", "xiaohongshu"], text_overlay_preference: "clean_no_text" } });
  fireEvent.click(screen.getByLabelText("电商主图"));
  expect(JSON.parse(screen.getByRole("status").textContent!).settings.default_channels).toEqual(["xiaohongshu"]);
});
it("keeps create-only disabled for an empty state and fills visual shortcut text", () => {
  const onChange = vi.fn(); const onCreateOnly = vi.fn();
  const view = render(<LaunchpadSetupPanel state={emptyLaunchpad()} disabled={false} busy={false} canCreateOnly={false} onChange={onChange} onCreateOnly={onCreateOnly} />);
  expect((screen.getByRole("button", { name: "仅创建并进入工作台" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "自然场景规范" }));
  expect(onChange.mock.calls[0][0].settings.default_prompt).toContain("保持真实物件比例与色彩还原");
  view.rerender(<LaunchpadSetupPanel state={emptyLaunchpad()} disabled={false} busy={false} canCreateOnly onChange={onChange} onCreateOnly={onCreateOnly} />);
  fireEvent.click(screen.getByRole("button", { name: "仅创建并进入工作台" })); expect(onCreateOnly).toHaveBeenCalledOnce();
});
it("marks the selected recipe and delegates the complete recipe without execution", () => {
  const onSelect = vi.fn(); render(<LaunchRecipes activeId="social" disabled={false} onSelect={onSelect} />);
  expect(screen.getByRole("button", { name: "小红书种草图文" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "新品全套上新" }));
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(LAUNCH_RECIPES[2]);
});
it("passes file input as product reference by default and clears the file input for reselection", () => {
  const onAdd = vi.fn(); render(<LaunchpadAssets assets={[]} busy={false} locked={false} onAdd={onAdd} onCycle={vi.fn()} onRemove={vi.fn()} />);
  const file = new File(["x"], "product.png", { type: "image/png" });
  const input = screen.getByLabelText("首页选择参考图片") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
  expect(onAdd).toHaveBeenCalledExactlyOnceWith([file], "product"); expect(input.value).toBe("");
});
it("opens a native modal and routes each drop slot to its exact role", () => {
  const onDrop = vi.fn(); const onCancel = vi.fn();
  render(<LaunchpadDropOverlay onCancel={onCancel} onDrop={onDrop} />);
  expect((screen.getByRole("dialog") as HTMLDialogElement).open).toBe(true);
  const file = new File(["x"], "reference.png", { type: "image/png" });
  for (const [label, role] of [["商品原图", "product"], ["风格 / 场景参考", "style"], ["人物 / 模特参考", "person"]]) {
    fireEvent.drop(screen.getByText(label), { dataTransfer: { files: [file] } });
    expect(onDrop).toHaveBeenLastCalledWith([file], role);
  }
  fireEvent(screen.getByRole("dialog"), new Event("cancel", { bubbles: false, cancelable: true })); expect(onCancel).toHaveBeenCalledOnce();
});
