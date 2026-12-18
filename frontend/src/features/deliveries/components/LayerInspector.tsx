import { useEffect, useState } from "react";
import {
  Minus,
  Plus,
  TextAlignCenter,
  TextAlignLeft,
  TextAlignRight,
} from "@phosphor-icons/react";
import type { Artwork } from "@/lib/domain/delivery";

const layerLabels: Record<Artwork["layers"][number]["kind"], string> = {
  title: "标题",
  subtitle: "副标题",
  selling_point: "卖点",
};

const COLOR_SWATCHES = [
  { hex: "#ffffff", name: "纯白" },
  { hex: "#0f172a", name: "曜石黑" },
  { hex: "#1e293b", name: "深石板" },
  { hex: "#f8fafc", name: "柔光白" },
  { hex: "#fef3c7", name: "暖米金" },
  { hex: "#991b1b", name: "复古红" },
  { hex: "#1d4ed8", name: "宝蓝" },
  { hex: "#14532d", name: "森绿" },
] as const;

const POSITION_PRESETS = [
  { id: "tl", label: "左上", x: 0.06, y: 0.06, align: "left" as const },
  { id: "tc", label: "上中", x: 0.15, y: 0.06, align: "center" as const },
  { id: "bl", label: "左下", x: 0.06, y: 0.72, align: "left" as const },
  { id: "bc", label: "下中", x: 0.15, y: 0.72, align: "center" as const },
] as const;

const ALIGNMENTS = [
  { value: "left" as const, label: "左对齐", icon: TextAlignLeft },
  { value: "center" as const, label: "居中", icon: TextAlignCenter },
  { value: "right" as const, label: "右对齐", icon: TextAlignRight },
];

type Layer = Artwork["layers"][number];

function FontSizeField({
  index,
  value,
  disabled,
  onChange,
}: {
  index: number;
  value: number;
  disabled: boolean;
  onChange: (next: number) => void;
}) {
  const [raw, setRaw] = useState(String(value));

  useEffect(() => {
    setRaw(String(value));
  }, [value]);

  function commit(text: string) {
    const parsed = Math.round(Number(text));
    if (Number.isFinite(parsed) && text.trim() !== "") {
      const clamped = Math.max(8, Math.min(512, parsed));
      setRaw(String(clamped));
      if (clamped !== value) onChange(clamped);
    } else {
      setRaw(String(value));
    }
  }

  return (
    <div className="font-size-stepper">
      <button
        type="button"
        className="stepper-btn"
        aria-label={`减小字号 ${index + 1}`}
        disabled={disabled || value <= 8}
        onClick={() => onChange(Math.max(8, value - 4))}
      >
        <Minus size={13} />
      </button>
      <input
        aria-label={`字号 ${index + 1}`}
        type="number"
        min={8}
        max={512}
        value={raw}
        disabled={disabled}
        onChange={(event) => {
          const nextRaw = event.target.value;
          setRaw(nextRaw);
          const parsed = Number(nextRaw);
          if (
            nextRaw.trim() !== "" &&
            Number.isInteger(parsed) &&
            parsed >= 8 &&
            parsed <= 512
          ) {
            onChange(parsed);
          }
        }}
        onBlur={() => commit(raw)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit(raw);
          }
        }}
      />
      <span className="unit-tag" aria-hidden="true">px</span>
      <button
        type="button"
        className="stepper-btn"
        aria-label={`增大字号 ${index + 1}`}
        disabled={disabled || value >= 512}
        onClick={() => onChange(Math.min(512, value + 4))}
      >
        <Plus size={13} />
      </button>
    </div>
  );
}

