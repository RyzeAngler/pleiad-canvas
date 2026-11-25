import type { Snapshot } from "../../../shared/api/types";
import type { ProductChangedEvent } from "../../../shared/stream/contracts";

function upsert<T>(items: T[], value: T, key: keyof T): T[] {
  const index = items.findIndex((item) => item[key] === value[key]);
  if (index < 0) return [...items, value];
  return items.map((item, i) => i === index ? value : item);
}

export function applyProductChange(snapshot: Snapshot, event: ProductChangedEvent): Snapshot {
  if (event.project_id !== snapshot.project.project_id || event.sequence <= snapshot.event_sequence) return snapshot;
  const next = { ...snapshot, event_sequence: event.sequence, project: event.project };
  // The event envelope is generated; entity payloads use the same HTTP model types.
  switch (event.entity_kind) {
    case "project": break;
    case "message":
      next.messages = upsert(snapshot.messages, event.entity, "message_id").sort((a, b) => a.chat_sequence - b.chat_sequence); break;
    case "execution":
      next.executions = upsert(snapshot.executions, event.entity, "execution_id"); break;
    case "asset_version":
      next.asset_versions = upsert(snapshot.asset_versions, event.entity, "asset_version_id"); break;
    case "product_revision":
      next.product_revision = event.entity; break;
    case "project_setup":
      next.project_setup = event.entity; break;
    case "a2ui_surface":
      next.a2ui_surfaces = upsert(snapshot.a2ui_surfaces ?? [], event.entity, "surface_id"); break;
    case "annotation_set":
      next.annotation_sets = upsert(snapshot.annotation_sets ?? [], event.entity, "annotation_set_id"); break;
    case "asset_selection":
      next.selections = upsert(snapshot.selections ?? [], event.entity, "selection_id"); break;
    case "agent_task":
      next.agent_tasks = upsert(snapshot.agent_tasks ?? [], event.entity, "task_id"); break;
    case "delivery":
      next.deliveries = upsert(snapshot.deliveries ?? [], event.entity, "delivery_id"); break;
  }
  return next;
}
