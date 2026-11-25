import { write, type AssetVersion, type Receipt } from "../../shared/api/index";

export function contentUrl(projectId: string, versionId: string): string {
  return `/api/v1/projects/${projectId}/asset-versions/${versionId}/content`;
}

export async function uploadReference(
  projectId: string,
  file: File,
  kind: NonNullable<AssetVersion["reference_kind"]>,
  commandId: string,
) {
  if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
    throw new Error("请选择 PNG、JPEG 或 WebP 图片。");
  if (file.size > 25 * 1024 * 1024)
    throw new Error("单张图片不能超过 25 MiB。");

  const form = new FormData();
  form.append("file", file);
  form.append("role", "reference");
  form.append("reference_kind", kind);
  form.append("command_id", commandId);
  return write({
    path: `/projects/${projectId}/uploads`,
    body: { command_id: commandId },
    upload: true,
  }, form);
}

export function uploadedReferenceId(receipt: Receipt) {
  const version = receipt.result.asset_version;
  if (version && typeof version === "object" && !Array.isArray(version) && "asset_version_id" in version &&
      typeof version.asset_version_id === "string") {
    return version.asset_version_id;
  }
  throw new Error("上传回执缺少图片版本。");
}
