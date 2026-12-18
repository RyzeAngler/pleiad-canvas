import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Copy,
  DownloadSimple,
  ImageSquare,
  PencilSimple,
  TextT,
} from "@phosphor-icons/react";
import { artworkDownloadFilename, type Artwork, type Delivery } from "@/lib/domain/delivery";
import { write, type AssetVersion, type Pending } from "@/lib/api";
import { useDeliveryDraft } from "@/features/deliveries/hooks/useDeliveryDraft";
import { ArtworkPreview } from "@/features/deliveries/components/ArtworkPreview";
import { PortfolioEditorModal } from "@/features/deliveries/components/PortfolioEditorModal";

export function DeliverableCollection({
  delivery,
  projectId,
  versions,
  execute,
  locked,
  children,
}: {
  delivery: Delivery;
  projectId: string;
  versions: AssetVersion[];
  execute: (operation: Pending) => Promise<boolean>;
  locked: boolean;
  children?: ReactNode;
}) {
  const {
    draft,
    latest,
    dirty,
    touched,
    conflict,
    saving,
    warning,
    setWarning,
    canUndo,
    canRedo,
    change,
    changeArtwork,
    undo,
    redo,
    save,
    flush,
    reloadSavedVersion,
    isArtworkModified,
  } = useDeliveryDraft(projectId, delivery, execute, locked);

  const [selected, select] = useState<string | null>(null);
  const [publication, setPublication] = useState(false);
  const [editing, setEditing] = useState(false);
  const [focused, setFocused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const [copied, setCopied] = useState(false);

  const collection = useRef<HTMLElement>(null);
  const publicationPreview = useRef<HTMLParagraphElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(copyTimer.current), []);

  useLayoutEffect(() => {
    const preview = publicationPreview.current;
    if (!preview) return;
    const measure = () =>
      setOverflowing(
        preview.scrollHeight > 160 ||
          draft.publication_text.split("\n").length > 6,
      );
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(preview);
    return () => observer.disconnect();
  }, [draft.publication_text]);

  async function downloadCollection() {
    if (!(await flush())) return;
    try {
      const receipt = await write({
        path: `/projects/${projectId}/exports`,
        body: {
          command_id: crypto.randomUUID(),
          delivery_id: delivery.delivery_id,
          execution_id: delivery.execution_id,
        },
      });
      if (typeof receipt.result.download_url !== "string") {
        throw new Error("下载地址缺失");
      }
      const anchor = document.createElement("a");
      anchor.href = receipt.result.download_url;
      anchor.download = "";
      anchor.click();
    } catch (failure) {
      setWarning(String(failure));
    }
  }

  function downloadArtwork(artwork: Artwork) {
    const base = `/api/v1/projects/${projectId}/deliveries/${delivery.delivery_id}`;
    void flush().then((ok) => {
      if (!ok) return;
      const anchor = document.createElement("a");
      anchor.href = `${base}/artworks/${artwork.artwork_id}/content?revision=${latest.current.revision}`;
      anchor.download = artworkDownloadFilename(artwork);
      anchor.click();
    });
  }

  function openEditor(id: string | null, showPublication: boolean) {
    opener.current = document.activeElement as HTMLElement | null;
    select(id ?? draft.artworks[0]?.artwork_id ?? null);
    setPublication(showPublication);
    setFocused(false);
    setEditing(true);
  }

  function closeEditor() {
    if (touched && dirty && !conflict && !locked && !saving) {
      void flush();
    }
    setEditing(false);
  }

  async function copyPublication() {
    try {
      await navigator.clipboard.writeText(draft.publication_text);
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setWarning("复制失败，请选中正文复制");
    }
  }

  const failure = (
    <>
      {conflict && (
        <p className="error">
          作品集已更新，当前编辑草稿已保留。
          <button type="button" onClick={reloadSavedVersion}>
            载入已保存版本
          </button>
        </p>
      )}
      {warning && (
        <p role="alert" className="error">
          {warning}
        </p>
      )}
    </>
  );

  const copyButton = (
    <button type="button" onClick={() => void copyPublication()}>
      <Copy size={17} />
      {copied ? "已复制" : "复制正文"}
    </button>
  );

  return (
    <>
      <section
        ref={collection}
        className="deliverable-collection"
        aria-label="作品集"
        aria-hidden={editing || undefined}
      >
        <header className="collection-heading">
          <h2>{draft.title}</h2>
          <span className="spacer" />
          {dirty && (
            <button
              type="button"
              disabled={locked && !saving}
              onClick={() => void save()}
            >
              {saving ? "保存中…" : "保存作品集"}
            </button>
          )}
          <button type="button" onClick={() => void downloadCollection()}>
            <DownloadSimple size={17} />
            下载整套
          </button>
        </header>
        {!editing && failure}
        <div className="collection-overview">
          <div className="collection-section-heading">
            <h3>
              <TextT size={20} />
              文案
            </h3>
            <div className="collection-copy-actions">
              {copyButton}
              <button type="button" onClick={() => openEditor(null, true)}>
                <PencilSimple size={16} />
                编辑文案
              </button>
            </div>
          </div>
          <div className="collection-copy-summary">
            <div>
              {draft.artworks[0]?.layers
                .filter((layer) => layer.kind !== "selling_point")
                .map((layer) =>
                  layer.kind === "title" ? (
                    <h3 key={layer.layer_id}>{layer.text}</h3>
                  ) : (
                    <p key={layer.layer_id}>{layer.text}</p>
                  ),
                )}
            </div>
            <div>
              <p
                ref={publicationPreview}
                className={`publication-preview ${expanded ? "expanded" : ""}`}
              >
                {draft.publication_text}
              </p>
              {overflowing && (
                <button
                  type="button"
                  className="publication-expand"
                  aria-expanded={expanded}
                  onClick={() => setExpanded(!expanded)}
                >
                  {expanded ? "收起正文" : "展开正文"}
                </button>
              )}
            </div>
          </div>
          {draft.artworks.length > 0 && (
            <h3 className="collection-section-heading">
              <ImageSquare size={20} />
              效果图
            </h3>
          )}
          <div className="collection-grid">
            {draft.artworks.map((item) => (
              <button
                type="button"
                key={item.artwork_id}
                onClick={() => openEditor(item.artwork_id, false)}
              >
                <ArtworkPreview
                  projectId={projectId}
                  delivery={draft}
                  artwork={item}
                  modified={isArtworkModified(item)}
                />
                <span>
                  <PencilSimple size={15} />
                  {item.title}
                </span>
              </button>
            ))}
          </div>
        </div>
        {children && <div className="collection-process">{children}</div>}
      </section>
      {editing && (
        <PortfolioEditorModal
          projectId={projectId}
          deliveryId={delivery.delivery_id}
          draft={draft}
          versions={versions}
          selectedArtworkId={selected}
          onSelectArtwork={select}
          showPublication={publication}
          onTogglePublication={setPublication}
          focused={focused}
          onToggleFocused={setFocused}
          dirty={dirty}
          saving={saving}
          locked={locked}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={undo}
          onRedo={redo}
          onSave={save}
          onClose={closeEditor}
          onChangeDraft={change}
          onChangeArtwork={changeArtwork}
          isArtworkModified={isArtworkModified}
          onDownloadArtwork={downloadArtwork}
          copyButton={copyButton}
          failureBanner={failure}
          collectionElement={collection.current}
          openerElement={opener.current}
        />
      )}
    </>
  );
}
