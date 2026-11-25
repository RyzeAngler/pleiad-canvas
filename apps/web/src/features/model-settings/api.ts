import { z } from "zod";
import { send } from "../../shared/api/client";
import schema from "../../shared/api/generated/http.schema.json";
import type { components } from "../../shared/api/generated/http";

export type ModelRole = components["schemas"]["ModelRole"];
export type CheckName = components["schemas"]["CheckName"];
export type ModelConfiguration = components["schemas"]["ModelConfigurationView"];
export type ModelSlot = components["schemas"]["ModelRoleSnapshot"];
export type ModelSnapshot = components["schemas"]["ModelSettingsSnapshot"];
export type ModelApiTypes = components["schemas"]["ModelApiTypes"];
type ModelReceipt = components["schemas"]["ModelReceipt"];
function responseSchema<K extends keyof components["schemas"]>(name: K): z.ZodType<components["schemas"][K]> {
  return z.fromJSONSchema({ $defs: schema.$defs, $ref: `#/$defs/${name}` } as z.core.JSONSchema.JSONSchema) as z.ZodType<components["schemas"][K]>;
}
export const modelSlotSchema = responseSchema("ModelRoleSnapshot");
export const modelSnapshotSchema = responseSchema("ModelSettingsSnapshot")
  .refine((value) => value.roles.length === 3 && new Set(value.roles.map((slot) => slot.role)).size === 3);
export const modelReceiptSchema = responseSchema("ModelReceipt");
export const modelApiTypesSchema = responseSchema("ModelApiTypes");

export async function writeModel(
  path: string,
  body: Record<string, unknown>,
): Promise<ModelReceipt> {
  return modelReceiptSchema.parse(await send(path, body));
}

export function modelReturnPath(value: string | null): string {
  if (value === null || !/^\/projects\/[a-zA-Z0-9_-]+(?:[/?].*)?$/.test(value))
    return "/";
  const target = new URL(value, "http://canvas.local");
  if (
    target.origin !== "http://canvas.local" ||
    !/^\/projects\/[a-zA-Z0-9_-]+(?:\/.*)?$/.test(target.pathname) ||
    target.pathname.includes("//")
  )
    return "/";
  return `${target.pathname}${target.search}`;
}
