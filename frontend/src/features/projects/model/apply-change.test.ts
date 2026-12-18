import { expect, it } from "vitest";
import type { Snapshot } from "@/lib/api/types";
import { applyProductChange } from "@/features/projects/model/apply-change";
import { parseProjectEvent, type ProductChangedEvent } from "@/lib/stream/contracts";

const project: Snapshot["project"] = { project_id: "project_a", main_session_id: "main_a", title: "商品", revision: 1, chat_sequence: 0, archived_at: null };
const initial: Snapshot = { project, event_sequence: 1, messages: [], executions: [], asset_versions: [], product_revision: null };
function change(sequence: number, kind: ProductChangedEvent["entity_kind"], entity: unknown, metadata = project): ProductChangedEvent {
  return parseProjectEvent({source: "product", project_id: "project_a", sequence, type: `${kind}.updated`, entity_kind: kind, entity_id: "event_target", revision: 1, entity, project: metadata}) as ProductChangedEvent;
}
it("patches one product entity and project metadata without replacing unrelated state", () => {
  const message = { message_id: "message_a", project_id: "project_a", chat_sequence: 1, role: "user", text: "需求", attachment_version_ids: [], execution_id: "execution_a" };
  const next = applyProductChange(initial, change(5, "message", message, {...project, chat_sequence: 1}));
  expect(next.messages).toHaveLength(1);
  expect(next.messages[0].text).toBe("需求");
  expect(next.project.chat_sequence).toBe(1);
  expect(next.event_sequence).toBe(5);
  expect(next.asset_versions).toBe(initial.asset_versions);
  expect(applyProductChange(next, change(4, "project", project))).toBe(next);
});
it("upserts selection and annotation entities by their real identity", () => {
  const selection = {selection_id: "selection_a", project_id: "project_a", asset_id: "asset_a", asset_version_id: "version_a", revision: 1};
  const annotations = {annotation_set_id: "annotations_a", project_id: "project_a", asset_version_id: "version_a", revision: 1, notes: []};
  let next = applyProductChange(initial, change(2, "asset_selection", selection));
  next = applyProductChange(next, change(3, "asset_selection", {...selection, revision: 2, asset_version_id: "version_b"}));
  next = applyProductChange(next, change(4, "annotation_set", annotations));
  next = applyProductChange(next, change(5, "annotation_set", {...annotations, revision: 2}));
  expect(next.selections).toHaveLength(1);
  expect(next.selections![0].asset_version_id).toBe("version_b");
  expect(next.annotation_sets).toHaveLength(1);
  expect(next.annotation_sets![0].revision).toBe(2);
});

it("preserves clarification envelopes with unsupported catalog components for safe rendering", () => {
  const surface = {
    surface_id: "clarification_a", project_id: "project_a", execution_id: "execution_a",
    catalog_id: "pleiad.canvas.clarification.v1", title: "补充创作偏好",
    root_id: "root", revision: 1, state: "open",
    submitted_message_id: null, submitted_values: null,
    components: [
      { id: "root", type: "Column", gap: "md", children: ["future"] },
      { id: "future", type: "UnsupportedByThisClient" },
    ],
  };
  const pending = applyProductChange(initial, change(2, "a2ui_surface", surface));
  expect(pending.a2ui_surfaces).toEqual([surface]);
  const updated = { ...surface, state: "superseded", revision: 2 };
  const settled = applyProductChange(pending, change(3, "a2ui_surface", updated));
  expect(settled.a2ui_surfaces).toEqual([updated]);
});
