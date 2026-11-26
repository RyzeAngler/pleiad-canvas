import { z } from "zod";
import { setupSchema, setupValues, REFERENCE_LIMITS, type SetupReference } from "../../project-setup/model/setup";

export type LaunchpadAsset = { id: string; file: File; role: SetupReference };
export const ROLES = ["product", "style", "person"] as const;
export const ROLE_LABELS = { product: "商品原图", style: "风格 / 场景参考", person: "人物 / 模特参考" };
export const stateSchema = z.object({
  text: z.string().max(20000).default(""), projectName: z.string().max(200).default(""),
  recipeId: z.string().nullable().default(null), expanded: z.boolean().default(false),
  aspectRatio: z.enum(["1:1", "4:5", "3:4", "2:3", "9:16", "4:3", "3:2", "16:9"]).nullable().default(null),
  settings: setupSchema.default(setupValues()),
});
export type LaunchpadState = z.infer<typeof stateSchema>;
export const emptyLaunchpad = (): LaunchpadState => stateSchema.parse({});

export function validateAssetBatch(existing: readonly Pick<LaunchpadAsset, "role">[], files: readonly File[], role: SetupReference): string | null {
  if (files.some((file) => !["image/png", "image/jpeg", "image/webp"].includes(file.type))) return "请选择 PNG、JPEG 或 WebP 图片";
  if (files.some((file) => file.size > 25 * 1024 * 1024)) return "单张图片不能超过 25 MiB";
  if (existing.filter((asset) => asset.role === role).length + files.length > REFERENCE_LIMITS[role])
    return `${ROLE_LABELS[role]}最多 ${REFERENCE_LIMITS[role]} 张`;
  return null;
}
export function cycleAssetRole(role: SetupReference): SetupReference {
  return ROLES[(ROLES.indexOf(role) + 1) % ROLES.length];
}
export function countConfiguredSettings(state: LaunchpadState): number {
  const defaults = setupValues();
  return Object.entries(state.settings).filter(([key, value]) =>
    JSON.stringify(value) !== JSON.stringify(defaults[key as keyof typeof defaults])).length + Number(state.aspectRatio !== null);
}

export function restoreLaunchpad(): { state: LaunchpadState; warning: string } {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem("canvas:home") || "{}");
    return { state: stateSchema.parse(raw), warning: "" };
  } catch { return { state: emptyLaunchpad(), warning: "无法读取本地草稿，请保持页面打开并备份文字" }; }
}
