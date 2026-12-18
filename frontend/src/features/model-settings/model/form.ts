import { z } from "zod";
import type { ModelRole, CheckName, ModelConfiguration, ModelSnapshot, ModelSlot } from "@/features/model-settings/api";

export const roles: ModelRole[] = ["text", "vision", "image"];
export const roleLabels = { text: "文本模型", vision: "视觉模型", image: "图片模型" };
export const checkLabels: Record<string, string> = {
  conversation: "对话",
  image_input: "看图",
  tool_calling: "工具调用",
  image_generate: "生成",
  reference_edit: "编辑",
};
export const requiredChecks: Record<ModelRole, CheckName[]> = {
  text: ["conversation", "tool_calling"],
  vision: ["image_input"],
  image: ["image_generate", "reference_edit"],
};
export const formSchema = z.object({
  apiType: z.enum(["openai_chat_completions", "openai_images", "volcengine_chat", "volcengine_images"]).optional(),
  baseUrl: z.string(),
  modelName: z.string(),
  timeout: z.string(),
  outputLimit: z.string(),
  size: z.string(),
  quality: z.string(),
  watermark: z.boolean().default(false),
  maxImages: z.string().default("8"),
  keyOperation: z.enum(["keep", "replace", "clear"]),
  dirty: z.boolean(),
  expectedRevision: z.number().int().positive(),
  baseConfigurationId: z.string().nullable(),
});
export type ModelForm = z.infer<typeof formSchema> & { key: string };
export type TestAction = {
  role: ModelRole;
  checks: CheckName[];
  label: string;
  calls: number;
};
export type PendingCommand = { command_id: string; path: string };
export const pendingSchema = z.object({
  command_id: z.string(),
  path: z.string().startsWith("/admin/"),
});
export const storageKey = "canvas:model-settings";

export function formFor(
  configuration: ModelConfiguration | null,
  revision = 1,
): ModelForm {
  return {
    apiType: configuration?.api_type,
    baseUrl: configuration?.base_url ?? "",
    modelName: configuration?.model_name ?? "",
    timeout: String(configuration?.timeout_seconds ?? 120),
    outputLimit: String(configuration?.text_options?.max_output_tokens ?? 8192),
    size: configuration?.image_options?.size ?? "1024x1024",
    quality: configuration?.image_options?.quality ?? "auto",
    watermark: configuration?.image_options?.watermark ?? false,
    maxImages: String(configuration?.image_options?.max_images_per_execution ?? 8),
    keyOperation: "keep",
    key: "",
    dirty: false,
    expectedRevision: revision,
    baseConfigurationId: configuration?.configuration_id ?? null,
  };
}

export function slotFor(snapshot: ModelSnapshot, role: ModelRole): ModelSlot {
  const slot = snapshot.roles.find((entry) => entry.role === role);
  if (slot === undefined) throw new Error(`缺少${roleLabels[role]}配置`);
  return slot;
}

export function isActivatableDraft(slot: ModelSlot) {
  const draft = slot.draft;
  if (draft === null || draft.configuration_id === slot.active?.configuration_id)
    return false;
  const passed = new Set(
    slot.tests
      .filter(
        (test) =>
          test.configuration_id === draft.configuration_id &&
          test.state === "passed",
      )
      .flatMap((test) =>
        test.checks
          .filter((check) => check.state === "passed")
          .map((check) => check.name),
      ),
  );
  return requiredChecks[slot.role].every((check) => passed.has(check));
}

export function validateForm(form: ModelForm, role: ModelRole): string {
  if (!form.baseUrl.trim()) return "请填写服务地址";
  try {
    const url = new URL(form.baseUrl);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return "请填写有效的服务根地址";
  } catch {
    return "请填写有效的服务地址";
  }
  if (!form.modelName.trim()) return "请填写模型名称";
  if (form.keyOperation === "replace" && !form.key.trim())
    return "请重新输入密钥";
  if (
    !Number.isFinite(Number(form.timeout)) ||
    Number(form.timeout) <= 0 ||
    Number(form.timeout) > 600
  )
    return "单次请求超时请填写 1 至 600 秒";
  if (
    role !== "image" &&
    (!Number.isInteger(Number(form.outputLimit)) ||
      Number(form.outputLimit) < 1 ||
      Number(form.outputLimit) > 32768)
  )
    return "单次响应输出上限请填写 1 至 32768";
  return "";
}
