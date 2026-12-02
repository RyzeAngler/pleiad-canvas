import { useState } from "react";
import {
  ArrowRight,
  Crosshair,
  Eye,
  GitBranch,
  Images,
  Package,
  ShieldCheck,
  SlidersHorizontal,
  Stack,
} from "@phosphor-icons/react";
import { BrandMark } from "../../../shared/ui/BrandMark";
import type { AuthUser } from "../../auth/types";
import { HeroShowcase } from "./HeroShowcase";
import { LoginModal } from "./LoginModal";
import "./landing.css";

const CAPABILITIES = [
  {
    id: "anchors",
    tone: "violet" as const,
    icon: Crosshair,
    title: "商品与风格视觉锚点",
    desc: "显式区分商品原图、风格参考与人物参考，子 Agent 预先提取包装材质、结构细节与安全留白，并在发起前锁定已核实商品事实与品牌禁忌。",
  },
  {
    id: "audit",
    tone: "amber" as const,
    icon: ShieldCheck,
    title: "独立视觉审稿自检",
    desc: "成图先由独立视觉审稿子 Agent 逐项核对构图、比例与商品还原度；捕获偏差后自动触发重绘并复审通过，避免不合格素材流出。",
  },
  {
    id: "layers",
    tone: "emerald" as const,
    icon: Stack,
    title: "非破坏式图层与导出",
    desc: "底图与文字图层彻底解耦，通过确定性 Pillow 引擎实时调整字号、配色与位置预设并支持撤销，无需重绘底图即可一键导出整套 ZIP。",
  },
];

const WORKFLOW_STEPS = [
  {
    step: "01",
    icon: Images,
    title: "上传原图与规范",
    desc: "拖入商品实拍、风格或人物参考，套用上新模板并锁定已核实卖点与品牌禁用红线。",
  },
  {
    step: "02",
    icon: GitBranch,
    title: "并行锚点与文案",
    desc: "主控 Agent 调度并行子 Agent 提取外观锚点清单，并同步生成多渠道合规发布文案。",
  },
  {
    step: "03",
    icon: ShieldCheck,
    title: "独立审稿自动返修",
    desc: "视觉审稿子 Agent 对照原图核验比例与质感，检出瑕疵自动重绘复审，全程留痕可查。",
  },
  {
    step: "04",
    icon: Package,
    title: "图层精修一键导出",
    desc: "在解耦编辑器中实时微调叠字与发布正文，支持单张 PNG 下载或打包导出含清单的整套 ZIP。",
  },
];