export function LayerInspector({
  artwork,
  activeLayerId,
  disabled,
  onSelectLayer,
  onChangeArtwork,
}: {
  artwork: Artwork;
  activeLayerId: string | null;
  disabled: boolean;
  onSelectLayer: (layerId: string) => void;
  onChangeArtwork: (next: Artwork, coalesceKey?: string) => void;
}) {
  function updateLayer(
    layerId: string,
    patch: Partial<Layer>,
    coalesceKey?: string,
  ) {
    onChangeArtwork(
      {
        ...artwork,
        layers: artwork.layers.map((item) =>
          item.layer_id === layerId ? { ...item, ...patch } : item,
        ),
      },
      coalesceKey,
    );
  }

  if (!artwork.layers.length) {
    return (
      <div className="editor-layers-empty">
        <p>当前作品没有独立文字图层。</p>
      </div>
    );
  }

  return (
    <div className="editor-layers">
      {artwork.layers.map((layer, index) => {
        const isActive = activeLayerId === layer.layer_id;
        return (
          <fieldset
            disabled={disabled}
            key={layer.layer_id}
            id={`inspector-layer-${layer.layer_id}`}
            className={`layer-card${isActive ? " is-active" : ""}`}
            onFocus={() => onSelectLayer(layer.layer_id)}
          >
            <div className="layer-card-header">
              <span className="layer-kind-pill">{layerLabels[layer.kind]}</span>
              <span className="layer-coords" aria-hidden="true">
                {Math.round(layer.x * 100)}%, {Math.round(layer.y * 100)}%
              </span>
            </div>
            <label>
              <span className="sr-only">{layerLabels[layer.kind]}</span>
              <textarea
                aria-label={`${layerLabels[layer.kind]} ${index + 1}`}
                maxLength={2000}
                value={layer.text}
                placeholder={`输入${layerLabels[layer.kind]}文字…`}
                onChange={(event) =>
                  updateLayer(
                    layer.layer_id,
                    { text: event.target.value },
                    `layer-text:${layer.layer_id}`,
                  )
                }
              />
            </label>
            <div className="layer-style">
              <select
                aria-label={`字体 ${index + 1}`}
                value={layer.font_family}
                onChange={(event) =>
                  updateLayer(layer.layer_id, {
                    font_family: event.target.value as "sans" | "serif",
                  })
                }
              >
                <option value="sans">黑体</option>
                <option value="serif">宋体</option>
              </select>
              <FontSizeField
                index={index}
                value={layer.font_size}
                disabled={disabled}
                onChange={(font_size) =>
                  updateLayer(
                    layer.layer_id,
                    { font_size },
                    `layer-size:${layer.layer_id}`,
                  )
                }
              />
              <div className="align-segmented" role="group" aria-label={`对齐方式 ${index + 1}`}>
                {ALIGNMENTS.map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={layer.align === value}
                    title={label}
                    aria-label={`${label} ${index + 1}`}
                    onClick={() => updateLayer(layer.layer_id, { align: value })}
                  >
                    <Icon size={15} />
                  </button>
                ))}
              </div>
              <select
                className="sr-only"
                tabIndex={-1}
                aria-label={`对齐 ${index + 1}`}
                value={layer.align}
                onChange={(event) =>
                  updateLayer(layer.layer_id, {
                    align: event.target.value as "left" | "center" | "right",
                  })
                }
              >
                <option value="left">左对齐</option>
                <option value="center">居中</option>
                <option value="right">右对齐</option>
              </select>
            </div>
            <div className="layer-color-row">
              <label className="color-picker-chip" title="自定义颜色">
                <input
                  aria-label={`文字颜色 ${index + 1}`}
                  type="color"
                  value={layer.color}
                  onChange={(event) =>
                    updateLayer(
                      layer.layer_id,
                      { color: event.target.value },
                      `layer-color:${layer.layer_id}`,
                    )
                  }
                />
                <span>{layer.color.toUpperCase()}</span>
              </label>
              <div className="color-swatches" role="group" aria-label={`常用色板 ${index + 1}`}>
                {COLOR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.hex}
                    type="button"
                    className={`color-swatch${layer.color.toLowerCase() === swatch.hex ? " is-selected" : ""}`}
                    style={{ background: swatch.hex }}
                    title={swatch.name}
                    aria-label={`${swatch.name} ${index + 1}`}
                    onClick={() => updateLayer(layer.layer_id, { color: swatch.hex })}
                  />
                ))}
              </div>
            </div>
            <div className="layer-position-row">
              <span className="position-label">位置预设</span>
              <div className="position-presets">
                {POSITION_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      updateLayer(layer.layer_id, {
                        x: Math.min(preset.x, Math.max(0, 1 - layer.width)),
                        y: Math.min(preset.y, Math.max(0, 1 - layer.height)),
                        align: preset.align,
                      })
                    }
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>
          </fieldset>
        );
      })}
    </div>
  );
}
