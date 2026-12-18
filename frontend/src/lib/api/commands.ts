import { z } from "zod";
import { send } from "@/lib/api/client";
import type { Receipt } from "@/lib/api/types";

export type Pending = {
  path: string;
  body: Record<string, unknown>;
  upload?: true;
};

export const pendingSchema = z.object({
  path: z.string().startsWith("/projects"),
  body: z
    .object({ command_id: z.string().min(1).max(128) })
    .catchall(z.unknown()),
  upload: z.literal(true).optional(),
});
export const receiptSchema = z.object({
  command_id: z.string(),
  duplicate: z.boolean(),
  event_sequence: z.number().int().nonnegative(),
  result: z.record(z.string(), z.json()),
});
export async function write(
  pending: Pending,
  form?: FormData,
): Promise<Receipt> {
  const method = pending.body.method === "PATCH" || pending.body.method === "PUT" ? pending.body.method : "POST";
  const body = form ?? Object.fromEntries(Object.entries(pending.body).filter(([key]) => key !== "method"));
  return receiptSchema.parse(await send(pending.path, body, method));
}
