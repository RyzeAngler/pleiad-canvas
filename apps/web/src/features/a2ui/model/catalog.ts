import { z } from "zod";
import schema from "../../../shared/api/generated/http.schema.json";
import type { A2UISurface } from "../../../shared/api/index";
import { pointerTokens, readPointer, writePointer } from "./pointer";

export const CATALOG_ID = "pleiad.canvas.clarification.v1";
export type Component = A2UISurface["components"][number];
export type InputComponent = Extract<Component, { bind: string }>;
export type ChoiceComponent = Extract<Component, { type: "ChoicePicker" }>;
export type DataModel = NonNullable<A2UISurface["data_model"]>;
type FallbackComponent = { id: string; type: "Unsupported" };
type CatalogComponent = Component | FallbackComponent;
const componentSchema = z.fromJSONSchema({ $defs: schema.$defs, $ref: "#/$defs/Component" } as z.core.JSONSchema.JSONSchema);
const idSchema = z.object({ id: z.string().min(1) });

export const isInput = (component: Component): component is InputComponent =>
  "bind" in component;

export function inspectCatalog(surface: A2UISurface) {
  const index = new Map<string, CatalogComponent>();
  const visited = new Set<string>();
  const inputs: InputComponent[] = [];
  if (surface.catalog_id !== CATALOG_ID || !Array.isArray(surface.components) ||
      surface.components.length < 1 || surface.components.length > 40) return null;
  let valid = true;
  for (const raw of surface.components) {
    const identity = idSchema.safeParse(raw);
    if (!identity.success || index.has(identity.data.id)) return null;
    const parsed = componentSchema.safeParse(raw);
    if (parsed.success) {
      const component = parsed.data as Component;
      index.set(component.id, component);
      if (isInput(component)) inputs.push(component);
    } else {
      valid = false;
      index.set(identity.data.id, { id: identity.data.id, type: "Unsupported" });
    }
  }

  function visit(id: string) {
    const component = index.get(id);
    if (!component || visited.has(id)) return false;
    visited.add(id);
    if (component.type === "Column" || component.type === "Row")
      return component.children.every(visit);
    return true;
  }
  const root = index.get(surface.root_id);
  if (!root || (root.type !== "Column" && root.type !== "Row") ||
      !visit(surface.root_id) || visited.size !== index.size) return null;

  try {
    const paths = inputs.map((component) => component.bind);
    if (paths.some((path, i) => paths.some((other, j) =>
      i !== j && (path === other || path.startsWith(`${other}/`))))) return null;
    for (const input of inputs) {
      const parts = pointerTokens(input.bind);
      if (!parts.length || parts.some((key) => ["__proto__", "constructor", "prototype"].includes(key))) return null;
      writePointer(surface.data_model ?? {}, input.bind, readPointer(surface.data_model, input.bind));
    }
  } catch {
    return null;
  }

  return { index, inputs, valid };
}

export function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function choices(value: unknown, component: ChoiceComponent) {
  return component.selectionMode === "multiple" ? stringList(value)
    : typeof value === "string" && value.trim() ? [value] : [];
}

export function choiceLimit(component: ChoiceComponent) {
  if (component.selectionMode === "single") return 1;
  return component.bind === "/channels" || component.bind === "/answers/channels" ? 6 : 12;
}

export function missingAnswers(inputs: InputComponent[], values: DataModel) {
  return inputs.flatMap<InputComponent>((component) => {
    const value = readPointer(values, component.bind);
    if (component.type === "ChoicePicker" && component.required && !choices(value, component).length) return [component];
    if (component.type === "TextField" && component.required &&
        (typeof value !== "string" || !value.trim())) return [component];
    return [];
  });
}

export function collectAnswers(inputs: InputComponent[], values: DataModel) {
  let bound: DataModel = {};
  const attachments = new Set<string>();
  for (const component of inputs) {
    const value = readPointer(values, component.bind);
    if (value !== undefined) bound = writePointer(bound, component.bind, value);
    if (component.type === "AssetSlotPicker")
      for (const id of stringList(value)) attachments.add(id);
  }
  return { bound, attachments: [...attachments] };
}

export function summaryChoices(inputs: InputComponent[], values: DataModel) {
  return inputs.flatMap((component) => {
    const value = readPointer(values, component.bind);
    if (component.type === "ChoicePicker")
      return choices(value, component).map((choice) => component.options.find((option) => option.value === choice)?.label ?? choice);
    if (component.type === "AssetSlotPicker" && stringList(value).length)
      return [`参考图 ×${stringList(value).length}`];
    return [];
  });
}
