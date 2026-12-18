import { useState } from "react";
import { CheckCircle, WarningCircle, SlidersHorizontal } from "@phosphor-icons/react";

type PreviewTab = "matrix" | "audit" | "layers";

interface AgentRow {
  id: string;
  agent: string;
  dotColor: string;
  anchor: string;
  statusLabel: string;
  statusTone: "violet" | "emerald" | "amber";
  deliverable: string;
  duration: string;
}

const AGENT_ROWS: AgentRow[] = [
  {
    id: "anchor",
    agent: "视觉锚点核对",
    dotColor: "#5E45D5",
    anchor: "商品实拍原图 · 风格参考",
    statusLabel: "6 项锚点锁定",
    statusTone: "violet",
    deliverable: "材质 / 旋盖 / 留白约束",
    duration: "4.2s",
  },
  {
    id: "render",
    agent: "场景底图生成",
    dotColor: "#D97706",
    anchor: "锚点清单 · 品牌禁用红线",
    statusLabel: "初版拦截 → 重绘通过",
    statusTone: "amber",
    deliverable: "电商主图 3:4 干净底图",
    duration: "14.8s",
  },
  {
    id: "copy",
    agent: "双渠道合规文案",
    dotColor: "#059669",
    anchor: "已核实卖点 · 禁忌词表",
    statusLabel: "0 违规词 · 通过",
    statusTone: "emerald",
    deliverable: "天猫详情 + 小红书正文",
    duration: "3.6s",
  },
  {
    id: "layout",
    agent: "Pillow 确定性排版",
    dotColor: "#1A1918",
    anchor: "解耦文字图层模板",
    statusLabel: "非破坏式可撤销",
    statusTone: "violet",
    deliverable: "成图 PNG + manifest ZIP",
    duration: "0.4s",
  },
];

const AUDIT_CHECKS = [
  {
    item: "商品瓶身比例与轮廓还原",
    round1: "FAIL · 瓶肩偏宽 12%",
    round2: "PASS · 比例一致",
    recovered: true,
  },
  {
    item: "黑色竖纹螺纹旋盖（非滴管）",
    round1: "PASS · 细节准确",
    round2: "PASS · 细节准确",
    recovered: false,
  },
  {
    item: "底部与顶部叠字安全留白区",
    round1: "PASS · 留白充足",
    round2: "PASS · 留白充足",
    recovered: false,
  },
  {
    item: "品牌禁用词与夸大宣称核验",
    round1: "PASS · 0 违规词",
    round2: "PASS · 0 违规词",
    recovered: false,
  },
];

type LayerPresetId = "minimal" | "luxury" | "xiaohongshu";

const LAYER_PRESETS: Record<
  LayerPresetId,
  {
    label: string;
    kicker: string;
    title: string;
    subtitle: string;
    tag: string;
    align: "left" | "center";
    position: "top" | "bottom";
    accent: string;
    surface: string;
    textColor: string;
  }
> = {
  minimal: {
    label: "极简电商主图",
    kicker: "AMBER REPAIR ESSENCE · 30ML",
    title: "琥珀修护精华液",
    subtitle: "深琥珀玻璃避光锁活 · 温和沁润修护",
    tag: "主图 3:4 · 字号 34px",
    align: "left",
    position: "top",
    accent: "#5E45D5",
    surface: "linear-gradient(155deg, #F5F2EC 0%, #EBE4D8 100%)",
    textColor: "#1A1918",
  },
  luxury: {
    label: "暖金高定海报",
    kicker: "BOTANICAL NIGHT CARE",
    title: "琥珀光感 · 夜间修护",
    subtitle: "一瓶稳护屏障，重现透亮柔光肌",
    tag: "居中排版 · 衬线字重",
    align: "center",
    position: "bottom",
    accent: "#F5C77E",
    surface: "linear-gradient(155deg, #27221E 0%, #3E332B 100%)",
    textColor: "#FAF8F4",
  },
  xiaohongshu: {
    label: "小红书种草封面",
    kicker: "换季维稳实测",
    title: "熬夜敏皮救星！这瓶琥珀精华太稳了",
    subtitle: "无酒精无香精 · 换季泛红安心用",
    tag: "封面 3:4 · 强聚焦大字",
    align: "left",
    position: "top",
    accent: "#059669",
    surface: "linear-gradient(155deg, #EEF6F1 0%, #E1EFE7 100%)",
    textColor: "#1A1918",
  },
};

