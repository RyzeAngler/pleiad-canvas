import { useEffect, useRef, useState } from "react";
import type { SetupReference } from "../../project-setup/model/setup";

export function useLaunchpadDrop(onAdd: (files: File[], role: SetupReference) => void, busy: boolean) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  useEffect(() => {
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    function enter(event: DragEvent) {
      if (!hasFiles(event)) return;
      event.preventDefault(); depth.current += 1;
      if (!busy) setDragging(true);
    }
    function over(event: DragEvent) { if (hasFiles(event)) event.preventDefault(); }
    function leave(event: DragEvent) {
      if (!hasFiles(event)) return;
      const outside = event.relatedTarget === null && (
        event.clientX <= 0 || event.clientY <= 0 || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight
      );
      depth.current = outside ? 0 : Math.max(0, depth.current - 1);
      if (!depth.current) setDragging(false);
    }
    function drop(event: DragEvent) {
      if (!hasFiles(event)) return;
      event.preventDefault(); depth.current = 0; setDragging(false);
    }
    function escape(event: KeyboardEvent) { if (event.key === "Escape") { depth.current = 0; setDragging(false); } }
    document.addEventListener("dragenter", enter);
    document.addEventListener("dragover", over);
    document.addEventListener("dragleave", leave);
    document.addEventListener("drop", drop);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("dragenter", enter); document.removeEventListener("dragover", over);
      document.removeEventListener("dragleave", leave); document.removeEventListener("drop", drop);
      document.removeEventListener("keydown", escape);
    };
  }, [busy]);
  return { dragging, cancel: () => { depth.current = 0; setDragging(false); }, drop: (files: File[], role: SetupReference) => {
    depth.current = 0; setDragging(false); if (!busy) onAdd(files, role);
  } };
}
