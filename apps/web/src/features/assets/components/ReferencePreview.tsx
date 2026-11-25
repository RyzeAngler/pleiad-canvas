import { useEffect, useRef } from "react";
import { DownloadSimple, X } from "@phosphor-icons/react";
import { type AssetVersion } from "../../../shared/api/index";
import { contentUrl } from "../api";

export function ReferencePreview({
  projectId,
  version,
  versions,
  attached,
  locked,
  onClose,
  onReference,
}: {
  projectId: string;
  version: AssetVersion;
  versions: AssetVersion[];
  attached: boolean;
  locked: boolean;
  onClose: () => void;
  onReference: (id: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  const original =
    versions.find(
      (v) =>
        v.asset_version_id === version.parent_version_id &&
        v.role === "reference",
    ) ?? version;
  function close() {
    dialog.current?.close();
    onClose();
  }
  return (
    <dialog
      ref={dialog}
      className="reference-preview"
      aria-labelledby="reference-preview-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="reference-preview-content">
        <header>
          <h2 id="reference-preview-title">参考图</h2>
          <small>
            {version.width} × {version.height}
          </small>
          <span className="spacer" />
          <button autoFocus aria-label="关闭参考图预览" onClick={close}>
            <X size={18} />
          </button>
        </header>
        <img
          src={contentUrl(projectId, version.asset_version_id)}
          alt="上传的参考图"
        />
        <footer>
          <a href={contentUrl(projectId, original.asset_version_id)} download>
            <DownloadSimple size={15} />
            下载原图
          </a>
          <button
            disabled={locked || attached}
            onClick={() => {
              // Release modal focus before returning to the conversation input.
              dialog.current?.close();
              onReference(version.asset_version_id);
              onClose();
            }}
          >
            {attached ? "已在输入框" : "引用到对话"}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
