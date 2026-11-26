import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Artwork, Delivery } from "../model/delivery";
import { read } from "../../../shared/api/index";

const previewRequests = new Map<string, Promise<Blob>>();

const layerShortLabels: Record<Artwork["layers"][number]["kind"], string> = {
  title: "标题",
  subtitle: "副标题",
  selling_point: "卖点",
};

interface InteractiveLayerProps {
  activeLayerId: string | null;
  locked: boolean;
  onSelectLayer: (layerId: string) => void;
  onMoveLayer: (layerId: string, x: number, y: number) => void;
}

export function ArtworkPreview({
  projectId,
  delivery,
  artwork,
  modified = true,
  interactive,
}: {
  projectId: string;
  delivery: Delivery;
  artwork: Artwork;
  /** Skip POST /previews when the artwork matches the already-saved revision. */
  modified?: boolean;
  interactive?: InteractiveLayerProps;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [loadedImageSrc, setLoadedImageSrc] = useState("");
  const [failedImageSrc, setFailedImageSrc] = useState("");
  const [rendered, setRendered] = useState<Artwork | null>(modified ? null : artwork);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragState = useRef<{
    layerId: string;
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    width: number;
    height: number;
  } | null>(null);
  const [dragOffset, setDragOffset] = useState<{
    layerId: string;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (!modified) {
      setUrl("");
      setRendered(artwork);
      setError("");
      return;
    }
    const controller = new AbortController();
    let objectUrl = "";
    const timer = setTimeout(async () => {
      try {
        const session = await read<{ csrf_token: string }>(
          "/session",
          controller.signal,
        );
        const path = `/api/v1/projects/${projectId}/deliveries/${delivery.delivery_id}/artworks/${artwork.artwork_id}/previews`;
        const body = JSON.stringify({ artwork });
        const cacheKey = path + body;
        let request = previewRequests.get(cacheKey);
        if (!request) {
          request = fetch(path, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Canvas-CSRF": session.csrf_token,
            },
            body,
          }).then(async (response) => {
            if (!response.ok) {
              const failure = await response.json().catch(() => null);
              throw new Error(failure?.error?.message ?? "图片预览暂时不可用");
            }
            return response.blob();
          });
          previewRequests.set(cacheKey, request);
          if (previewRequests.size > 48) {
            previewRequests.delete(previewRequests.keys().next().value!);
          }
          void request.catch(() => previewRequests.delete(cacheKey));
        }
        const blob = await request;
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        if (!controller.signal.aborted) {
          setUrl(objectUrl);
          setRendered(artwork);
          setError("");
        }
      } catch (failure) {
        if (!controller.signal.aborted) setError(String(failure));
      }
    }, 120);
    return () => {
      clearTimeout(timer);
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [projectId, delivery.delivery_id, artwork, modified]);

  const savedContentSrc = `/api/v1/projects/${projectId}/deliveries/${delivery.delivery_id}/artworks/${artwork.artwork_id}/content?revision=${delivery.revision}`;
  const imageSrc = modified && url ? url : savedContentSrc;
  const imageState = loadedImageSrc === imageSrc
    ? "loaded"
    : failedImageSrc === imageSrc
      ? "error"
      : "loading";
  const isUpdating = modified && rendered !== artwork && !error;

  function beginDrag(
    event: PointerEvent<HTMLButtonElement>,
    layer: Artwork["layers"][number],
  ) {
    if (!interactive || interactive.locked || event.button !== 0) return;
    event.stopPropagation();
    interactive.onSelectLayer(layer.layer_id);
    event.currentTarget.setPointerCapture(event.pointerId);
    dragState.current = {
      layerId: layer.layer_id,
      startClientX: event.clientX,
      startClientY: event.clientY,
      originX: layer.x,
      originY: layer.y,
      width: layer.width,
      height: layer.height,
    };
  }

  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const activeDrag = dragState.current;
    const stage = stageRef.current;
    if (!activeDrag || !stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dx = (event.clientX - activeDrag.startClientX) / rect.width;
    const dy = (event.clientY - activeDrag.startClientY) / rect.height;
    const nextX = Math.max(0, Math.min(1 - activeDrag.width, activeDrag.originX + dx));
    const nextY = Math.max(0, Math.min(1 - activeDrag.height, activeDrag.originY + dy));
    setDragOffset({
      layerId: activeDrag.layerId,
      x: Number(nextX.toFixed(4)),
      y: Number(nextY.toFixed(4)),
    });
  }

  function endDrag() {
    const activeDrag = dragState.current;
    dragState.current = null;
    if (
      activeDrag &&
      dragOffset &&
      dragOffset.layerId === activeDrag.layerId &&
      (Math.abs(dragOffset.x - activeDrag.originX) > 0.002 ||
        Math.abs(dragOffset.y - activeDrag.originY) > 0.002)
    ) {
      interactive?.onMoveLayer(activeDrag.layerId, dragOffset.x, dragOffset.y);
    }
    setDragOffset(null);
  }

  return (
    <div
      className={`artwork-preview${interactive ? " is-interactive" : ""}`}
      aria-busy={isUpdating || imageState === "loading"}
      data-image-state={imageState}
    >
      {imageState === "loading" && (
        <span className="progressive-image-placeholder" role="status">
          正在加载作品预览
        </span>
      )}
      <div className="artwork-stage" ref={stageRef}>
        <img
          src={imageSrc}
          alt={artwork.title}
          className="progressive-image"
          data-image-state={imageState}
          draggable={false}
          onLoad={() => {
            setLoadedImageSrc(imageSrc);
            setFailedImageSrc("");
          }}
          onError={() => {
            setLoadedImageSrc("");
            setFailedImageSrc(imageSrc);
          }}
        />
        {interactive && imageState === "loaded" && artwork.layers.length > 0 && (
          <div className="canvas-layer-guides" aria-label="画布图层定位层">
            {artwork.layers.map((layer) => {
              const isDragging = dragOffset?.layerId === layer.layer_id;
              const left = (isDragging ? dragOffset.x : layer.x) * 100;
              const top = (isDragging ? dragOffset.y : layer.y) * 100;
              const isActive = interactive.activeLayerId === layer.layer_id;
              return (
                <button
                  key={layer.layer_id}
                  type="button"
                  className={`canvas-layer-box${isActive ? " is-active" : ""}${isDragging ? " is-dragging" : ""}`}
                  style={{
                    left: `${left}%`,
                    top: `${top}%`,
                    width: `${layer.width * 100}%`,
                    height: `${layer.height * 100}%`,
                  }}
                  title={`拖拽调整${layerShortLabels[layer.kind]}位置`}
                  aria-label={`画布图层：${layerShortLabels[layer.kind]}`}
                  onPointerDown={(event) => beginDrag(event, layer)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                >
                  <span className="canvas-layer-tag">
                    {layerShortLabels[layer.kind]}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      {imageState === "error" && (
        <span className="progressive-image-error" role="alert">
          作品预览加载失败
        </span>
      )}
      {isUpdating && (
        <span className="preview-updating" role="status">
          更新预览…
        </span>
      )}
      {error && (
        <span className="preview-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
