import { ArrowRight } from "@phosphor-icons/react";
import type { LaunchpadState } from "@/features/launchpad/model/launchpad-draft";

const STYLE_PRESETS = [
  {
    label: "极简棚拍规范",
    prompt:
      "极简棚拍风格，纯净中性背景与柔和侧光，完整保留商品真实结构、材质与包装细节，预留标题排版留白。",
  },
  {
    label: "自然场景规范",
    prompt:
      "自然窗光与克制生活场景，保持真实物件比例与色彩还原，主体清晰突出，预留适合社媒封面的构图留白。",
  },
] as const;

export function LaunchpadSetupPanel({
  state,
  disabled,
  busy,
  canCreateOnly,
  onChange,
  onCreateOnly,
}: {
  state: LaunchpadState;
  disabled: boolean;
  busy: boolean;
  canCreateOnly: boolean;
  onChange: (patch: Partial<LaunchpadState>) => void;
  onCreateOnly: () => void;
}) {
  return (
    <section id="launchpad-settings" className="launchpad-settings" aria-label="项目创作设定">
      <div className="launchpad-settings-head">
        <h2>项目创作设定</h2>
        <span className="launchpad-settings-pill">全局生效 · 创建时自动保存</span>
      </div>
      <div className="launchpad-field-block">
        <div className="launchpad-field-header">
          <div className="launchpad-field-title-group">
            <label htmlFor="launchpad-default-prompt">默认视觉提示词</label>
            <span className="launchpad-field-note">统一约束光影、场景与构图基调</span>
          </div>
          <div className="launchpad-style-shortcuts">
            {STYLE_PRESETS.map((style) => (
              <button
                type="button"
                key={style.label}
                disabled={disabled}
                onClick={() =>
                  onChange({
                    settings: { ...state.settings, default_prompt: style.prompt },
                  })
                }
              >
                {style.label}
              </button>
            ))}
          </div>
        </div>
        <textarea
          id="launchpad-default-prompt"
          rows={2}
          disabled={disabled}
          maxLength={4000}
          value={state.settings.default_prompt}
          placeholder="填写跨轮次复用的视觉基调、光影氛围与构图规范，例如：极简棚拍、柔和侧光、完整保留商品材质细节并预留标题留白"
          onChange={(event) =>
            onChange({ settings: { ...state.settings, default_prompt: event.target.value } })
          }
        />
      </div>
      <div className="launchpad-settings-columns">
        <label>
          <span>已核实商品信息</span>
          <textarea
            rows={2}
            disabled={disabled}
            maxLength={2000}
            value={state.settings.product_notes}
            placeholder="仅填写已确认的商品规格、材质、成分及适用场景；未确认信息请留空，避免生成失实描述"
            onChange={(event) =>
              onChange({ settings: { ...state.settings, product_notes: event.target.value } })
            }
          />
        </label>
        <label>
          <span>品牌合规与禁忌</span>
          <textarea
            rows={2}
            disabled={disabled}
            maxLength={2000}
            value={state.settings.brand_constraints}
            placeholder="填写必须遵守的品牌规范与禁用项，例如：禁止改动商品结构与包装标识，禁用医疗功效及极限词"
            onChange={(event) =>
              onChange({ settings: { ...state.settings, brand_constraints: event.target.value } })
            }
          />
        </label>
      </div>
      <div className="launchpad-settings-footer">
        <span className="launchpad-settings-hint">
          参考图分类说明：上传素材后，可点击缩略图标签在「商品原图 / 风格参考 / 人物参考」间切换。
        </span>
        <div className="launchpad-settings-actions">
          <button
            type="button"
            className="launchpad-create-only"
            disabled={busy || !canCreateOnly}
            onClick={onCreateOnly}
          >
            <span>仅创建并进入工作台</span>
            <ArrowRight size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="launchpad-collapse-btn"
            onClick={() => onChange({ expanded: false })}
          >
            收起
          </button>
        </div>
      </div>
    </section>
  );
}