export function HeroShowcase() {
  const [tab, setTab] = useState<PreviewTab>("matrix");
  const [preset, setPreset] = useState<LayerPresetId>("minimal");
  const activePreset = LAYER_PRESETS[preset];

  return (
    <section id="preview" className="landing-stage-wrap" aria-label="产品能力交互预览">
      <div className="landing-stage">
        <div className="landing-window">
          <div className="landing-window-bar">
            <div className="landing-window-dots" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
            <div className="landing-window-title">
              示例项目 · 琥珀修护精华液上新套件（电商主图 + 小红书封面）
            </div>
            <div className="landing-window-tabs" role="tablist" aria-label="预览视图切换">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "matrix"}
                className={`landing-tab-pill${tab === "matrix" ? " is-active" : ""}`}
                onClick={() => setTab("matrix")}
              >
                多 Agent 协作
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "audit"}
                className={`landing-tab-pill${tab === "audit" ? " is-active" : ""}`}
                onClick={() => setTab("audit")}
              >
                审稿闭环
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "layers"}
                className={`landing-tab-pill${tab === "layers" ? " is-active" : ""}`}
                onClick={() => setTab("layers")}
              >
                图层排版
              </button>
            </div>
          </div>

          <div className="landing-window-body">
            {tab === "matrix" && (
              <>
                <div className="landing-preview-meta">
                  <div className="landing-preview-summary">
                    <strong>琥珀修护精华液 · 共 4 项交付产物</strong>
                    <span className="landing-chip is-rose">初版比例偏差已拦截</span>
                    <span className="landing-chip is-emerald">复审 4 / 4 通过</span>
                    <span className="landing-chip is-amber">底图文字解耦</span>
                  </div>
                  <span className="landing-preview-count">并行子 Agent 4 / 4 · ZIP 就绪</span>
                </div>

                <div className="landing-table-wrap">
                  <table className="landing-matrix">
                    <thead>
                      <tr>
                        <th>协作环节 / 子 Agent</th>
                        <th>输入锚点</th>
                        <th>审稿与合规状态</th>
                        <th>交付产物</th>
                        <th className="is-right">耗时</th>
                      </tr>
                    </thead>
                    <tbody>
                      {AGENT_ROWS.map((row) => (
                        <tr key={row.id}>
                          <td>
                            <span className="landing-agent-name">
                              <span
                                className="landing-agent-dot"
                                style={{ backgroundColor: row.dotColor }}
                                aria-hidden="true"
                              />
                              {row.agent}
                            </span>
                          </td>
                          <td className="landing-cell-muted">{row.anchor}</td>
                          <td>
                            <span className={`landing-status-pill is-${row.statusTone}`}>
                              {row.statusLabel}
                            </span>
                          </td>
                          <td>{row.deliverable}</td>
                          <td className="is-right landing-mono">{row.duration}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {tab === "audit" && (
              <>
                <div className="landing-preview-meta">
                  <div className="landing-preview-summary">
                    <strong>独立视觉审稿子 Agent · 自动返修轨迹</strong>
                    <span className="landing-chip is-rose">第 1 轮拦截 1 项</span>
                    <span className="landing-chip is-emerald">第 2 轮全部通过</span>
                  </div>
                  <span className="landing-preview-count">审稿模型独立核验 · 全程留痕</span>
                </div>

                <div className="landing-table-wrap">
                  <table className="landing-matrix">
                    <thead>
                      <tr>
                        <th>视觉核验维度</th>
                        <th>初版成图结论</th>
                        <th>自动重绘复审</th>
                        <th className="is-right">最终状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      {AUDIT_CHECKS.map((check) => (
                        <tr key={check.item}>
                          <td className="landing-cell-strong">{check.item}</td>
                          <td>
                            <span
                              className={`landing-status-pill ${check.recovered ? "is-rose" : "is-neutral"}`}
                            >
                              {check.recovered ? (
                                <WarningCircle size={13} weight="fill" aria-hidden="true" />
                              ) : (
                                <CheckCircle size={13} weight="fill" aria-hidden="true" />
                              )}
                              {check.round1}
                            </span>
                          </td>
                          <td>
                            <span className="landing-status-pill is-emerald">
                              <CheckCircle size={13} weight="fill" aria-hidden="true" />
                              {check.round2}
                            </span>
                          </td>
                          <td className="is-right">
                            <span
                              className={`landing-chip ${check.recovered ? "is-violet" : "is-emerald"}`}
                            >
                              {check.recovered ? "自动返修闭环" : "一次通过"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}

            {tab === "layers" && (
              <div className="landing-layers-demo">
                <div className="landing-layers-controls">
                  <div className="landing-layers-kicker">
                    <SlidersHorizontal size={14} aria-hidden="true" />
                    <span>切换文字图层预设 · 底图零重绘</span>
                  </div>
                  <p className="landing-layers-desc">
                    文字层与生成底图彻底解耦，实时微调版式、字号与配色后由 Pillow 确定性引擎输出高分辨率 PNG 与整套 ZIP。
                  </p>
                  <div className="landing-preset-list" role="radiogroup" aria-label="排版风格预设">
                    {(Object.keys(LAYER_PRESETS) as LayerPresetId[]).map((id) => {
                      const item = LAYER_PRESETS[id];
                      const active = id === preset;
                      return (
                        <button
                          type="button"
                          key={id}
                          role="radio"
                          aria-checked={active}
                          className={`landing-preset-btn${active ? " is-active" : ""}`}
                          onClick={() => setPreset(id)}
                        >
                          <strong>{item.label}</strong>
                          <span>{item.tag}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className={`landing-canvas-mock is-${activePreset.align} is-${activePreset.position}`}
                  style={{ background: activePreset.surface, color: activePreset.textColor }}
                >
                  <div className="landing-canvas-text" style={{ color: activePreset.textColor }}>
                    <span className="landing-canvas-kicker" style={{ color: activePreset.accent }}>
                      <span
                        className="landing-canvas-kicker-dot"
                        style={{ backgroundColor: activePreset.accent }}
                        aria-hidden="true"
                      />
                      {activePreset.kicker}
                    </span>
                    <h4 style={{ color: activePreset.textColor }}>{activePreset.title}</h4>
                    <p style={{ color: activePreset.textColor }}>{activePreset.subtitle}</p>
                  </div>
                  <div className="landing-canvas-bottle" aria-hidden="true">
                    <div className="landing-bottle-cap" />
                    <div className="landing-bottle-neck" />
                    <div className="landing-bottle-body">
                      <span>30ml</span>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
