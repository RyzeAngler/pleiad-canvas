import type { AssetVersion } from "../../../shared/api/index";

/** Uploaded originals and their model-readable copies are one reference image. */
export function visibleImages(versions: AssetVersion[]) {
  const originals = new Set(
    versions
      .filter((v) => v.role === "normalized_reference")
      .map((v) => v.parent_version_id),
  );
  return versions.filter(
    (v) => v.role !== "reference" || !originals.has(v.asset_version_id),
  );
}

export function versionLabel(version: AssetVersion, versions: AssetVersion[]) {
  if (version.role !== "generated") return "参考图";
  const outputs = versions.filter(
    (v) => v.asset_id === version.asset_id && v.role === "generated",
  );
  return `V${outputs.findIndex((v) => v.asset_version_id === version.asset_version_id) + 1}`;
}

export function comparisonSourceLabel(
  version: AssetVersion,
  versions: AssetVersion[],
  position: "comparison" | "current",
) {
  const label = versionLabel(version, versions);
  if (position === "current") return `当前选中 · ${label}`;
  return version.role === "generated"
    ? `对比版本 · ${label}`
    : `对比参考 · ${label}`;
}
