import { z } from "zod";
import { OVERLAY_PREFERENCES, PERSON_MODES } from "../../project-setup/model/setup";

export const ASPECT_RATIOS = ["1:1", "4:5", "3:4", "2:3", "9:16", "4:3", "3:2", "16:9"] as const;
const turnOverridesSchema = z.object({
  person_mode: z.enum(PERSON_MODES).nullish(),
  channels: z.array(z.string().min(1).max(100)).max(6).nullish(),
  text_overlay_preference: z.enum(OVERLAY_PREFERENCES).nullish(),
  aspect_ratio: z.enum(ASPECT_RATIOS).nullish(),
});

export const composerSchema = z.object({
  text: z.string().max(20000),
  attachments: z.array(z.string()).max(12),
  turnOverrides: turnOverridesSchema.optional(),
  taskRefs: z.array(z.string()).max(12).optional(),
  annotationRefs: z
    .array(
      z.object({
        asset_version_id: z.string(),
        revision: z.number().int().positive(),
        count: z.number().int().nonnegative(),
      }),
    )
    .max(12)
    .optional(),
});
