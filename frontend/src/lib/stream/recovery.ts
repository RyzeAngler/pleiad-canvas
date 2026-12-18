import { ApiError } from "@/lib/api/client";

export function canRetryRead(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status >= 500 || [408, 429].includes(error.status);
}

/** One cancellable recovery timer, with exponential delay capped at eight seconds. */
export function createReadRecovery(retry: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  let cancelled = false;
  function clear() {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }
  return {
    schedule() {
      if (cancelled || timer !== undefined) return;
      const delay = Math.min(500 * 2 ** attempt, 8000);
      attempt = Math.min(attempt + 1, 4);
      timer = setTimeout(() => { timer = undefined; if (!cancelled) retry(); }, delay);
    },
    reset() { clear(); attempt = 0; },
    cancel() { cancelled = true; clear(); },
  };
}
