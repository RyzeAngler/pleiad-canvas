import type { ReactNode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectStreamContext } from "@/lib/stream/context";
import { createProjectStore } from "@/lib/stream/project-store";
import { useActivityTimeline } from "@/lib/stream/useActivityTimeline";
import { runEvent } from "@/lib/stream/testing/events";
import type { Snapshot } from "@/lib/api/types";
import type { RunEvent } from "@/lib/stream/contracts";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const target = {kind: "execution", id: "execution_a"} as const;
function page(events: RunEvent[], next_cursor: string, has_more = false) { return new Response(JSON.stringify({events, next_cursor, has_more}), {headers: {"content-type": "application/json"}}); }
function setup() {
  const store = createProjectStore("project_a");
  const wrapper = ({children}: {children: ReactNode}) => <ProjectStreamContext value={store}>{children}</ProjectStreamContext>;
  return {store, wrapper};
}
it("loads a bounded history beyond 200 events and merges live completion arriving first", async () => {
  const {store, wrapper} = setup();
  let release!: (response: Response) => void;
  const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; }))
    .mockResolvedValueOnce(page([runEvent(201, {kind: "message.text.delta", message_id: "answer", delta: "末尾"})], "tail"));
  vi.stubGlobal("fetch", fetcher);
  const {result} = renderHook(() => useActivityTimeline("project_a", target), {wrapper});
  act(() => store.dispatch(runEvent(202, {kind: "message.completed", message: {message_id: "answer", role: "assistant", content: "完整最终消息"}})));
  await act(async () => release(page(Array.from({length: 200}, (_, index) => runEvent(index + 1, {kind: "message.text.delta", message_id: "answer", delta: "片段"})), "first-page", true)));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.error).toBe("");
  expect(result.current.runs[0].events).toHaveLength(202);
  expect(store.getActivity(target).runs[0].items.find((item) => item.kind === "message")).toMatchObject({text: "完整最终消息", state: "completed"});
  expect(String(fetcher.mock.calls[1][0])).toContain("after_cursor=first-page");
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("keeps a stable subscription and does not refetch or rerender for another task", async () => {
  const {store, wrapper} = setup();
  const fetcher = vi.fn().mockResolvedValue(page([], "empty"));
  vi.stubGlobal("fetch", fetcher);
  let renders = 0;
  const {rerender} = renderHook(() => { renders++; return useActivityTimeline("project_a", {kind: "execution", id: "execution_a"}); }, {wrapper});
  await waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  await act(async () => {});
  const before = renders;
  act(() => store.dispatch(runEvent(1, {kind: "message.text.delta", message_id: "child", delta: "无关"}, "other")));
  expect(renders).toBe(before);
  rerender();
  expect(fetcher).toHaveBeenCalledOnce();
});
it("retains a loaded page across a transient failure and retries from its continuation", async () => {
  const {wrapper} = setup();
  const fetcher = vi.fn()
    .mockResolvedValueOnce(page([runEvent(1, {kind: "run.started"})], "saved", true))
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockResolvedValueOnce(page([runEvent(2, {kind: "run.completed"})], "done"));
  vi.stubGlobal("fetch", fetcher);
  const {result} = renderHook(() => useActivityTimeline("project_a", target), {wrapper});
  await waitFor(() => expect(result.current.error).toBe("offline"));
  expect(result.current.runs[0].events).toHaveLength(1);
  act(() => result.current.retry());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.error).toBe("");
  expect(result.current.runs[0].events).toHaveLength(2);
  expect(String(fetcher.mock.calls[2][0])).toContain("after_cursor=saved");
});
it("fills a new tail window after snapshot recovery without resetting existing history", async () => {
  const {store, wrapper} = setup();
  const fetcher = vi.fn().mockResolvedValueOnce(page([runEvent(1, {kind: "run.started"})], "old-tail"))
    .mockResolvedValueOnce(page([runEvent(2, {kind: "run.completed"})], "new-tail"));
  vi.stubGlobal("fetch", fetcher);
  const {result} = renderHook(() => useActivityTimeline("project_a", target), {wrapper});
  await waitFor(() => expect(result.current.loading).toBe(false));
  act(() => store.reconcile({project: {project_id: "project_a", main_session_id: "main", title: "测试", revision: 1, chat_sequence: 0}, event_sequence: 3, messages: [], executions: [], asset_versions: [], product_revision: null} as Snapshot));
  await waitFor(() => expect(result.current.runs[0].events).toHaveLength(2));
  expect(String(fetcher.mock.calls[1][0])).toContain("after_cursor=old-tail");
});
it("aborts a switched target and ignores its late response", async () => {
  const {store, wrapper} = setup();
  let release!: (response: Response) => void;
  const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>((resolve) => { release = resolve; }))
    .mockResolvedValueOnce(page([], "new-task"));
  vi.stubGlobal("fetch", fetcher);
  const {rerender, result} = renderHook(({id}) => useActivityTimeline("project_a", {kind: "task", id}), {initialProps: {id: "old"}, wrapper});
  rerender({id: "new"});
  expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => release(page([runEvent(1, {kind: "run.started"}, "old")], "old-task")));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.runs).toEqual([]);
  expect(store.getActivity({kind: "task", id: "old"}).runs).toEqual([]);
});
