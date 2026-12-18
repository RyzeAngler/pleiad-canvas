import { afterEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/client";
import { canRetryRead, createReadRecovery } from "@/lib/stream/recovery";
afterEach(() => vi.useRealTimers());
it("caps read recovery at eight seconds and resets the delay after success", async () => {
  vi.useFakeTimers();
  const retry = vi.fn(() => recovery.schedule());
  const recovery = createReadRecovery(retry);
  recovery.schedule(); recovery.schedule();
  for (const delay of [500, 1000, 2000, 4000, 8000, 8000]) {
    const calls = retry.mock.calls.length;
    await vi.advanceTimersByTimeAsync(delay - 1);
    expect(retry).toHaveBeenCalledTimes(calls);
    await vi.advanceTimersByTimeAsync(1);
    expect(retry).toHaveBeenCalledTimes(calls + 1);
  }
  recovery.reset();
  const calls = retry.mock.calls.length;
  recovery.schedule();
  await vi.advanceTimersByTimeAsync(500);
  expect(retry).toHaveBeenCalledTimes(calls + 1);
  recovery.cancel(); recovery.schedule();
  await vi.advanceTimersByTimeAsync(30_000);
  expect(retry).toHaveBeenCalledTimes(calls + 1);
});
it("only retries transient HTTP failures", () => {
  expect(canRetryRead(new TypeError("offline"))).toBe(true);
  for (const status of [408, 429, 500, 503]) expect(canRetryRead(new ApiError(status, "temporary", "try later"))).toBe(true);
  for (const status of [400, 401, 403, 404]) expect(canRetryRead(new ApiError(status, "rejected", "stop"))).toBe(false);
});
