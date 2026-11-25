import { z } from "zod";
import type { components } from "../../../shared/api/generated/http";

export const noteSchema = z.object({
  note_id: z.string(),
  kind: z.enum(["point", "rectangle"]),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1).nullable().optional(),
  height: z.number().positive().max(1).nullable().optional(),
  text: z.string().max(2000),
});
export type Note = z.infer<typeof noteSchema>;
export type AnnotationSet = components["schemas"]["AnnotationSet"];
export type AnnotationRef = {
  asset_version_id: string;
  revision: number;
  count: number;
};
export type AssetSelection = components["schemas"]["AssetSelection"];
