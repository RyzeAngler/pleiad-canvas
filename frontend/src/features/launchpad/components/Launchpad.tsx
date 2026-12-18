import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowRight, SlidersHorizontal, TextAa } from "@phosphor-icons/react";
import { BrandMark } from "@/components/BrandMark";
import type { CreditSummary } from "@/lib/domain/auth";
import { useLaunchpad } from "@/features/launchpad/hooks/useLaunchpad";
import { useLaunchpadDrop } from "@/features/launchpad/hooks/useLaunchpadDrop";
import { countConfiguredSettings } from "@/features/launchpad/model/launchpad-draft";
import { LaunchpadAssets } from "@/features/launchpad/components/LaunchpadAssets";
import { LaunchpadIntent } from "@/features/launchpad/components/LaunchpadIntent";
import { LaunchpadSetupPanel } from "@/features/launchpad/components/LaunchpadSetupPanel";
import { LaunchRecipes } from "@/features/launchpad/components/LaunchRecipes";
import { LaunchpadDropOverlay } from "@/features/launchpad/components/LaunchpadDropOverlay";
import "./launchpad.css";

const ignoreCreditRefresh = async () => undefined;

export function Launchpad({
  onProjectChange,
  credits,
  onCreditsChanged = ignoreCreditRefresh,
}: {
  onProjectChange: () => Promise<void>;
  credits?: CreditSummary;
  onCreditsChanged?: () => Promise<void>;
}) {
  const insufficientCredits =
    credits !== undefined &&
    !credits.unlimited &&
    credits.remaining !== null &&
    credits.remaining < credits.cost_turn;
  const launchpad = useLaunchpad(onProjectChange, insufficientCredits, onCreditsChanged);
  const { state, assets, busy, locked } = launchpad;
  const input = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  const location = useLocation();
  const drag = useLaunchpadDrop(launchpad.addFiles, busy);

  useEffect(() => {
    input.current?.focus();
  }, [location.key]);

  const configuredCount = countConfiguredSettings(state);
  const showNameStrip =
    state.expanded || assets.length > 0 || Boolean(state.recipeId) || Boolean(state.projectName.trim()) || locked;

  return (
    <>
      <header className="launchpad-heading">
        <h1 className="launchpad-wordmark">
          <BrandMark size={28} className="launchpad-brand-mark" />
          <span>Pleiad</span>
          <span className="launchpad-wordmark-sub">Canvas</span>
        </h1>
      </header>
      <form
        className="launchpad"
        aria-label="统一创作舱"
        onSubmit={(event) => {
          event.preventDefault();
          if (!insufficientCredits)
            void launchpad.launch({ sendInitialMessage: true });
        }}
        onPaste={(event) => {
          const files = Array.from(event.clipboardData.files);
          if (files.length) {
            event.preventDefault();
            launchpad.addFiles(files, "product");
          }
        }}
      >
        {showNameStrip && (
          <div className="launchpad-name">
            <label>
              <span>项目名称</span>
              <input
                aria-label="创作项目名"
                disabled={busy || locked}
                maxLength={200}
                value={state.projectName}
                placeholder="留空则根据创作需求自动生成项目名称"
                onChange={(event) => launchpad.update({ projectName: event.target.value })}
              />
            </label>
            <button type="button" disabled={busy || locked} onClick={launchpad.suggestName}>
              <TextAa size={12} weight="bold" aria-hidden="true" />
              自动命名
            </button>
          </div>
        )}
        {assets.length > 0 && (
          <LaunchpadAssets
            assets={assets}
            busy={busy}
            locked={locked}
            onAdd={launchpad.addFiles}
            onCycle={launchpad.cycleRole}
            onRemove={launchpad.removeAsset}
          />
        )}
        <textarea
          id="launchpad-prompt"
          ref={input}
          rows={2}
          aria-label="首页创作需求"
          className="launchpad-prompt"
          maxLength={20000}
          disabled={busy || locked}
          value={state.text}
          placeholder="描述商品与创作需求，按 Enter 开始（Shift + Enter 换行）… 支持直接拖拽/粘贴图片"
          onChange={(event) => launchpad.update({ text: event.target.value })}
          onCompositionStart={() => {
            composing.current = true;
          }}
          onCompositionEnd={() => {
            composing.current = false;
          }}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              !composing.current &&
              event.keyCode !== 229
            ) {
              event.preventDefault();
              if (!insufficientCredits)
                event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="launchpad-controls">
          {!assets.length && (
            <LaunchpadAssets
              assets={assets}
              busy={busy}
              locked={locked}
              onAdd={launchpad.addFiles}
              onCycle={launchpad.cycleRole}
              onRemove={launchpad.removeAsset}
            />
          )}
          <LaunchpadIntent state={state} disabled={busy || locked} onChange={launchpad.update} />
          <div className="launchpad-submit-actions">
            <button
              type="button"
              className={`launchpad-setup-toggle${state.expanded || configuredCount > 0 ? " is-active" : ""}`}
              aria-expanded={state.expanded}
              aria-controls="launchpad-settings"
              onClick={() => launchpad.update({ expanded: !state.expanded })}
              disabled={busy}
            >
              <SlidersHorizontal size={14} aria-hidden="true" />
              <span>创作设定</span>
              {configuredCount > 0 && <span className="launchpad-count">{configuredCount}</span>}
            </button>
            <button
              type="submit"
              className="primary launchpad-launch-btn"
              disabled={insufficientCredits || busy || (!state.text.trim() && !assets.length && !locked)}
            >
              <span>{busy ? "正在准备…" : locked ? "重试原请求" : "开始创作"}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
        {insufficientCredits && (
          <p className="credit-low-notice" role="status">
            当前模型积分不足，无法继续发起模型创作，但仍可自由浏览项目、编辑图文并导出 ZIP
          </p>
        )}
        {state.expanded && (
          <LaunchpadSetupPanel
            state={state}
            disabled={busy || locked}
            busy={busy}
            canCreateOnly={launchpad.canCreateOnly}
            onChange={launchpad.update}
            onCreateOnly={() => {
              void launchpad.launch({ sendInitialMessage: false });
            }}
          />
        )}
        {launchpad.error && (
          <p className="error launchpad-feedback" role="alert">
            {launchpad.error}
          </p>
        )}
        {launchpad.warning && (
          <p role="status" className="launchpad-warning">
            {launchpad.warning}
          </p>
        )}
        {launchpad.missing.length > 0 && (
          <p role="status" className="launchpad-warning">
            待重新选择：{launchpad.missing.map((asset) => asset.name).join("、")}
          </p>
        )}
        {launchpad.target && (
          <Link className="launchpad-resume" to={`/projects/${launchpad.target}`}>
            查看已创建项目
            <ArrowRight size={13} aria-hidden="true" />
          </Link>
        )}
      </form>
      <LaunchRecipes
        activeId={state.recipeId}
        disabled={busy || locked}
        onSelect={(recipe) => {
          launchpad.applyRecipe(recipe);
          input.current?.focus();
        }}
      />
      {drag.dragging && <LaunchpadDropOverlay onCancel={drag.cancel} onDrop={drag.drop} />}
    </>
  );
}
