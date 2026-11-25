import { z } from "zod";
import schema from "../api/generated/events.schema.json";
import httpSchema from "../api/generated/http.schema.json";
import type { components as HttpComponents } from "../api/generated/http";
import type { TaskDetail } from "../api/types";
import type { components } from "../api/generated/events";

export type ProjectEvent = components["schemas"]["ProjectEvent"];
export type RunEvent = components["schemas"]["RunEvent"];
export type ProductChangedEvent = components["schemas"]["ProductChangedEvent"];
const projectEventSchema = z.fromJSONSchema(schema as z.core.JSONSchema.JSONSchema);
const taskDetailSchema = z.fromJSONSchema({ $defs: schema.$defs, $ref: "#/$defs/TaskDetail" } as z.core.JSONSchema.JSONSchema);
const surfaceEventSchema = z.fromJSONSchema({
  $defs: {
    ...schema.$defs,
    A2UISurface: {
      ...schema.$defs.A2UISurface,
      properties: {
        ...schema.$defs.A2UISurface.properties,
        catalog_id: { type: "string" },
        components: { ...schema.$defs.A2UISurface.properties.components, items: {} },
      },
    },
  },
  $ref: schema.$defs.ProductChangedEvent.discriminator.mapping.a2ui_surface,
} as z.core.JSONSchema.JSONSchema);
export function parseProjectEvent(data: unknown): ProjectEvent {
  if (data && typeof data === "object" && "entity_kind" in data && data.entity_kind === "a2ui_surface") {
    // Keep the event envelope strict and let the renderer validate the catalog it supports.
    return surfaceEventSchema.parse(data) as ProductChangedEvent;
  }
  return projectEventSchema.parse(data) as ProjectEvent;
}
export function parseTaskDetail(data: unknown): TaskDetail {
  return taskDetailSchema.parse(data) as TaskDetail;
}

type HistoryResponse = HttpComponents["schemas"]["RunEventPage"];
export type RunEventPage = Omit<HistoryResponse, "events"> & { events: RunEvent[] };
const historySchema = z.fromJSONSchema({ $defs: { ...httpSchema.$defs, ...schema.$defs }, $ref: "#/$defs/RunEventPage" } as z.core.JSONSchema.JSONSchema);
export function parseRunEventPage(data: unknown): RunEventPage {
  // RunEvent definitions are shared with SSE, including the SDK's nullable defaults.
  return historySchema.parse(data) as RunEventPage;
}
