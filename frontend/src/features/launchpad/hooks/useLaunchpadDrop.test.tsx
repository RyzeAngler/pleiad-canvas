import { act, cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useLaunchpadDrop } from "@/features/launchpad/hooks/useLaunchpadDrop";

afterEach(cleanup);
it("opens only for files and resets depth after cancel drop or leaving", () => {
  const onAdd = vi.fn(); const { result } = renderHook(() => useLaunchpadDrop(onAdd, false));
  fireEvent.dragEnter(document, { dataTransfer: { types: ["text/plain"] } }); expect(result.current.dragging).toBe(false);
  fireEvent.dragEnter(document, { dataTransfer: { types: ["Files"] } }); expect(result.current.dragging).toBe(true);
  fireEvent.dragEnter(document, { dataTransfer: { types: ["Files"] } });
  fireEvent.dragLeave(document, { dataTransfer: { types: ["Files"] }, relatedTarget: null, clientX: 100, clientY: 100 });
  expect(result.current.dragging).toBe(true);
  act(() => result.current.cancel()); expect(result.current.dragging).toBe(false);
  fireEvent.dragEnter(document, { dataTransfer: { types: ["Files"] } });
  const files = [new File(["x"], "a.png", { type: "image/png" })];
  act(() => result.current.drop(files, "person")); expect(onAdd).toHaveBeenCalledExactlyOnceWith(files, "person");
  fireEvent.dragEnter(document, { dataTransfer: { types: ["Files"] } });
  fireEvent.dragLeave(document, { dataTransfer: { types: ["Files"] }, relatedTarget: null });
  expect(result.current.dragging).toBe(false);
});
it("ignores busy uploads and unregisters listeners on unmount", () => {
  const onAdd = vi.fn(); const { result, unmount } = renderHook(() => useLaunchpadDrop(onAdd, true));
  fireEvent.dragEnter(document, { dataTransfer: { types: ["Files"] } }); expect(result.current.dragging).toBe(false);
  act(() => result.current.drop([], "style")); expect(onAdd).not.toHaveBeenCalled();
  const remove = vi.spyOn(document, "removeEventListener"); unmount();
  expect(remove.mock.calls.map((call) => call[0])).toEqual(expect.arrayContaining(["dragenter", "dragover", "dragleave", "drop", "keydown"]));
  remove.mockRestore();
});
