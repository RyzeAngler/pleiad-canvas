import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowsHorizontal,
  ChatCircle,
  Check,
  DownloadSimple,
  Selection,
  X,
} from "@phosphor-icons/react";
import { z } from "zod";
import {
  noteSchema,
  type AnnotationRef,
  type AnnotationSet,
  type AssetSelection,
  type Note,
} from "@/lib/domain/annotations";
import { versionLabel } from "@/lib/domain/image-presentation";
import type { AssetVersion, Pending } from "@/lib/api";
import { contentUrl } from "@/lib/domain/assets";
import { draftKey, loadLocal } from "@/lib/storage/local";
import { useUndoHistory } from "@/hooks/useUndoHistory";
import { ProgressiveImage } from "@/features/assets/components/ProgressiveImage";

export function AssetEditor({
  projectId,
  assetId,
  versionId,
  versions,
  annotationSet,
  selection,
  locked,
  execute,
  onReference,
  onCompare,
}: {
  projectId: string;
  assetId: string;
  versionId: string;
  versions: AssetVersion[];
  annotationSet?: AnnotationSet;
  selection?: AssetSelection;
  locked: boolean;
  execute: (operation: Pending) => Promise<boolean>;
  onReference: (id: string, annotations?: AnnotationRef) => void;
  onCompare?: () => void;
}) {
  const version = versions.find((v) => v.asset_version_id === versionId)!;
  const history = useUndoHistory<Note[]>([], { limit: 50, coalesceMs: 450 });
  const notes = history.present;

  const [tool, setTool] = useState<"move" | "point" | "rectangle">("move");
  const [active, setActive] = useState<string | null>(null);
  const [warning, setWarning] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [revision, setRevision] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [added, setAdded] = useState(false);
  const [preview, setPreview] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const loadedDraft = useRef<string | null>(null);
  const draft = draftKey(projectId, `annotations:${versionId}`);

  useEffect(() => {
    if (loadedDraft.current === draft) return;
    loadedDraft.current = draft;
    try {
      const saved = loadLocal(
        draft,
        {
          notes: annotationSet?.notes ?? [],
          revision: annotationSet?.revision ?? 0,
          tool: "move" as const,
        },
        z.object({
          notes: z.array(noteSchema).max(100),
          revision: z.number().int().nonnegative(),
          tool: z.enum(["move", "point", "rectangle"]).default("move"),
        }),
      );
      history.reset(saved.notes);
      setRevision(saved.revision);
      setTool(saved.tool);
      setDirty(
        JSON.stringify(saved.notes) !==
          JSON.stringify(annotationSet?.notes ?? []),
      );
    } catch {
      history.reset(annotationSet?.notes ?? []);
      setRevision(annotationSet?.revision ?? 0);
      setWarning("批注仅保留在当前页面，请复制文字。");
    }
    setLoaded(true);
  }, [draft, annotationSet, history]);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(draft, JSON.stringify({ notes, revision, tool }));
    } catch {
      setWarning("批注仅保留在当前页面，请复制文字。");
    }
  }, [draft, notes, revision, tool, loaded]);

  function record(next: Note[], coalesceKey?: string) {
    if (next.length > 100) {
      setWarning("最多保存 100 条意见");
      return;
    }
    history.commit(next, coalesceKey);
    setDirty(true);
    setAdded(false);
  }

  function add(note: Note) {
    record([...notes, note]);
    setActive(note.note_id);
  }

  function position(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - box.left) / box.width)),
      y: Math.max(0, Math.min(1, (event.clientY - box.top) / box.height)),
    };
  }

  function mark(event: PointerEvent<HTMLDivElement>) {
    if (locked || tool === "move" || !start.current) return;
    const first = start.current;
    const end = position(event);
    start.current = null;
    setPreview(null);
    const width = Math.min(
      Math.abs(end.x - first.x),
      1 - Math.min(first.x, end.x),
    );
    const height = Math.min(
      Math.abs(end.y - first.y),
      1 - Math.min(first.y, end.y),
    );
    if (tool === "rectangle" && (width < 0.01 || height < 0.01)) return;
    add({
      note_id: crypto.randomUUID(),
      kind: tool,
      x: tool === "rectangle" ? Math.min(first.x, end.x) : end.x,
      y: tool === "rectangle" ? Math.min(first.y, end.y) : end.y,
      width: tool === "rectangle" ? width : null,
      height: tool === "rectangle" ? height : null,
      text: "",
    });
  }

  async function include() {
    if (notes.some((n) => !n.text.trim())) {
      setWarning("请填写每条修改意见");
      return;
    }
    setWarning("");
    let savedRevision = revision;
    if (dirty || revision === 0) {
      if (
        !(await execute({
          path: `/projects/${projectId}/asset-versions/${versionId}/annotations`,
          body: {
            command_id: crypto.randomUUID(),
            expected_revision: revision,
            notes,
          },
        }))
      )
        return;
      savedRevision += 1;
      setRevision(savedRevision);
      setDirty(false);
    }
    onReference(versionId, {
      asset_version_id: versionId,
      revision: savedRevision,
      count: notes.length,
    });
    setAdded(true);
  }

  const chosen = selection?.asset_version_id === versionId;
  const note = notes.find((n) => n.note_id === active);
  const conflict = annotationSet && annotationSet.revision !== revision;
  if (!version) return <p className="error">没有找到这张图片</p>;
  if (version.role !== "generated") return null;

  const popoverLeft = note
    ? note.x > 0.62
      ? Math.max(2, note.x * 100 - 44)
      : Math.min(60, Math.max(2, note.x * 100 + 4))
    : 2;
  const popoverTop = note
    ? note.y > 0.56
      ? Math.max(6, note.y * 100 - 42)
      : Math.min(48, Math.max(10, note.y * 100 + 6))
    : 10;

  return (
    <div className={`inline-editor ${tool !== "move" ? "annotating" : ""}`}>
      {conflict && (
        <div className="annotation-conflict">
          <p>已保存的意见有更新</p>
          <button
            type="button"
            disabled={locked}
            onClick={() => {
              history.reset(annotationSet.notes);
              setRevision(annotationSet.revision);
              setDirty(false);
              setWarning("");
            }}
          >
            载入已保存意见
          </button>
        </div>
      )}
      <div className="image-surface">
        <div
          className={`annotation-stage ${tool}`}
          role="group"
          tabIndex={tool === "point" && !locked ? 0 : -1}
          aria-label={
            tool === "point"
              ? "图片批注画布，按回车在中心添加批注"
              : "图片画布"
          }
          onKeyDown={(event) => {
            if (
              locked ||
              tool !== "point" ||
              event.target !== event.currentTarget ||
              !["Enter", " "].includes(event.key)
            )
              return;
            event.preventDefault();
            add({
              note_id: crypto.randomUUID(),
              kind: "point",
              x: 0.5,
              y: 0.5,
              width: null,
              height: null,
              text: "",
            });
          }}
          style={{
            width: `min(100%, ${(380 * version.width) / version.height}px)`,
            aspectRatio: `${version.width} / ${version.height}`,
          }}
          onPointerDown={(event) => {
            if (tool === "move" || locked || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            start.current = position(event);
          }}
          onPointerMove={(event) => {
            if (!start.current || tool !== "rectangle") return;
            const end = position(event);
            setPreview({
              x: Math.min(start.current.x, end.x),
              y: Math.min(start.current.y, end.y),
              width: Math.abs(end.x - start.current.x),
              height: Math.abs(end.y - start.current.y),
            });
          }}
          onPointerUp={mark}
          onPointerCancel={() => {
            start.current = null;
            setPreview(null);
          }}
        >
          <ProgressiveImage
            src={contentUrl(projectId, versionId)}
            alt="编辑中的商品图"
            draggable={false}
            loadingLabel="正在加载当前作品"
            errorLabel="当前作品加载失败"
          />
          {notes.map((item, i) => (
            <button
              type="button"
              key={item.note_id}
              className={`image-note ${item.kind} ${item.note_id === active ? "active" : ""}`}
              style={{
                left: `${item.x * 100}%`,
                top: `${item.y * 100}%`,
                ...(item.kind === "rectangle"
                  ? {
                      width: `${(item.width ?? 0) * 100}%`,
                      height: `${(item.height ?? 0) * 100}%`,
                    }
                  : {}),
              }}
              aria-label={`批注 ${i + 1}${item.text ? `：${item.text}` : ""}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => {
                setActive(item.note_id);
                setTool(tool === "move" ? "point" : tool);
              }}
            >
              <span>{i + 1}</span>
            </button>
          ))}
          {preview && (
            <div
              className="selection-preview"
              style={{
                left: `${preview.x * 100}%`,
                top: `${preview.y * 100}%`,
                width: `${preview.width * 100}%`,
                height: `${preview.height * 100}%`,
              }}
            />
          )}
        </div>
        <span className="version-badge">
          <span>当前作品</span> · <span>{versionLabel(version, versions)}</span>
          {chosen ? " · 已选用" : ""}
        </span>
        <div className="image-toolbar">
          <button
            type="button"
            aria-pressed={tool !== "move"}
            onClick={() => {
              setTool(tool === "move" ? "point" : "move");
              if (tool !== "move") setActive(null);
            }}
          >
            <ChatCircle size={16} />
            批注
          </button>
          {onCompare && (
            <button type="button" onClick={onCompare}>
              <ArrowsHorizontal size={16} />
              对比
            </button>
          )}
          <a
            href={contentUrl(projectId, versionId)}
            download={`canvas-${versionId}.png`}
          >
            <DownloadSimple size={16} />
            下载
          </a>
          <button
            type="button"
            aria-label={chosen ? "已选用此版" : "选用此版"}
            disabled={locked || chosen}
            onClick={() =>
              void execute({
                path: `/projects/${projectId}/assets/${assetId}/selection`,
                body: {
                  method: "PUT",
                  command_id: crypto.randomUUID(),
                  expected_revision: selection?.revision ?? 0,
                  asset_version_id: versionId,
                },
              })
            }
          >
            <Check size={16} />
            <span className="select-label">{chosen ? "已选用" : "选用"}</span>
          </button>
        </div>
        {note && tool !== "move" && (
          <div
            className="annotation-popover"
            style={{
              left: `${popoverLeft}%`,
              top: `${popoverTop}%`,
            }}
          >
            <div className="annotation-heading">
              <strong>批注 {notes.indexOf(note) + 1}</strong>
              {added && (
                <small>
                  <Check size={12} />
                  已加入对话
                </small>
              )}
              <button
                type="button"
                className="icon-button"
                aria-label="关闭批注"
                onClick={() => setActive(null)}
              >
                <X size={14} />
              </button>
            </div>
            <textarea
              key={note.note_id}
              autoFocus
              aria-label={`修改意见 ${notes.indexOf(note) + 1}`}
              placeholder="描述你想调整的地方…"
              maxLength={2000}
              value={note.text}
              disabled={locked}
              onChange={(e) =>
                record(
                  notes.map((n) =>
                    n.note_id === note.note_id
                      ? { ...n, text: e.target.value }
                      : n,
                  ),
                  `note-text:${note.note_id}`,
                )
              }
            />
            <div className="annotation-actions">
              <button
                type="button"
                disabled={locked}
                onClick={() => {
                  record(notes.filter((n) => n.note_id !== note.note_id));
                  setActive(null);
                }}
              >
                删除
              </button>
              <button
                type="button"
                className="accent-text"
                disabled={locked || !notes.length || !!conflict}
                onClick={() => void include()}
              >
                {added ? "更新到对话" : "加入对话"}
              </button>
            </div>
          </div>
        )}
      </div>
      {tool !== "move" && (
        <div className="annotation-controls">
          <button
            type="button"
            title="点击图片添加批注"
            aria-pressed={tool === "point"}
            onClick={() => setTool("point")}
          >
            点选
          </button>
          <button
            type="button"
            title="拖动框选批注区域"
            aria-pressed={tool === "rectangle"}
            onClick={() => setTool("rectangle")}
          >
            <Selection size={15} />
            框选
          </button>
          <span className="spacer" />
          <button
            type="button"
            className="icon-button"
            aria-label="撤销意见"
            disabled={locked || !history.canUndo}
            onClick={() => {
              history.undo();
              setDirty(true);
              setAdded(false);
            }}
          >
            <ArrowCounterClockwise size={15} />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="重做意见"
            disabled={locked || !history.canRedo}
            onClick={() => {
              history.redo();
              setDirty(true);
              setAdded(false);
            }}
          >
            <ArrowClockwise size={15} />
          </button>
          {notes.length > 0 && (
            <button
              type="button"
              disabled={locked || !!conflict}
              onClick={() => void include()}
            >
              引用 {notes.length} 处批注
            </button>
          )}
        </div>
      )}
      {warning && (
        <p className="error" role="alert">
          {warning}
        </p>
      )}
    </div>
  );
}
