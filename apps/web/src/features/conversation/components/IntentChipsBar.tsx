import { CaretDown, DeviceMobile, LockSimple, Rectangle, TextT, User } from "@phosphor-icons/react";
import { useEffect, useRef, type ReactNode } from "react";
import type { TurnOverrides } from "../../../shared/api/index";
import {
  CHANNEL_LABELS, OVERLAY_LABELS, OVERLAY_PREFERENCES, PERSON_LABELS, PERSON_MODES,
  channelsLabel, type SetupValues,
} from "../../project-setup/model/setup";
import "./intent-chips.css";
import { ASPECT_RATIOS } from "../model/draft";

function SelectChip({
  label, value, overridden, icon, disabled, onChange, children,
}: {
  label: string;
  value: string;
  overridden: boolean;
  icon: ReactNode;
  disabled: boolean;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="intent-chip" data-override={overridden}>
      {icon}
      <select aria-label={label} disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)}>
        {children}
      </select>
      <CaretDown size={10} aria-hidden="true" />
    </label>
  );
}

function ChannelsChip({
  channels, defaults, disabled, onChange,
}: {
  channels?: string[] | null;
  defaults: string[];
  disabled: boolean;
  onChange: (channels: string[] | null) => void;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const effective = channels ?? defaults;
  const options = { ...CHANNEL_LABELS, ...Object.fromEntries(
    [...new Set([...defaults, ...effective])].filter((value) => !Object.hasOwn(CHANNEL_LABELS, value))
      .map((value) => [value, value]),
  ) };
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (details.current?.open && event.target instanceof Node && !details.current.contains(event.target))
        details.current.open = false;
    }
    window.addEventListener("pointerdown", closeOutside);
    return () => window.removeEventListener("pointerdown", closeOutside);
  }, []);
  return (
    <details className="intent-channels" ref={details}
      onKeyDown={(event) => {
        if (event.key === "Escape" && details.current?.open) {
          event.preventDefault();
          details.current.open = false;
          trigger.current?.focus();
        }
      }}>
      <summary className="intent-chip" aria-label="本轮目标渠道" aria-disabled={disabled}
        data-override={channels != null} ref={trigger}
        onClick={(event) => { if (disabled) event.preventDefault(); }}>
        <DeviceMobile size={15} aria-hidden="true" />
        <span>{channelsLabel(effective) || "选择渠道"}</span>
        <CaretDown size={10} aria-hidden="true" />
      </summary>
      <div className="intent-channel-menu" role="group" aria-label="本轮渠道选项">
        <button type="button" disabled={disabled || channels == null} onClick={() => onChange(null)}>使用项目渠道</button>
        {Object.entries(options).map(([channel, label]) => {
          const checked = effective.includes(channel);
          return (
            <label key={channel}>
              <input type="checkbox" checked={checked}
                disabled={disabled || (!checked && effective.length >= 6)}
                onChange={() => onChange(checked ? effective.filter((value) => value !== channel) : [...effective, channel])} />
              {label}
            </label>
          );
        })}
      </div>
    </details>
  );
}

export function IntentChipsBar({
  saved, value, disabled, onChange,
}: {
  saved: SetupValues;
  value: TurnOverrides;
  disabled: boolean;
  onChange: (value: TurnOverrides) => void;
}) {
  return (
    <div className="intent-bar" role="group" aria-label="本轮创作偏好">
      <SelectChip label="本轮人物模式" value={value.person_mode ?? ""}
        icon={<User size={15} aria-hidden="true" />} overridden={value.person_mode != null} disabled={disabled}
        onChange={(item) => onChange({ ...value, person_mode: PERSON_MODES.find((mode) => mode === item) ?? null })}>
        <option value="">{PERSON_LABELS[saved.default_person_mode]}（项目默认）</option>
        {PERSON_MODES.map((mode) => <option value={mode} key={mode}>{PERSON_LABELS[mode]}</option>)}
      </SelectChip>
      <ChannelsChip channels={value.channels} defaults={saved.default_channels} disabled={disabled}
        onChange={(channels) => onChange({ ...value, channels })} />
      <SelectChip label="本轮叠字偏好" value={value.text_overlay_preference ?? ""}
        icon={<TextT size={15} aria-hidden="true" />} overridden={value.text_overlay_preference != null} disabled={disabled}
        onChange={(item) => onChange({ ...value, text_overlay_preference: OVERLAY_PREFERENCES.find((key) => key === item) ?? null })}>
        <option value="">{OVERLAY_LABELS[saved.text_overlay_preference]}（项目默认）</option>
        {OVERLAY_PREFERENCES.map((key) => <option value={key} key={key}>{OVERLAY_LABELS[key]}</option>)}
      </SelectChip>
      <SelectChip label="本轮图片比例" value={value.aspect_ratio ?? ""}
        icon={<Rectangle size={15} aria-hidden="true" />} overridden={value.aspect_ratio != null} disabled={disabled}
        onChange={(item) => onChange({ ...value, aspect_ratio: ASPECT_RATIOS.find((ratio) => ratio === item) ?? null })}>
        <option value="">自动比例</option>
        {ASPECT_RATIOS.map((ratio) => <option value={ratio} key={ratio}>{ratio}</option>)}
      </SelectChip>
      {saved.product_reference_ids.length > 0 && (
        <span className="intent-product"><LockSimple size={14} /> 已关联 {saved.product_reference_ids.length} 张商品原图</span>
      )}
    </div>
  );
}
