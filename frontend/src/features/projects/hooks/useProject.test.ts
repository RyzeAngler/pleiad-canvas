import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useProject } from "@/features/projects/hooks/useProject";
import type { Snapshot } from "@/lib/api/types";
import { FakeEventSource } from "@/lib/stream/testing/fake-event-source";

const fetchMock = vi.fn();
function snapshot(sequence = 1): Snapshot {
  return {project: {project_id: "project_a", main_session_id: "main_a", title: "商品", revision: 1, chat_sequence: 0, archived_at: null}, event_sequence: sequence, messages: [], executions: [], asset_versions: [], product_revision: null};
}
const response = (sequence = 1) => new Response(JSON.stringify(snapshot(sequence)));
beforeEach(() => {
  vi.useFakeTimers();
  FakeEventSource.sources = [];
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("EventSource", FakeEventSource);
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("recovers an initial snapshot read after a transient failure", async () => {
  fetchMock.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(response(3));
  const hook = renderHook(() => useProject("project_a"));
  await act(async () => {});
  expect(hook.result.current.snapshot).toBeNull();
  expect(hook.result.current.error).toBe("offline");
  await act(async () => { await vi.advanceTimersByTimeAsync(499); });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(hook.result.current.snapshot?.event_sequence).toBe(3);
  expect(hook.result.current.error).toBe("");
  expect(FakeEventSource.sources[0].url).toBe("/api/v1/projects/project_a/events?after_sequence=3");
});

it("reopens a project stream after resync snapshot failures using bounded backoff", async () => {
  fetchMock.mockResolvedValueOnce(response()).mockRejectedValueOnce(new TypeError("offline"))
    .mockRejectedValueOnce(new TypeError("still offline")).mockResolvedValueOnce(response(9));
  const hook = renderHook(() => useProject("project_a"));
  await act(async () => {});
  const first = FakeEventSource.sources[0];
  await act(async () => { first.emit("resync", {}); });
  expect(first.close).toHaveBeenCalledOnce();
  expect(FakeEventSource.sources).toHaveLength(1);
  expect(hook.result.current.snapshot?.event_sequence).toBe(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(500); });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  expect(FakeEventSource.sources).toHaveLength(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(999); });
  expect(fetchMock).toHaveBeenCalledTimes(3);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(hook.result.current.snapshot?.event_sequence).toBe(9);
  expect(FakeEventSource.sources.at(-1)?.url).toBe("/api/v1/projects/project_a/events?after_sequence=9");
});

it("cancels scheduled project recovery when leaving the project", async () => {
  fetchMock.mockRejectedValue(new TypeError("offline"));
  const hook = renderHook(() => useProject("project_a"));
  await act(async () => {});
  const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;
  hook.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(FakeEventSource.sources).toHaveLength(0);
});
