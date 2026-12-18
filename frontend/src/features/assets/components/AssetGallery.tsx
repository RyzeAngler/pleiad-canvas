import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Check, X, CaretDown } from "@phosphor-icons/react";
import { type AssetVersion, type Pending, type Snapshot } from "@/lib/api";
import { contentUrl } from "@/lib/domain/assets";
import { AssetEditor } from "@/features/assets/components/AssetEditor";
import { ProgressiveImage } from "@/features/assets/components/ProgressiveImage";
import type { AnnotationRef } from "@/lib/domain/annotations";
import { comparisonSourceLabel, versionLabel, visibleImages } from "@/lib/domain/image-presentation";
export function AssetGallery({
  projectId,
  versions: suppliedVersions,
  snapshot,
  selectedVersionId,
  locked,
  execute,
  onReference,
  title,
}: {
  projectId: string;
  versions: AssetVersion[];
  snapshot: Snapshot;
  selectedVersionId?: string;
  locked: boolean;
  execute: (operation: Pending) => Promise<boolean>;
  onReference: (id: string, annotations?: AnnotationRef) => void;
  title: string;
}) {
  const versions = suppliedVersions.filter((v) => v.role === "generated");
  const navigate = useNavigate();
  const location = useLocation();
  const [selected, setSelected] = useState(
    selectedVersionId &&
      versions.some((v) => v.asset_version_id === selectedVersionId)
      ? selectedVersionId
      : versions[0]?.asset_version_id,
  );
  useEffect(() => {
    if (
      selectedVersionId &&
      versions.some((v) => v.asset_version_id === selectedVersionId)
    )
      setSelected(selectedVersionId);
  }, [selectedVersionId, versions]);
  const [all, setAll] = useState(false);
  const [comparing, setComparing] = useState(false);
  const version =
    versions.find((v) => v.asset_version_id === selected) ?? versions[0];
  const related = snapshot.asset_versions.filter(
    (v) => v.asset_id === version?.asset_id,
  );
  const alternatives = versions.filter(
    (v) => v.asset_version_id !== version?.asset_version_id,
  );
  const [compareId, setCompareId] = useState(
    alternatives[0]?.asset_version_id ??
      related.find((v) => v.asset_version_id !== version?.asset_version_id)
        ?.asset_version_id ??
      "",
  );
  if (!version) return null;
  const candidates = visibleImages(snapshot.asset_versions).filter(
    (v) =>
      v.asset_id === version.asset_id ||
      versions.some((item) => item.asset_version_id === v.asset_version_id),
  );
  const left =
    candidates.find((v) => v.asset_version_id === compareId && v.asset_version_id !== version.asset_version_id) ??
    candidates.find((v) => v.asset_version_id !== version.asset_version_id);
  const chosen = snapshot.selections?.some((s) => s.asset_version_id === version.asset_version_id);
  return (
    <section
      className="artifact-gallery"
      aria-label={title}
      id={`image-${version.asset_version_id}`}
    >
      <div className="artifact-heading">
        <h2>{title}</h2>
        <small
          title={`${version.width} × ${version.height} · ${version.mime.split("/")[1].toUpperCase()}`}
        >
          {versions.length} 张图片
        </small>
        <span className="spacer" />
        <button
          disabled={locked}
          onClick={() => onReference(version.asset_version_id)}
        >
          引用图片
        </button>
        {alternatives.length > 2 && (
          <button onClick={() => setAll(!all)}>
            {all ? "收起" : "查看全部"}
            <CaretDown size={13} />
          </button>
        )}
      </div>
      {comparing && left ? (
        <div className="inline-comparison">
          <div className="comparison-heading">
            <label>
              比较图片
              <select
                value={left.asset_version_id}
                onChange={(e) => setCompareId(e.target.value)}
              >
                {candidates
                  .filter(
                    (v) => v.asset_version_id !== version.asset_version_id,
                  )
                  .map((v) => (
                    <option key={v.asset_version_id} value={v.asset_version_id}>
                      {versionLabel(v, snapshot.asset_versions)} · {v.width} × {v.height}
                    </option>
                  ))}
              </select>
            </label>
            <button onClick={() => setComparing(false)}>
              <X size={15} />
              结束对比
            </button>
          </div>
          <div className="comparison-images">
            <figure>
              <div className="comparison-image-frame">
                <ProgressiveImage
                  src={contentUrl(projectId, left.asset_version_id)}
                  alt={`左侧${versionLabel(left, candidates)}`}
                  loadingLabel="正在加载对比图片"
                  errorLabel="对比图片加载失败"
                />
              </div>
              <figcaption>{comparisonSourceLabel(left, candidates, "comparison")}</figcaption>
            </figure>
            <figure>
              <div className="comparison-image-frame">
                <ProgressiveImage
                  src={contentUrl(projectId, version.asset_version_id)}
                  alt={`右侧${versionLabel(version, candidates)}`}
                  loadingLabel="正在加载当前图片"
                  errorLabel="当前图片加载失败"
                />
              </div>
              <figcaption className="comparison-result">
                {comparisonSourceLabel(version, candidates, "current")}
                <button
                  disabled={locked || chosen}
                  onClick={() =>
                    void execute({
                      path: `/projects/${projectId}/assets/${version.asset_id}/selection`,
                      body: {
                  method: "PUT",
                        command_id: crypto.randomUUID(),
                        expected_revision:
                          snapshot.selections?.find(
                            (s) => s.asset_id === version.asset_id,
                          )?.revision ?? 0,
                        asset_version_id: version.asset_version_id,
                      },
                    })
                  }
                >
                  <Check size={15} />
                  {chosen ? "已选用此版" : "选用此版"}
                </button>
              </figcaption>
            </figure>
          </div>
        </div>
      ) : (
        <div
          className={`gallery-layout ${alternatives.length ? "has-alternatives" : ""}`}
        >
          <AssetEditor
            key={version.asset_version_id}
            projectId={projectId}
            assetId={version.asset_id}
            versionId={version.asset_version_id}
            versions={related}
            annotationSet={snapshot.annotation_sets?.find(
              (a) => a.asset_version_id === version.asset_version_id,
            )}
            selection={snapshot.selections?.find(
              (s) => s.asset_id === version.asset_id,
            )}
            locked={locked}
            execute={execute}
            onReference={onReference}
            onCompare={
              candidates.length > 1 ? () => setComparing(true) : undefined
            }
          />
          {alternatives.length > 0 && (
            <div className="gallery-alternatives">
              {(all ? alternatives : alternatives.slice(0, 2)).map((v, i) => (
                <button
                  className="alternative-image"
                  key={v.asset_version_id}
                  onClick={() => {
                    setSelected(v.asset_version_id);
                    navigate(
                      `/projects/${projectId}/assets/${v.asset_id}/versions/${v.asset_version_id}${location.search}`,
                    );
                  }}
                  aria-label={`查看图片 ${i + 2}`}
                >
                  <ProgressiveImage
                    src={contentUrl(projectId, v.asset_version_id)}
                    alt={`图片 ${i + 2}`}
                    loadingLabel={`正在加载图片 ${i + 2}`}
                  />
                  <span>{versionLabel(v, snapshot.asset_versions)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
