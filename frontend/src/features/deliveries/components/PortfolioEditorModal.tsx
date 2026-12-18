import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowsInSimple,
  ArrowsOutSimple,
  BoundingBox,
  DownloadSimple,
} from "@phosphor-icons/react";
import { artworkDownloadFilename, type Artwork, type Delivery } from "@/lib/domain/delivery";
import type { AssetVersion } from "@/lib/api";
import { ArtworkPreview } from "@/features/deliveries/components/ArtworkPreview";
import { LayerInspector } from "@/features/deliveries/components/LayerInspector";

export function PortfolioEditorModal({
  projectId,
  deliveryId,
  draft,
  versions,
  selectedArtworkId,
  onSelectArtwork,
  showPublication,
  onTogglePublication,
  focused,
  onToggleFocused,
  dirty,
  saving,
  locked,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSave,
  onClose,
  onChangeDraft,
  onChangeArtwork,
  isArtworkModified,
  onDownloadArtwork,
  copyButton,
  failureBanner,
  collectionElement,
  openerElement,
}: {
  projectId: string;
  deliveryId: string;
  draft: Delivery;
  versions: AssetVersion[];
  selectedArtworkId: string | null;
  onSelectArtwork: (id: string) => void;
  showPublication: boolean;
  onTogglePublication: (show: boolean) => void;
  focused: boolean;
  onToggleFocused: (next: boolean) => void;
  dirty: boolean;
  saving: boolean;
  locked: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => Promise<boolean>;
  onClose: () => void;
  onChangeDraft: (next: Delivery, coalesceKey?: string) => void;
  onChangeArtwork: (next: Artwork, coalesceKey?: string) => void;
  isArtworkModified: (artwork: Artwork) => boolean;
  onDownloadArtwork: (artwork: Artwork) => void;
  copyButton: ReactNode;
  failureBanner: ReactNode;
  collectionElement: HTMLElement | null;
  openerElement: HTMLElement | null;
}) {
  const workspace = useRef<HTMLElement>(null);
  const [activeLayerId, setActiveLayerId] = useState<string | null>(null);
  const [showGuides, setShowGuides] = useState(true);

  const artwork = draft.artworks.find(
    (item) => item.artwork_id === selectedArtworkId,
  );
  const base = `/api/v1/projects/${projectId}/deliveries/${deliveryId}`;

  useEffect(() => {
    const background = collectionElement?.closest("main");
    const previousInert = background?.inert;
    if (background) background.inert = true;

    const position = () => {
      const header = document.querySelector<HTMLElement>(".topbar");
      workspace.current?.style.setProperty(
        "--editor-top",
        `${header?.getBoundingClientRect().bottom ?? 64}px`,
      );
    };
    position();
    window.addEventListener("resize", position);
    const timer = setTimeout(() => {
      const region = workspace.current;
      (
        region?.querySelector<HTMLElement>("textarea") ??
        region?.querySelector<HTMLElement>("button")
      )?.focus();
    }, 0);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("resize", position);
      if (background) background.inert = previousInert ?? false;
      if (openerElement?.isConnected) {
        openerElement.focus({ preventScroll: true });
      }
    };
  }, [collectionElement, openerElement]);

  function handleSelectLayerFromCanvas(layerId: string) {
    setActiveLayerId(layerId);
    const card = document.getElementById(`inspector-layer-${layerId}`);
    card?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }

  function handleMoveLayer(layerId: string, x: number, y: number) {
    if (!artwork) return;
    onChangeArtwork({
      ...artwork,
      layers: artwork.layers.map((item) =>
        item.layer_id === layerId ? { ...item, x, y } : item,
      ),
    });
  }

  return createPortal(
    <section
      ref={workspace}
      className={`editor-workspace ${showPublication ? "publication-mode" : "layers-mode"} ${focused || !draft.artworks.length ? "focused" : ""}`}
      role="region"
      aria-label="编辑作品集"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
          return;
        }
        const mod = event.metaKey || event.ctrlKey;
        if (!mod) return;
        const lower = event.key.toLowerCase();
        if (lower === "s") {
          event.preventDefault();
          if (dirty && !saving && !locked) void onSave();
        } else if (lower === "z" && !event.shiftKey) {
          const target = event.target as HTMLElement | null;
          if (target?.tagName === "TEXTAREA" || target?.tagName === "INPUT") {
            return;
          }
          event.preventDefault();
          if (!(locked && !saving) && canUndo) onUndo();
        } else if ((lower === "z" && event.shiftKey) || lower === "y") {
          const target = event.target as HTMLElement | null;
          if (target?.tagName === "TEXTAREA" || target?.tagName === "INPUT") {
            return;
          }
          event.preventDefault();
          if (!(locked && !saving) && canRedo) onRedo();
        }
      }}
    >
      <header className="editor-toolbar">
        <button type="button" onClick={onClose}>
          <ArrowLeft size={17} />
          返回结果
        </button>
        <h2>{draft.title}</h2>
        <span
          className={`editor-save-state${dirty ? " is-dirty" : ""}`}
          role="status"
        >
          {saving ? "保存中…" : dirty ? "未保存" : "已保存"}
        </span>
        <span className="spacer" />
        <button
          type="button"
          aria-label="撤销编辑"
          title="撤销 (⌘Z)"
          disabled={(locked && !saving) || !canUndo}
          onClick={onUndo}
        >
          <ArrowCounterClockwise size={19} />
        </button>
        <button
          type="button"
          aria-label="重做编辑"
          title="重做 (⇧⌘Z)"
          disabled={(locked && !saving) || !canRedo}
          onClick={onRedo}
        >
          <ArrowClockwise size={19} />
        </button>
        <button
          type="button"
          className="primary"
          aria-label="保存作品集"
          title="保存 (⌘S)"
          disabled={!dirty || saving || locked}
          onClick={() => void onSave()}
        >
          保存
        </button>
      </header>
      <div className="editor-tabs" role="tablist" aria-label="编辑内容">
        {[
          { label: "发布正文", value: true },
          { label: "画面文字", value: false },
        ].map((tab) => (
          <button
            key={tab.label}
            type="button"
            role="tab"
            id={`editor-tab-${tab.value}`}
            aria-selected={showPublication === tab.value}
            aria-controls="editor-panel"
            tabIndex={showPublication === tab.value ? 0 : -1}
            onClick={() => {
              onTogglePublication(tab.value);
              onToggleFocused(false);
            }}
            onKeyDown={(event) => {
              if (
                ["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              ) {
                event.preventDefault();
                const next =
                  event.key === "Home"
                    ? true
                    : event.key === "End"
                      ? false
                      : !showPublication;
                onTogglePublication(next);
                onToggleFocused(false);
                document.getElementById(`editor-tab-${next}`)?.focus();
              }
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div className="editor-feedback">{failureBanner}</div>
      <div
        id="editor-panel"
        className="editor-content"
        role="tabpanel"
        aria-labelledby={`editor-tab-${showPublication}`}
      >
        <div className="editor-writing-pane">
          <div className="editor-pane-heading">
            <h3>{showPublication ? "发布正文" : "画面文字"}</h3>
            {showPublication && draft.artworks.length > 0 && (
              <button
                type="button"
                className="quiet"
                aria-pressed={focused}
                onClick={() => onToggleFocused(!focused)}
              >
                {focused ? (
                  <ArrowsInSimple size={19} />
                ) : (
                  <ArrowsOutSimple size={19} />
                )}
                {focused ? "退出专注" : "专注编辑"}
              </button>
            )}
          </div>
          {showPublication ? (
            <>
              <textarea
                className="publication-editor"
                aria-label="发布正文"
                maxLength={20000}
                disabled={locked && !saving}
                value={draft.publication_text}
                onChange={(event) =>
                  onChangeDraft(
                    { ...draft, publication_text: event.target.value },
                    "publication-text",
                  )
                }
              />
              <footer className="publication-editor-footer">
                {copyButton}
                <span>{draft.publication_text.length} 字</span>
              </footer>
            </>
          ) : artwork ? (
            <LayerInspector
              artwork={artwork}
              activeLayerId={activeLayerId}
              disabled={locked && !saving}
              onSelectLayer={setActiveLayerId}
              onChangeArtwork={onChangeArtwork}
            />
          ) : null}
        </div>
        <aside className="editor-preview-pane" hidden={focused || !artwork}>
          {artwork ? (
            <>
              <div className="editor-pane-heading">
                <h3>效果图</h3>
                <div className="editor-preview-controls">
                  {!showPublication && artwork.layers.length > 0 && (
                    <button
                      type="button"
                      className="quiet"
                      aria-pressed={showGuides}
                      title="显示或隐藏可拖拽的文字位置参考框"
                      onClick={() => setShowGuides((value) => !value)}
                    >
                      <BoundingBox size={16} />
                      {showGuides ? "隐藏定位框" : "拖拽定位"}
                    </button>
                  )}
                  <select
                    aria-label="切换作品"
                    value={selectedArtworkId ?? ""}
                    onChange={(event) => {
                      onSelectArtwork(event.target.value);
                      setActiveLayerId(null);
                    }}
                  >
                    {draft.artworks.map((item) => (
                      <option key={item.artwork_id} value={item.artwork_id}>
                        {item.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="editor-main-preview">
                <ArtworkPreview
                  projectId={projectId}
                  delivery={draft}
                  artwork={artwork}
                  modified={isArtworkModified(artwork)}
                  interactive={
                    !showPublication && showGuides
                      ? {
                          activeLayerId,
                          locked: locked && !saving,
                          onSelectLayer: handleSelectLayerFromCanvas,
                          onMoveLayer: handleMoveLayer,
                        }
                      : undefined
                  }
                />
              </div>
              <div className="collection-thumbnails">
                {draft.artworks.map((item) => (
                  <button
                    type="button"
                    key={item.artwork_id}
                    aria-pressed={item.artwork_id === selectedArtworkId}
                    onClick={() => {
                      onSelectArtwork(item.artwork_id);
                      setActiveLayerId(null);
                    }}
                  >
                    <ArtworkPreview
                      projectId={projectId}
                      delivery={draft}
                      artwork={item}
                      modified={isArtworkModified(item)}
                    />
                    <span>{item.title}</span>
                  </button>
                ))}
              </div>
              <div className="editor-download">
                <select
                  disabled={locked && !saving}
                  aria-label="作品版本"
                  value={artwork.asset_version_id}
                  onChange={(event) =>
                    onChangeArtwork({
                      ...artwork,
                      asset_version_id: event.target.value,
                    })
                  }
                >
                  {versions
                    .filter(
                      (item) =>
                        item.role === "generated" &&
                        item.asset_id ===
                          versions.find(
                            (version) =>
                              version.asset_version_id ===
                              artwork.asset_version_id,
                          )?.asset_id,
                    )
                    .map((item, index) => (
                      <option
                        key={item.asset_version_id}
                        value={item.asset_version_id}
                      >
                        V{index + 1}
                      </option>
                    ))}
                </select>
                <a
                  className="button"
                  href={`${base}/artworks/${artwork.artwork_id}/content?revision=${draft.revision}`}
                  download={artworkDownloadFilename(artwork)}
                  onClick={(event) => {
                    event.preventDefault();
                    onDownloadArtwork(artwork);
                  }}
                >
                  <DownloadSimple size={17} />
                  下载图片
                </a>
              </div>
            </>
          ) : null}
        </aside>
      </div>
    </section>,
    document.body,
  );
}
