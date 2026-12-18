import { createRef } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { Project } from "@/lib/api";
import { ProjectTitleEditor } from "@/features/projects/components/ProjectTitleEditor";
import { ProjectSwitcherDrawer } from "@/features/projects/components/ProjectSwitcherDrawer";

const project: Project = { project_id: "p", title: "商品上新", revision: 1, main_session_id: "s", chat_sequence: 0, created_at: "2026-11-26" };
afterEach(cleanup);
it("submits inline rename on Enter once and displays saved status", async () => {
  const rename = vi.fn().mockResolvedValue(undefined);
  render(<ProjectTitleEditor project={project} onRename={rename} />);
  fireEvent.click(screen.getByRole("button", { name: "重命名项目：商品上新" }));
  const editor = screen.getByLabelText("项目名称");
  fireEvent.change(editor, { target: { value: "新名称" } });
  fireEvent.keyDown(editor, { key: "Enter" }); fireEvent.blur(editor);
  await screen.findByText("已保存");
  expect(rename).toHaveBeenCalledExactlyOnceWith(project, "新名称");
});
it("submits on blur but cancels on Escape without a write", async () => {
  const rename = vi.fn().mockResolvedValue(undefined);
  render(<ProjectTitleEditor project={project} onRename={rename} />);
  fireEvent.click(screen.getByRole("button"));
  fireEvent.change(screen.getByLabelText("项目名称"), { target: { value: "取消内容" } });
  fireEvent.keyDown(screen.getByLabelText("项目名称"), { key: "Escape" });
  expect(rename).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button"));
  expect((screen.getByLabelText("项目名称") as HTMLInputElement).value).toBe(project.title);
  fireEvent.change(screen.getByLabelText("项目名称"), { target: { value: "失焦保存" } });
  fireEvent.blur(screen.getByLabelText("项目名称"));
  await waitFor(() => expect(rename).toHaveBeenCalledWith(project, "失焦保存"));
});
it("blocks blank values and composition Enter and retains retryable conflict feedback", async () => {
  const rename = vi.fn().mockRejectedValue(new Error("已刷新最新名称"));
  render(<ProjectTitleEditor project={project} onRename={rename} />);
  fireEvent.click(screen.getByRole("button"));
  const editor = screen.getByLabelText("项目名称");
  fireEvent.change(editor, { target: { value: " " } }); fireEvent.keyDown(editor, { key: "Enter" });
  expect(screen.getByText("项目名不能为空")).toBeTruthy();
  fireEvent.change(editor, { target: { value: "新名" } }); fireEvent.compositionStart(editor);
  fireEvent.keyDown(editor, { key: "Enter", isComposing: true });
  expect(rename).not.toHaveBeenCalled();
  fireEvent.compositionEnd(editor); fireEvent.keyDown(editor, { key: "Enter" });
  await screen.findByText("已刷新最新名称");
  expect(screen.getByLabelText("项目名称")).toBeTruthy();
});
it("shows latest first dates current highlight and closes before new creation", () => {
  const ref = createRef<HTMLDialogElement>(); const onNew = vi.fn();
  render(<MemoryRouter><ProjectSwitcherDrawer dialogRef={ref} projects={[
    { ...project, project_id: "old", title: "旧项目", created_at: "2026-11-01" }, project,
  ]} currentId="p" onNew={onNew} /></MemoryRouter>);
  ref.current!.open = true;
  ref.current!.close = vi.fn(() => { ref.current!.open = false; });
  const links = within(ref.current!).getAllByRole("link");
  expect(links[0].textContent).toContain("11月26日");
  expect(links[0].getAttribute("aria-current")).toBe("page");
  fireEvent.click(screen.getByRole("button", { name: "新创作" }));
  expect(ref.current!.close).toHaveBeenCalledOnce(); expect(onNew).toHaveBeenCalledOnce();
});
