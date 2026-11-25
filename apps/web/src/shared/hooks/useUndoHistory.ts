import { useCallback, useRef, useState } from "react";

export interface UndoHistoryOptions {
  /** Maximum number of past snapshots to retain. */
  limit?: number;
  /** Coalesce rapid consecutive changes sharing the same coalesceKey within this window (ms). */
  coalesceMs?: number;
}

/**
 * Reusable undo/redo state manager with optional time-window coalescing
 * so continuous typing does not flood the history stack one character at a time.
 */
export function useUndoHistory<T>(
  initial: T | (() => T),
  options: UndoHistoryOptions = {},
) {
  const { limit = 50, coalesceMs = 450 } = options;
  const [present, setPresent] = useState<T>(initial);
  const [past, setPast] = useState<T[]>([]);
  const [future, setFuture] = useState<T[]>([]);
  const presentRef = useRef<T>(present);
  presentRef.current = present;

  const lastCommit = useRef<{ key: string | null; at: number }>({
    key: null,
    at: 0,
  });

  const commit = useCallback(
    (next: T, coalesceKey?: string) => {
      const now = Date.now();
      const current = presentRef.current;
      const shouldCoalesce =
        coalesceKey !== undefined &&
        lastCommit.current.key === coalesceKey &&
        now - lastCommit.current.at <= coalesceMs;

      if (!shouldCoalesce) {
        setPast((items) => [...items.slice(-(limit - 1)), current]);
      }
      setFuture([]);
      presentRef.current = next;
      setPresent(next);
      lastCommit.current = { key: coalesceKey ?? null, at: now };
    },
    [coalesceMs, limit],
  );

  const replace = useCallback((next: T | ((current: T) => T)) => {
    setPresent((current) => {
      const resolved =
        typeof next === "function" ? (next as (value: T) => T)(current) : next;
      presentRef.current = resolved;
      return resolved;
    });
  }, []);

  const reset = useCallback((next: T) => {
    presentRef.current = next;
    setPresent(next);
    setPast([]);
    setFuture([]);
    lastCommit.current = { key: null, at: 0 };
  }, []);

  const breakCoalesce = useCallback(() => {
    lastCommit.current = { key: null, at: 0 };
  }, []);

  const undo = useCallback((preserve?: (restored: T, current: T) => T) => {
    lastCommit.current = { key: null, at: 0 };
    setPast((items) => {
      if (!items.length) return items;
      const current = presentRef.current;
      const previous = items[items.length - 1];
      const next = preserve ? preserve(previous, current) : previous;
      setFuture((f) => [current, ...f]);
      presentRef.current = next;
      setPresent(next);
      return items.slice(0, -1);
    });
  }, []);

  const redo = useCallback((preserve?: (restored: T, current: T) => T) => {
    lastCommit.current = { key: null, at: 0 };
    setFuture((items) => {
      if (!items.length) return items;
      const current = presentRef.current;
      const restored = items[0];
      const next = preserve ? preserve(restored, current) : restored;
      setPast((p) => [...p, current]);
      presentRef.current = next;
      setPresent(next);
      return items.slice(1);
    });
  }, []);

  return {
    present,
    presentRef,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    commit,
    replace,
    reset,
    breakCoalesce,
    undo,
    redo,
  };
}
