import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useUndoHistory } from "@/hooks/useUndoHistory";

describe("useUndoHistory", () => {
  it("coalesces rapid typing with the same key into one undo step", () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() =>
        useUndoHistory("a", { coalesceMs: 400 }),
      );
      act(() => result.current.commit("ab", "text"));
      act(() => {
        vi.advanceTimersByTime(100);
        result.current.commit("abc", "text");
      });
      expect(result.current.present).toBe("abc");
      act(() => result.current.undo());
      expect(result.current.present).toBe("a");
      expect(result.current.canUndo).toBe(false);

      act(() => result.current.redo());
      expect(result.current.present).toBe("abc");
    } finally {
      vi.useRealTimers();
    }
  });

  it("creates separate undo steps after the coalesce window elapses", () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() =>
        useUndoHistory("first", { coalesceMs: 400 }),
      );
      act(() => result.current.commit("second", "text"));
      act(() => {
        vi.advanceTimersByTime(500);
        result.current.commit("third", "text");
      });
      act(() => result.current.undo());
      expect(result.current.present).toBe("second");
      act(() => result.current.undo());
      expect(result.current.present).toBe("first");
    } finally {
      vi.useRealTimers();
    }
  });
});
