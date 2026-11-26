import { describe, expect, it } from "vitest";
import type { AssetVersion } from "../../../shared/api/index";
import { comparisonSourceLabel } from "./image-presentation";

function version(
  assetVersionId: string,
  role: AssetVersion["role"],
): AssetVersion {
  return {
    asset_version_id: assetVersionId,
    asset_id: "asset_1",
    project_id: "project_1",
    parent_version_id: null,
    content_hash: assetVersionId.padEnd(64, "a"),
    mime: "image/png",
    width: 1200,
    height: 1600,
    role,
    availability: "ready",
    provenance: {},
  };
}

describe("comparisonSourceLabel", () => {
  const reference = version("reference_1", "normalized_reference");
  const first = version("generated_1", "generated");
  const second = version("generated_2", "generated");
  const versions = [reference, first, second];

  it("distinguishes a reference image from the current generated result", () => {
    expect(comparisonSourceLabel(reference, versions, "comparison")).toBe(
      "对比参考 · 参考图",
    );
    expect(comparisonSourceLabel(second, versions, "current")).toBe(
      "当前选中 · V2",
    );
  });

  it("identifies an older generated result as a comparison version", () => {
    expect(comparisonSourceLabel(first, versions, "comparison")).toBe(
      "对比版本 · V1",
    );
  });
});
