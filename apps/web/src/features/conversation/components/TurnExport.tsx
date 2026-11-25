import { useEffect, useRef, useState } from "react";
import { CaretDown, DownloadSimple, FileText } from "@phosphor-icons/react";
import {
  ApiError,
  write,
  type AgentTask,
  type Pending,
  type Snapshot,
} from "../../../shared/api/index";
import { contentUrl } from "../../assets/api";

export function TurnExport({
  projectId,
  executionId,
  versions,
  tasks,
}: {
  projectId: string;
  executionId: string;
  versions: Snapshot["asset_versions"];
  tasks: AgentTask[];
}) {
  const [open, setOpen] = useState(false);
  const [selected, select] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [url, setUrl] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function onPointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  function setSelected(value: string[]) {
    select(value);
    setUrl("");
  }

  const ids = selected ?? [
    ...versions.map((v) => v.asset_version_id),
    ...tasks.map((t) => t.task_id),
  ];

  async function download() {
    if (busy) return;
    setBusy(true);
    setError("");
    const operation = pending ?? {
      path: `/projects/${projectId}/exports`,
      body: {
        command_id: crypto.randomUUID(),
        execution_id: executionId,
        asset_version_ids: versions
          .filter((v) => ids.includes(v.asset_version_id))
          .map((v) => v.asset_version_id),
        task_ids: tasks
          .filter((t) => ids.includes(t.task_id))
          .map((t) => t.task_id),
      },
    };
    setPending(operation);
    try {
      const receipt = await write(operation);
      if (typeof receipt.result.download_url !== "string") {
        throw new Error("下载地址缺失");
      }
      setUrl(receipt.result.download_url);
      setPending(null);
      const anchor = document.createElement("a");
      anchor.href = receipt.result.download_url;
      anchor.download = "";
      anchor.click();
    } catch (e) {
      if (e instanceof ApiError && e.status < 500) setPending(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="turn-export" ref={containerRef}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <DownloadSimple size={17} />
        打包下载本轮成果
        <CaretDown size={13} className={open ? "rotated" : ""} />
      </button>
      {open && (
        <div className="export-popover" role="dialog" aria-label="打包下载">
          <strong>选择本轮成果</strong>
          {versions.map((v, i) => (
            <label key={v.asset_version_id}>
              <input
                type="checkbox"
                checked={ids.includes(v.asset_version_id)}
                disabled={busy || !!pending}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...ids, v.asset_version_id]
                      : ids.filter((id) => id !== v.asset_version_id),
                  )
                }
              />
              <img src={contentUrl(projectId, v.asset_version_id)} alt="" />
              图片 {i + 1}
            </label>
          ))}
          {tasks.map((t) => (
            <label key={t.task_id}>
              <input
                type="checkbox"
                checked={ids.includes(t.task_id)}
                disabled={busy || !!pending}
                onChange={(e) =>
                  setSelected(
                    e.target.checked
                      ? [...ids, t.task_id]
                      : ids.filter((id) => id !== t.task_id),
                  )
                }
              />
              <FileText size={18} />
              {t.title}
            </label>
          ))}
          <button
            type="button"
            className="primary"
            disabled={busy || !ids.length}
            onClick={() => void download()}
          >
            {busy ? "正在打包" : pending ? "核验并重试原请求" : "生成下载包"}
          </button>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {url && (
            <a className="button" href={url} download>
              <DownloadSimple size={15} />
              下载 ZIP
            </a>
          )}
        </div>
      )}
    </div>
  );
}