export function LandingPage({
  authenticated,
  user,
  initialLoginOpen = false,
  loginNotice,
  onLogin,
  onEnterWorkspace,
}: {
  authenticated: boolean;
  user: AuthUser | null;
  initialLoginOpen?: boolean;
  loginNotice?: string;
  onLogin: (username: string, password: string) => Promise<AuthUser>;
  onEnterWorkspace: () => void;
}) {
  const [loginOpen, setLoginOpen] = useState(initialLoginOpen);

  function handlePrimaryAction() {
    if (authenticated) {
      onEnterWorkspace();
      return;
    }
    setLoginOpen(true);
  }

  return (
    <div className="landing-page">
      <header className="landing-nav">
        <div className="landing-nav-inner">
          <a href="#top" className="landing-brand" aria-label="Pleiad Canvas 首页">
            <span className="landing-brand-icon" aria-hidden="true">
              <BrandMark size={32} />
            </span>
            <span className="landing-brand-name">Pleiad Canvas</span>
            <span className="landing-brand-sub">视觉创作台</span>
          </a>

          <nav className="landing-nav-links" aria-label="页面导航">
            <a href="#preview">/效果预览</a>
            <a href="#capabilities">/核心能力</a>
            <a href="#roles">/角色权限</a>
            <a href="#workflow">/协作闭环</a>
          </nav>

          <button
            type="button"
            className="landing-nav-cta"
            onClick={handlePrimaryAction}
          >
            {authenticated ? (
              <>
                <span>进入工作台</span>
                <ArrowRight size={14} aria-hidden="true" />
              </>
            ) : (
              "登录"
            )}
          </button>
        </div>
      </header>

      <main id="top" className="landing-main">
        <section className="landing-hero">
          <div className="landing-eyebrow-pill">
            <span className="landing-eyebrow-dot" aria-hidden="true" />
            <span>电商与内容营销多 Agent 工作台</span>
          </div>

          <h1 className="landing-headline">
            <span>告别反复返工</span>
            <span className="landing-headline-accent">视觉与文案一步成稿</span>
          </h1>

          <p className="landing-subtitle">
            面向电商上新与内容营销的多 Agent 视觉创作工作台——从商品实拍图与品牌规范出发，并行完成视觉锚点核对、合规文案、独立审稿自检与非破坏式图层排版
          </p>

          <div className="landing-hero-actions">
            <button
              type="button"
              className="landing-btn-primary"
              onClick={handlePrimaryAction}
            >
              <span>
                {authenticated
                  ? `进入工作台（${user?.display_name ?? "已登录"}）`
                  : "登录工作台"}
              </span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
            <a href="#capabilities" className="landing-btn-secondary">
              了解核心功能
            </a>
          </div>

          <HeroShowcase />
        </section>

        <section id="capabilities" className="landing-section">
          <div className="landing-section-head">
            <p className="landing-kicker">01 / CORE CAPABILITIES</p>
            <h2>把多 Agent 视觉生产与合规审稿跑成闭环</h2>
            <p>
              电商视觉返工常来自主体走形、文案违规与图文锁死，Pleiad Canvas 把视觉锚点提取、独立审稿复核与解耦排版做成同一套可追溯工作流
            </p>
          </div>

          <div className="landing-cap-grid">
            {CAPABILITIES.map((item) => {
              const Icon = item.icon;
              return (
                <article key={item.id} className="landing-bento-card">
                  <div className={`landing-icon-badge is-${item.tone}`} aria-hidden="true">
                    <Icon size={20} weight="duotone" />
                  </div>
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                </article>
              );
            })}
          </div>
        </section>

        <section id="roles" className="landing-section">
          <div className="landing-section-head">
            <p className="landing-kicker">02 / ROLE ISOLATION</p>
            <h2>完整工作区体验，按角色隔离额度与配置权限</h2>
            <p>
              两类账号都能自由创建、编辑与导出项目；模型积分额度和模型配置权限由后端会话安全区分
            </p>
          </div>

          <div className="landing-role-grid">
            <article className="landing-bento-card landing-role-card">
              <div className="landing-role-top">
                <span className="landing-role-pill is-emerald">
                  <Eye size={14} weight="duotone" aria-hidden="true" />
                  访客体验账号
                </span>
                <span className="landing-role-code">GUEST</span>
              </div>
              <h3>完整使用创作工作区，按额度体验模型能力</h3>
              <ul className="landing-role-list is-emerald">
                <li>完整访问项目工作区，可新建、上传、对话、编辑图文并导出 ZIP</li>
                <li>使用独立模型积分额度，余额与每轮对话、每张生图成本清晰可见</li>
                <li>可查看已遮罩的模型设置与运行状态，但不能修改配置或凭据</li>
              </ul>
            </article>

            <article className="landing-bento-card landing-role-card">
              <div className="landing-role-top">
                <span className="landing-role-pill is-violet">
                  <SlidersHorizontal size={14} weight="duotone" aria-hidden="true" />
                  工作区管理员
                </span>
                <span className="landing-role-code">ADMIN</span>
              </div>
              <h3>无限模型积分，统一管理工作区与模型服务</h3>
              <ul className="landing-role-list is-violet">
                <li>拥有完整工作区能力，模型对话与生图积分不设上限</li>
                <li>完整配置文本、视觉与图片模型，测试并切换当前启用版本</li>
                <li>管理服务地址、运行参数与加密凭据，统一维护模型连接</li>
              </ul>
            </article>
          </div>
        </section>

        <section id="workflow" className="landing-section">
          <div className="landing-workflow-panel">
            <div className="landing-workflow-head">
              <div>
                <p className="landing-kicker">03 / WORKFLOW</p>
                <h2>从实拍原图到成套交付的连贯流程</h2>
              </div>
              <button
                type="button"
                className="landing-btn-primary"
                onClick={handlePrimaryAction}
              >
                <span>{authenticated ? "打开工作台" : "登录体验完整流程"}</span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="landing-step-grid">
              {WORKFLOW_STEPS.map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.step} className="landing-step-card">
                    <div className="landing-step-top">
                      <span className="landing-step-num">{item.step}</span>
                      <Icon size={16} className="landing-step-icon" aria-hidden="true" />
                    </div>
                    <h3>{item.title}</h3>
                    <p>{item.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="landing-footer-inner">
          <div className="landing-footer-brand">
            <span className="landing-brand-icon is-sm" aria-hidden="true">
              <BrandMark size={24} />
            </span>
            <strong>Pleiad Canvas</strong>
            <span className="landing-footer-sep">·</span>
            <span>多 Agent 电商视觉创作工作台</span>
          </div>
          <span className="landing-footer-meta">
            Built on Pleiad SDK · Ready for Tencent CloudBase
          </span>
        </div>
      </footer>

      <LoginModal
        open={loginOpen}
        notice={loginNotice}
        onClose={() => setLoginOpen(false)}
        onSubmit={onLogin}
      />
    </div>
  );
}
