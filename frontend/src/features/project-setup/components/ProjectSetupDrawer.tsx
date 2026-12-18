import { Check, X } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import type { useProjectSetup } from "@/features/project-setup/hooks/useProjectSetup";
import {
  CHANNEL_LABELS, OVERLAY_LABELS, OVERLAY_PREFERENCES, PERSON_LABELS, PERSON_MODES,
  REFERENCE_FIELDS, REFERENCE_LIMITS, type SetupReference,
} from "@/lib/domain/setup";
import { ReferenceSlots } from "@/features/project-setup/components/ReferenceSlots";

const promptExamples = [
  {
    label: "填入极简棚拍示例",
    text: "极简棚拍，干净背景与柔和侧光，突出商品真实材质、轮廓与细节。",
  },
  {
    label: "填入小红书封面示例",
    text: "自然光与生活化场景，构图清晰，保留适合小红书封面的视觉留白。",
  },
];

export function ProjectSetupDrawer({
  projectId, setup, readonly, onClose,
}: {
  projectId: string;
  setup: ReturnType<typeof useProjectSetup>;
  readonly: boolean;
  onClose: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  const promptField = useRef<HTMLTextAreaElement>(null);
  const { values, update, dirty, pending, busy, status, conflict, storageWarning, save, loadLatest, upload } = setup;
  const disabled = readonly || busy || Boolean(pending);
  const [customChannel, setCustomChannel] = useState("");
  const channels = [
    ...Object.entries(CHANNEL_LABELS),
    ...values.default_channels.filter((channel) => !Object.hasOwn(CHANNEL_LABELS, channel))
      .map((channel) => [channel, channel]),
  ];
  useEffect(() => { title.current?.focus(); }, []);

  const allowsPersonUpload =
    values.default_person_mode === "body_without_face" ||
    values.default_person_mode === "model_with_face";

  function slots(kind: SetupReference, allowUpload = true) {
    const field = REFERENCE_FIELDS[kind];
    return <ReferenceSlots projectId={projectId} kind={kind} ids={values[field]} disabled={disabled}
      allowUpload={allowUpload}
      onUpload={(files) => void upload(kind, files)}
      onRemove={(id) => update({ [field]: values[field].filter((value) => value !== id) })} />;
  }

  function toggleChannel(channel: string) {
    const selected = values.default_channels;
    if (selected.includes(channel)) update({ default_channels: selected.filter((item) => item !== channel) });
    else if (selected.length < 6) update({ default_channels: [...selected, channel] });
  }

  function addCustomChannel() {
    const channel = customChannel.trim();
    if (channel && !values.default_channels.includes(channel)) toggleChannel(channel);
    setCustomChannel("");
  }

  return (
    <aside id="project-setup-drawer" className="project-setup-drawer" aria-labelledby="project-setup-title"
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
          event.preventDefault();
          onClose();
        }
      }}>
      <header className="setup-drawer-heading">
        <h2 id="project-setup-title" tabIndex={-1} ref={title}>项目创作设定</h2>
        <button type="button" className="primary" disabled={readonly || busy || (!dirty && !pending)}
          onClick={() => void save()}>{pending ? "核验并重试保存" : "保存设定"}</button>
        <button type="button" className="icon-button" aria-label="关闭项目创作设定" onClick={onClose}><X size={18} /></button>
      </header>
      <div className="setup-drawer-content">
        {(status || storageWarning || conflict) && (
          <div className="setup-save-feedback" role="status">
            {status && <p>{status}</p>}
            {storageWarning && <p>{storageWarning}</p>}
            {conflict && !pending && <button type="button" disabled={busy} onClick={() => void loadLatest()}>
              载入最新并保留修改
            </button>}
          </div>
        )}
        <section>
          <div className="setup-section-heading">
            <h3>商品原图 <span className="setup-product-badge">保真锁定</span></h3>
            <small>{values.product_reference_ids.length} / {REFERENCE_LIMITS.product} 张</small>
          </div>
          {slots("product")}
        </section>
        <section>
          <h3 id="setup-person-label">人物 / 模特参考</h3>
          <div className="setup-segments" role="group" aria-labelledby="setup-person-label">
            {PERSON_MODES.map((mode) => (
              <button type="button" key={mode} aria-pressed={values.default_person_mode === mode}
                disabled={disabled} onClick={() => update({ default_person_mode: mode }, "default_person_mode")}>
                {PERSON_LABELS[mode]}
              </button>
            ))}
          </div>
          {allowsPersonUpload
            ? slots("person")
            : values.person_reference_ids.length > 0 && (
              <>
                <small className="setup-field-note">
                  当前人物模式不会使用人物参考照，可保留备用或移除。
                </small>
                {slots("person", false)}
              </>
            )}
        </section>
        <section>
          <div className="setup-section-heading">
            <h3>风格 / 场景参考</h3>
            <small>仅用于构图与光影参考</small>
          </div>
          {slots("style")}
        </section>
        <section>
          <h3 id="setup-channels-label">默认目标渠道</h3>
          <div className="setup-channel-options" role="group" aria-labelledby="setup-channels-label">
            {channels.map(([channel, label]) => {
              const selected = values.default_channels.includes(channel);
              return <button type="button" aria-pressed={selected} key={channel}
                disabled={disabled || (!selected && values.default_channels.length >= 6)}
                onClick={() => toggleChannel(channel)}>{selected && <Check size={14} />}{label}</button>;
            })}
          </div>
          <div className="setup-custom-channel">
            <input aria-label="自定义默认渠道" placeholder="自定义渠道"
              value={customChannel} maxLength={100} disabled={disabled || values.default_channels.length >= 6}
              onChange={(event) => setCustomChannel(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                  event.preventDefault();
                  addCustomChannel();
                }
              }} />
            <button type="button" disabled={disabled || !customChannel.trim() || values.default_channels.length >= 6}
              onClick={addCustomChannel}>添加渠道</button>
          </div>
          <label>
            默认叠字偏好
            <select value={values.text_overlay_preference} disabled={disabled}
              onChange={(event) => {
                const overlay = OVERLAY_PREFERENCES.find((value) => value === event.currentTarget.value);
                if (overlay) update({ text_overlay_preference: overlay });
              }}>
              {OVERLAY_PREFERENCES.map((value) => <option key={value} value={value}>{OVERLAY_LABELS[value]}</option>)}
            </select>
          </label>
        </section>
        <section>
          <h3>默认提示词与商品事实</h3>
          <label>默认视觉提示词
            <textarea ref={promptField} value={values.default_prompt} rows={3} maxLength={4000} disabled={disabled}
              placeholder="填写跨轮次复用的视觉基调、光影氛围与构图规范，例如：极简棚拍、柔和侧光、保留商品真实材质与细节"
              onChange={(event) => update({ default_prompt: event.target.value })} />
          </label>
          {!values.default_prompt && (
            <div className="setup-prompt-examples" role="group" aria-label="视觉提示词示例">
              {promptExamples.map(({ label, text }) => (
                <button type="button" key={label} disabled={disabled} onClick={() => {
                  update({ default_prompt: text });
                  promptField.current?.focus();
                }}>{label}</button>
              ))}
            </div>
          )}
          <label>品牌禁忌
            <textarea value={values.brand_constraints} rows={2} maxLength={2000} disabled={disabled}
              placeholder="填写必须遵守的品牌规范与禁用项，例如：禁止改动商品结构与包装标识，禁用医疗功效及极限词"
              onChange={(event) => update({ brand_constraints: event.target.value })} />
          </label>
          <label>已核实的商品卖点
            <textarea value={values.product_notes} rows={2} maxLength={2000} disabled={disabled}
              placeholder="仅填写已确认的商品规格、材质、成分及适用场景；未确认信息请留空"
              onChange={(event) => update({ product_notes: event.target.value })} />
          </label>
        </section>
      </div>
    </aside>
  );
}
