import { z } from "zod";
import type { AssetVersion, ProjectSetup, SaveProjectSetup } from "@/lib/api";

export const PERSON_MODES = [
  "none", "hands_only", "body_without_face", "model_with_face",
] as const;
export const PERSON_LABELS = {
  none: "无人物",
  hands_only: "仅手部",
  body_without_face: "不露脸",
  model_with_face: "露脸模特",
} as const;
export const CHANNEL_LABELS = {
  ecommerce_main: "电商主图",
  xiaohongshu: "小红书封面",
  detail_hero: "详情页首屏",
  social_poster: "活动海报",
} as const;
export const OVERLAY_PREFERENCES = ["auto", "with_text", "clean_no_text"] as const;
export const OVERLAY_LABELS = {
  auto: "自动叠字",
  with_text: "留白叠字",
  clean_no_text: "纯净无字",
} as const;
export const REFERENCE_FIELDS = {
  product: "product_reference_ids",
  person: "person_reference_ids",
  style: "style_reference_ids",
} as const;
export const REFERENCE_LIMITS = { product: 6, person: 4, style: 4 } as const;
export type SetupReference = keyof typeof REFERENCE_FIELDS;

const references = z.array(z.string().min(1).max(128));
export const setupSchema = z.object({
  product_reference_ids: references.max(REFERENCE_LIMITS.product),
  person_reference_ids: references.max(REFERENCE_LIMITS.person),
  style_reference_ids: references.max(REFERENCE_LIMITS.style),
  default_person_mode: z.enum(PERSON_MODES),
  default_channels: z.array(z.string().min(1).max(100)).max(6),
  text_overlay_preference: z.enum(OVERLAY_PREFERENCES),
  default_prompt: z.string().max(4000),
  brand_constraints: z.string().max(2000),
  product_notes: z.string().max(2000),
});
export type SetupValues = z.infer<typeof setupSchema>;

const emptySetup: SetupValues = {
  product_reference_ids: [],
  person_reference_ids: [],
  style_reference_ids: [],
  default_person_mode: "none",
  default_channels: [],
  text_overlay_preference: "auto",
  default_prompt: "",
  brand_constraints: "",
  product_notes: "",
};

const setupFields = setupSchema.keyof();
export const saveSetupSchema = setupSchema.partial().extend({
  command_id: z.string().min(1).max(128),
  expected_revision: z.number().int().nonnegative(),
  method: z.literal("PUT"),
});
export const setupDraftSchema = z.object({
  base: setupSchema,
  revision: z.number().int().nonnegative(),
  values: setupSchema,
  explicit: z.array(setupFields).optional(),
  pending: saveSetupSchema.nullable(),
});
export type SetupDraft = z.infer<typeof setupDraftSchema>;
export type SetupCommand = Pick<SaveProjectSetup, "command_id" | "expected_revision">
  & z.infer<typeof saveSetupSchema>;

export const setupReceiptSchema = setupSchema.extend({
  project_id: z.string(),
  setup_id: z.string(),
  revision: z.number().int().positive(),
  updated_at: z.string(),
  sources: z.record(z.string(), z.object({
    kind: z.enum(["project_setup", "turn_override", "a2ui_submission"]),
    command_id: z.string(),
    setup_id: z.string().nullish(),
    setup_revision: z.number().nullish(),
    message_id: z.string().nullish(),
    surface_id: z.string().nullish(),
  })).optional(),
});

export function setupValues(setup?: ProjectSetup | null): SetupValues {
  return setupSchema.parse({ ...emptySetup, ...setup });
}

export function createSetupDraft(setup?: ProjectSetup | null): SetupDraft {
  const base = setupValues(setup);
  return { base, revision: setup?.revision ?? 0, values: base, pending: null };
}

export function setupCommand(draft: SetupDraft): SetupCommand {
  return {
    ...setupEdits(draft),
    command_id: crypto.randomUUID(),
    expected_revision: draft.revision,
    method: "PUT",
  };
}

export function saveSetupPath(projectId: string) {
  return `/projects/${projectId}/setup`;
}

export function channelsLabel(channels: readonly string[]) {
  return channels.map((channel) => Object.hasOwn(CHANNEL_LABELS, channel)
    ? CHANNEL_LABELS[channel as keyof typeof CHANNEL_LABELS]
    : channel).join(" · ");
}

export function legacyReferenceCount(versions: readonly AssetVersion[]) {
  return versions.filter((version) => version.role === "normalized_reference").length;
}

export function sameSetupValue(before: unknown, after: unknown) {
  return JSON.stringify(before) === JSON.stringify(after);
}

export function setupEdits(draft: SetupDraft) {
  return Object.fromEntries(Object.entries(draft.values).filter(([field, value]) => {
    const name = field as keyof SetupValues;
    return draft.explicit?.includes(name) || !sameSetupValue(value, draft.base[name]);
  })) as Partial<SetupValues>;
}

export function rebaseSetupDraft(draft: SetupDraft, incoming?: ProjectSetup | null): SetupDraft {
  const latest = createSetupDraft(incoming);
  return {
    ...latest,
    explicit: draft.explicit,
    values: {
      ...latest.values,
      ...setupEdits(draft),
    },
  };
}

import { draftKey } from "@/lib/storage/local";
export const setupKey = (id: string) => draftKey(id, "setup");
export function storeSetupDraft(projectId: string, draft: SetupDraft | null) {
  const key = setupKey(projectId);
  if (draft) localStorage.setItem(key, JSON.stringify(draft));
  else localStorage.removeItem(key);
}
