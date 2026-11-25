import { LockSimple, Plus, X } from "@phosphor-icons/react";
import { useRef } from "react";
import { contentUrl } from "../../assets/api";
import { useDragDrop } from "../../../shared/hooks/useDragDrop";
import { REFERENCE_LIMITS, type SetupReference } from "../model/setup";

const uploadLabels = {
  product: "上传商品原图",
  person: "上传人物照",
  style: "上传风格参考图",
};

export function ReferenceSlots({
  projectId, kind, ids, disabled, allowUpload = true, onUpload, onRemove,
}: {
  projectId: string;
  kind: SetupReference;
  ids: string[];
  disabled: boolean;
  allowUpload?: boolean;
  onUpload: (files: FileList | File[]) => void;
  onRemove: (id: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const canAdd = allowUpload && !disabled && ids.length < REFERENCE_LIMITS[kind];
  const { dragging, dragProps } = useDragDrop(!canAdd, onUpload);
  return (
    <div className={`setup-slot-grid setup-slot-grid-${kind}`}>
      {ids.map((id, index) => (
        <div className="setup-slot-image" key={id}>
          <img src={contentUrl(projectId, id)} alt={`${uploadLabels[kind].slice(2)} ${index + 1}`} />
          {kind === "product" && <span aria-hidden="true"><LockSimple size={14} weight="fill" /></span>}
          <button type="button" aria-label={`移除${uploadLabels[kind].slice(2)} ${index + 1}`}
            className="icon-button" disabled={disabled} onClick={() => onRemove(id)}><X size={15} /></button>
        </div>
      ))}
      {allowUpload && ids.length < REFERENCE_LIMITS[kind] && (
        <button type="button" className={`setup-upload-slot${dragging ? " is-dragging" : ""}`}
          disabled={disabled} {...dragProps} onClick={() => input.current?.click()}>
          <Plus size={19} /> {uploadLabels[kind]}
        </button>
      )}
      {allowUpload && (
        <input ref={input} className="sr-only" type="file" tabIndex={-1}
          aria-label={`选择${uploadLabels[kind].slice(2)}`} accept="image/png,image/jpeg,image/webp"
          multiple disabled={!canAdd} onChange={(event) => {
            if (event.currentTarget.files?.length) onUpload(event.currentTarget.files);
            event.currentTarget.value = "";
          }} />
      )}
    </div>
  );
}
