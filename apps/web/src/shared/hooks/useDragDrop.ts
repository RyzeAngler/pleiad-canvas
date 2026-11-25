import { useRef, useState, type DragEvent } from "react";

/**
 * Tracks file drag-over state reliably across nested child elements
 * using a balanced enter/leave depth counter.
 */
export function useDragDrop(
  disabled: boolean,
  onFiles: (files: FileList) => void,
) {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);

  function hasFiles(event: DragEvent) {
    const types = event.dataTransfer?.types;
    return !types || types.includes("Files");
  }

  return {
    dragging: !disabled && dragging,
    dragProps: {
      onDragEnter(event: DragEvent) {
        if (disabled || !hasFiles(event)) return;
        event.preventDefault();
        depth.current += 1;
        setDragging(true);
      },
      onDragOver(event: DragEvent) {
        if (disabled || !hasFiles(event)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      },
      onDragLeave(event: DragEvent) {
        if (disabled || !hasFiles(event)) return;
        event.preventDefault();
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setDragging(false);
      },
      onDrop(event: DragEvent) {
        event.preventDefault();
        depth.current = 0;
        setDragging(false);
        if (!disabled && event.dataTransfer?.files?.length) {
          onFiles(event.dataTransfer.files);
        }
      },
    },
  };
}
