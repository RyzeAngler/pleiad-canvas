import { CaretLeft, CaretRight, DeviceMobile, ImageSquare, LockSimple, NotePencil, User } from "@phosphor-icons/react";
import { channelsLabel, PERSON_LABELS, type SetupValues } from "@/lib/domain/setup";
import "./project-setup.css";

export function ProjectSetupBar({
  saved,
  hasSaved,
  open,
  dirty = false,
  pending = false,
  busy = false,
  readonly = false,
  historicalReferenceCount = 0,
  onSave,
  onToggle,
}: {
  saved: SetupValues;
  hasSaved: boolean;
  open: boolean;
  dirty?: boolean;
  pending?: boolean;
  busy?: boolean;
  readonly?: boolean;
  historicalReferenceCount?: number;
  onSave?: () => void;
  onToggle: () => void;
}) {
  const hasUnsaved = dirty || pending;
  return (
    <div className="project-setup-bar">
      <div className="project-setup-summary">
        <strong>项目创作设定</strong>
        {hasSaved ? (
          <span className={saved.product_reference_ids.length ? "setup-product-badge" : undefined}>
            <LockSimple size={14} /> 商品原图 ×{saved.product_reference_ids.length}
          </span>
        ) : historicalReferenceCount > 0 ? (
          <span className="setup-history-badge">
            <ImageSquare size={14} /> 历史参考图 ×{historicalReferenceCount}
          </span>
        ) : (
          <span><ImageSquare size={14} /> 参考图未设定</span>
        )}
        {saved.style_reference_ids.length > 0 && (
          <span className="setup-style-badge">
            <ImageSquare size={14} /> 风格参考 ×{saved.style_reference_ids.length}
          </span>
        )}
        {hasSaved && (
          <span className="setup-person-badge">
            <User size={14} /> {PERSON_LABELS[saved.default_person_mode]}
            {saved.person_reference_ids.length ? ` · 参考照 ×${saved.person_reference_ids.length}` : ""}
          </span>
        )}
        <span><DeviceMobile size={14} /> {channelsLabel(saved.default_channels) || "渠道未设定"}</span>
        <span><NotePencil size={14} /> {saved.default_prompt ? "已设默认提示词" : "提示词未设定"}</span>
        {hasUnsaved && (
          <span className="setup-dirty-badge" role="status">
            {pending ? "保存待确认" : "有未保存修改"}
          </span>
        )}
      </div>
      <div className="project-setup-actions">
        {!open && hasUnsaved && onSave && !readonly && (
          <button
            type="button"
            className="primary setup-bar-save"
            disabled={busy}
            onClick={onSave}
          >
            {pending ? "核验并重试保存" : "保存设定"}
          </button>
        )}
        <button type="button" id="project-setup-trigger" aria-expanded={open}
          aria-controls="project-setup-drawer" onClick={onToggle}>
          {open ? <>收起设定 <CaretRight size={13} /></> : <>展开设定 <CaretLeft size={13} /></>}
        </button>
      </div>
    </div>
  );
}
