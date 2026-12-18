import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useModelSettingsStream } from "@/features/model-settings/hooks/useModelSettingsStream";
import { FakeEventSource } from "@/lib/stream/testing/fake-event-source";
import type { ModelSnapshot } from "@/features/model-settings/api";

const next: ModelSnapshot = { configuration_sequence: 12, roles: ["text", "vision", "image"].map((role) => ({role: role as "text" | "vision" | "image", revision: 1, draft: null, active: null, tests: []})) };
beforeEach(() => { vi.useFakeTimers(); FakeEventSource.sources = []; vi.stubGlobal("EventSource", FakeEventSource); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("retries a failed model resync read before replacing the expired cursor", async () => {
  const reload = vi.fn<(signal?: AbortSignal) => Promise<ModelSnapshot>>()
    .mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(next);
  const report = vi.fn();
  const apply = vi.fn((value: ModelSnapshot) => value);
  renderHook(() => useModelSettingsStream(1, apply, reload, report));
  const first = FakeEventSource.sources[0];
  await act(async () => { first.emit("resync", {}); });
  expect(first.close).toHaveBeenCalledOnce();
  expect(report).toHaveBeenLastCalledWith("offline");
  expect(FakeEventSource.sources).toHaveLength(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(499); });
  expect(reload).toHaveBeenCalledTimes(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(reload).toHaveBeenCalledTimes(2);
  expect(FakeEventSource.sources.at(-1)?.url).toBe("/api/v1/model-settings/events?after_sequence=12");
  expect(report).toHaveBeenLastCalledWith("");
  act(() => FakeEventSource.sources.at(-1)?.emit("model-settings.changed", next));
  expect(apply).toHaveBeenCalledWith(next);
});

it("cancels a pending model stream recovery on unmount", async () => {
  const reload = vi.fn<(signal?: AbortSignal) => Promise<ModelSnapshot>>().mockRejectedValue(new TypeError("offline"));
  const report = vi.fn();
  const apply = (value: ModelSnapshot) => value;
  const hook = renderHook(() => useModelSettingsStream(1, apply, reload, report));
  await act(async () => { FakeEventSource.sources[0].emit("resync", {}); });
  const signal = reload.mock.calls[0][0];
  hook.unmount();
  expect(signal?.aborted).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect(reload).toHaveBeenCalledTimes(1);
  expect(FakeEventSource.sources).toHaveLength(1);
});
