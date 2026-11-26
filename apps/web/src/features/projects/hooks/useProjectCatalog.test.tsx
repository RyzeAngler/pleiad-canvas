import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApiError, read, write, type Project } from "../../../shared/api/index";
import { useProjectCatalog } from "./useProjectCatalog";

vi.mock("../../../shared/api/index", async (original) => ({ ...await original<object>(), read: vi.fn(), write: vi.fn() }));
const project: Project = { project_id: "p", title: "旧名称", main_session_id: "s", revision: 3, chat_sequence: 0 };
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(read).mockResolvedValue({ items: [project], next_cursor: null });
  vi.mocked(write).mockResolvedValue({ command_id: "id", duplicate: false, event_sequence: 1, result: {} });
});
afterEach(cleanup);
it("paginates and sorts the catalog latest first", async () => {
  vi.mocked(read).mockResolvedValueOnce({ items: [{ ...project, project_id: "old", created_at: "2026-01-01" }], next_cursor: "next page" })
    .mockResolvedValueOnce({ items: [{ ...project, project_id: "new", created_at: "2026-11-26" }], next_cursor: null });
  const { result } = renderHook(useProjectCatalog);
  await waitFor(() => expect(result.current.projectsLoaded).toBe(true));
  expect(result.current.projects.map((item) => item.project_id)).toEqual(["new", "old"]);
  expect(read).toHaveBeenCalledWith("/projects?cursor=next%20page");
});
it("renames with PATCH command identity and expected revision then refreshes", async () => {
  const { result } = renderHook(useProjectCatalog);
  await waitFor(() => expect(result.current.projectsLoaded).toBe(true));
  await act(() => result.current.renameProject(project, " 新名称 "));
  expect(write).toHaveBeenCalledWith({ path: "/projects/p", body: {
    command_id: expect.any(String), expected_revision: 3, title: "新名称", archived: false, method: "PATCH",
  } });
  expect(read).toHaveBeenCalledTimes(2);
});
it("reuses unknown rename commands and blocks changed payloads", async () => {
  const { result } = renderHook(useProjectCatalog);
  await waitFor(() => expect(result.current.projectsLoaded).toBe(true));
  vi.mocked(write).mockRejectedValueOnce(new Error("lost"));
  await expect(result.current.renameProject(project, "新名称")).rejects.toThrow("lost");
  await expect(result.current.renameProject(project, "另一个名称")).rejects.toThrow("上次改名结果尚未确认");
  await act(() => result.current.renameProject(project, "新名称"));
  expect(vi.mocked(write).mock.calls[0]).toEqual(vi.mocked(write).mock.calls[1]);
});
it("refreshes after 409 revision_conflict and lets a confirmed retry use a fresh revision", async () => {
  const { result } = renderHook(useProjectCatalog);
  await waitFor(() => expect(result.current.projectsLoaded).toBe(true));
  vi.mocked(write).mockRejectedValueOnce(new ApiError(409, "conflict", "revision_conflict"));
  vi.mocked(read).mockResolvedValue({ items: [{ ...project, revision: 4, title: "其他编辑者" }], next_cursor: null });
  await act(async () => { await expect(result.current.renameProject(project, "新名称")).rejects.toThrow("已刷新最新名称"); });
  expect(result.current.projects[0].title).toBe("其他编辑者");
  await act(() => result.current.renameProject(result.current.projects[0], "新名称"));
  expect(vi.mocked(write).mock.calls[1][0].body.expected_revision).toBe(4);
  expect(vi.mocked(write).mock.calls[0][0].body.command_id).not.toBe(vi.mocked(write).mock.calls[1][0].body.command_id);
});
it("rejects empty names without writing and reports directory errors", async () => {
  vi.mocked(read).mockRejectedValue(new Error("directory offline"));
  const { result } = renderHook(useProjectCatalog);
  await waitFor(() => expect(result.current.error).toContain("directory offline"));
  await expect(result.current.renameProject(project, " ")).rejects.toThrow("1–200");
  expect(write).not.toHaveBeenCalled();
});
