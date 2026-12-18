import { Check, Plus, X } from "@phosphor-icons/react";
import { useId, useRef, useState } from "react";
import { contentUrl } from "@/lib/domain/assets";
import { useDragDrop } from "@/hooks/useDragDrop";
import { choiceLimit, choices, stringList, type ChoiceComponent, type Component } from "@/features/a2ui/model/catalog";

type FieldProps<T> = {
  component: T;
  value: unknown;
  disabled: boolean;
  invalid?: boolean;
  onChange: (value: unknown) => void;
};

export function ChoiceField({ component, value, disabled, invalid, onChange }: FieldProps<ChoiceComponent>) {
  const group = useId();
  const [custom, setCustom] = useState("");
  const [adding, setAdding] = useState(false);
  const selected = choices(value, component);
  const multiple = component.selectionMode === "multiple";
  const options = [
    ...component.options,
    ...selected.filter((item) => !component.options.some((option) => option.value === item))
      .map((item) => ({ label: item, value: item, recommended: false, description: null })),
  ];

  function select(item: string) {
    onChange(multiple ? selected.includes(item)
      ? selected.filter((choice) => choice !== item)
      : [...selected, item]
      : item);
  }

  function addCustom() {
    const item = custom.trim();
    if (!item || selected.includes(item) || (multiple && selected.length >= choiceLimit(component))) return;
    select(item);
    setCustom("");
    setAdding(false);
  }

  return (
    <fieldset className="clarification-field" aria-invalid={invalid || undefined}>
      <legend>{component.label}</legend>
      {component.description && <p className="clarification-caption">{component.description}</p>}
      <div className={`clarification-options${multiple ? "" : " is-cards"}`}>
        {options.map((option) => {
          const checked = selected.includes(option.value);
          return (
            <label key={option.value} className="clarification-option" data-checked={checked}>
              <input className="sr-only" type={multiple ? "checkbox" : "radio"}
                name={group} checked={checked}
                disabled={disabled || (multiple && !checked && selected.length >= choiceLimit(component))}
                onChange={() => select(option.value)} />
              <span>{checked && <Check size={14} aria-hidden="true" />}{option.label}</span>
              {option.description && <small>{option.description}</small>}
              {option.recommended && <small className="clarification-recommended">推荐默认</small>}
            </label>
          );
        })}
        {component.allowCustom && !disabled && !adding && (
          <button type="button" className="clarification-custom-trigger" disabled={multiple && selected.length >= choiceLimit(component)}
            onClick={() => setAdding(true)}><Plus size={14} /> 自定义</button>
        )}
      </div>
      {adding && !disabled && (
        <div className="clarification-custom">
          <input autoFocus aria-label={`${component.label} · 自定义选项`}
            value={custom} maxLength={120} placeholder={component.customPlaceholder ?? "填写自定义选项"}
            onChange={(event) => setCustom(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                event.preventDefault();
                addCustom();
              }
              if (event.key === "Escape" && !event.nativeEvent.isComposing) setAdding(false);
            }} />
          <button type="button" disabled={!custom.trim() || selected.includes(custom.trim())}
            onClick={addCustom}>添加</button>
          <button type="button" className="icon-button" aria-label="关闭自定义选项" onClick={() => setAdding(false)}><X size={15} /></button>
        </div>
      )}
    </fieldset>
  );
}

export function TextInput({ component, value, disabled, invalid, onChange }: FieldProps<Extract<Component, { type: "TextField" }>>) {
  const props = {
    "aria-invalid": invalid || undefined, disabled, required: component.required,
    maxLength: component.maxLength, placeholder: component.placeholder ?? undefined,
    value: typeof value === "string" ? value : "",
  };
  return (
    <label className="clarification-field">
      <span>{component.label}</span>
      {component.multiline
        ? <textarea {...props} rows={2} onChange={(event) => onChange(event.target.value)} />
        : <input {...props} onChange={(event) => onChange(event.target.value)} />}
    </label>
  );
}

export function ToggleInput({ component, value, disabled, onChange }: FieldProps<Extract<Component, { type: "Toggle" }>>) {
  return (
    <label className="clarification-toggle">
      <input type="checkbox" role="switch" disabled={disabled} checked={value === true}
        onChange={(event) => onChange(event.target.checked)} />
      <span>{component.label}{component.description && <small>{component.description}</small>}</span>
    </label>
  );
}

export function AssetInput({
  projectId, component, value, disabled, readonly, onChange, upload,
}: FieldProps<Extract<Component, { type: "AssetSlotPicker" }>> & {
  projectId: string;
  readonly: boolean;
  upload: (files: FileList | File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const ids = stringList(value);
  const canAdd = !disabled && ids.length < component.maxFiles;
  const { dragging, dragProps } = useDragDrop(!canAdd, upload);
  const uploadLabel = { product: "上传商品原图", person: "上传人物照", style: "上传风格参考图" }[component.referenceKind];
  return (
    <fieldset className="clarification-field">
      <legend>{component.label}</legend>
      {component.description && <p className="clarification-caption">{component.description}</p>}
      {!!ids.length && <div className="clarification-images">
        {ids.map((id, index) => (
          <div key={id}>
            <img alt={`${component.label} ${index + 1}`} src={contentUrl(projectId, id)} />
            {!readonly && (
              <button type="button" className="icon-button" aria-label={`移除${component.label} ${index + 1}`} disabled={disabled}
                onClick={() => onChange(ids.filter((item) => item !== id))}><X size={13} /></button>
            )}
          </div>
        ))}
      </div>}
      {!readonly && ids.length < component.maxFiles && (
        <button type="button" className={`clarification-upload${dragging ? " is-dragging" : ""}`} disabled={!canAdd}
          onClick={() => input.current?.click()} {...dragProps}>
          <Plus size={18} /> {uploadLabel}
        </button>
      )}
      {!readonly && <input type="file" tabIndex={-1} className="sr-only" accept="image/png,image/jpeg,image/webp"
        aria-label={`${component.label} · 选择图片`} multiple ref={input} disabled={!canAdd} onChange={(event) => {
          if (event.currentTarget.files?.length) upload(event.currentTarget.files);
          event.currentTarget.value = "";
        }} />}
    </fieldset>
  );
}
