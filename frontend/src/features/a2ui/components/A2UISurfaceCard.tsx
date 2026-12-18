import { CheckCircle, SlidersHorizontal } from "@phosphor-icons/react";
import { Fragment, useMemo, useRef, useState, type ReactNode } from "react";
import type { A2UISurface } from "@/lib/api";
import { uploadReference, uploadedReferenceId } from "@/lib/domain/assets";
import { useSurfaceDraft } from "@/features/a2ui/hooks/useSurfaceDraft";
import { inspectCatalog, stringList, summaryChoices, type Component } from "@/features/a2ui/model/catalog";
import { readPointer } from "@/features/a2ui/model/pointer";
import { registry, type RenderContext } from "@/features/a2ui/components/registry";
import "./clarification.css";

type Catalog = NonNullable<ReturnType<typeof inspectCatalog>>;

function Unsupported() {
  return <p className="clarification-unavailable" role="note">部分澄清内容暂不支持显示。你可以在对话中继续补充。</p>;
}

function SurfaceContents({
  surface, catalog, locked, reload, onCreditsChanged,
}: {
  surface: A2UISurface;
  catalog: Catalog;
  locked: boolean;
  reload: () => Promise<void>;
  onCreditsChanged?: () => Promise<void>;
}) {
  const { busy, state, values, pending, invalidIds, update, submit, message, storageWarning } =
    useSurfaceDraft(surface, catalog.inputs, reload, onCreditsChanged);
  const [uploading, setUploading] = useState(false);
  const uploadInFlight = useRef(false);
  const [uploadError, setUploadError] = useState("");
  const readonly = state !== "open";
  const disabled = locked || busy || uploading || Boolean(pending) || readonly || !catalog.valid;

  async function upload(component: Extract<Component, { type: "AssetSlotPicker" }>, files: FileList | File[]) {
    if (disabled || uploadInFlight.current) return;
    const ids = stringList(readPointer(values, component.bind));
    if (ids.length + files.length > component.maxFiles) {
      setUploadError(`此处最多上传 ${component.maxFiles} 张图片。`);
      return;
    }
    uploadInFlight.current = true;
    setUploading(true);
    setUploadError("");
    try {
      for (const file of Array.from(files)) {
        const receipt = await uploadReference(surface.project_id, file, component.referenceKind, crypto.randomUUID());
        ids.push(uploadedReferenceId(receipt));
        update(component.bind, [...ids]);
      }
    } catch (failure) {
      setUploadError(failure instanceof Error ? failure.message : "上传失败。");
    } finally {
      uploadInFlight.current = false;
      setUploading(false);
    }
  }

  function renderChild(id: string): ReactNode {
    const component = catalog.index.get(id);
    if (!component) return null;
    const content = component.type === "Unsupported"
      ? <Unsupported />
      : registry[component.type](component, context);
    return content == null ? null : <Fragment key={id}>{content}</Fragment>;
  }

  const context: RenderContext = {
    projectId: surface.project_id,
    disabled,
    canAct: !disabled,
    readonly,
    invalidIds,
    renderChild,
    value: (component) => readPointer(values, component.bind),
    update: (component, value) => {
      setUploadError("");
      update(component.bind, value);
    },
    upload: (component, files) => void upload(component, files),
    submit: (action) => {
      setUploadError("");
      void submit(action);
    },
  };

  if (state === "superseded" || state === "dismissed")
    return <p className="clarification-closed">{state === "superseded" ? "这张澄清卡片已被新消息替代" : "已关闭创作确认"}</p>;

  if (state === "submitted") {
    const chips = summaryChoices(catalog.inputs, values).slice(0, 8);
    return (
      <details className="clarification-card clarification-confirmed">
        <summary>
          <CheckCircle size={22} weight="fill" aria-hidden="true" />
          <strong>已确认创作偏好</strong>
          {chips.map((item, index) => <span key={`${index}-${item}`}>{item}</span>)}
          <small>查看选择</small>
        </summary>
        <div className="clarification-content">{renderChild(surface.root_id)}</div>
      </details>
    );
  }

  return (
    <section className="clarification-card" aria-label={surface.title}>
      <header className="clarification-heading">
        <SlidersHorizontal size={18} weight="duotone" aria-hidden="true" />
        <h3>{surface.title}</h3>
      </header>
      <div className="clarification-content">
        {renderChild(surface.root_id)}
        {(message || uploadError || uploading || storageWarning || pending) && (
          <div className="clarification-feedback" role="status">
            <p>{uploading ? "正在上传参考图…" : uploadError || message || (pending ? "确认结果待核验。" : "")}</p>
            {storageWarning && <p>{storageWarning}</p>}
            {pending && <button type="button" className="primary" disabled={busy || locked}
              onClick={() => void submit(pending.action_id)}>核验并重试原请求</button>}
          </div>
        )}
      </div>
    </section>
  );
}

export function A2UISurfaceCard({ surface, locked, reload, onCreditsChanged }: {
  surface: A2UISurface;
  locked: boolean;
  reload: () => Promise<void>;
  onCreditsChanged?: () => Promise<void>;
}) {
  const catalog = useMemo(() => inspectCatalog(surface), [surface]);
  if (!catalog) return <Unsupported />;
  return <SurfaceContents surface={surface} catalog={catalog} locked={locked} reload={reload} onCreditsChanged={onCreditsChanged} />;
}
