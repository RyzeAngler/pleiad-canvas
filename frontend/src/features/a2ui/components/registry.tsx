import type { ReactNode } from "react";
import type { SubmitSurfaceAction } from "@/lib/api";
import { type Component, type InputComponent } from "@/features/a2ui/model/catalog";
import { AssetInput, ChoiceField, TextInput, ToggleInput } from "@/features/a2ui/components/fields";

type Layout = Extract<Component, { type: "Column" | "Row" }>;
type AssetSlot = Extract<Component, { type: "AssetSlotPicker" }>;

export type RenderContext = {
  projectId: string;
  disabled: boolean;
  canAct: boolean;
  readonly: boolean;
  invalidIds: string[];
  renderChild: (id: string) => ReactNode;
  value: (component: InputComponent) => unknown;
  update: (component: InputComponent, value: unknown) => void;
  upload: (component: AssetSlot, files: FileList | File[]) => void;
  submit: (action: SubmitSurfaceAction["action_id"]) => void;
};

type Renderer = (component: Component, context: RenderContext) => ReactNode;

function renderer<T extends Component>(render: (component: T, context: RenderContext) => ReactNode): Renderer {
  // The registry key is the same discriminator used to parse each component.
  return (component, context) => render(component as T, context);
}

function layout(component: Layout, context: RenderContext) {
  const children = component.children.map(context.renderChild).filter((node) => node !== null);
  if (!children.length) return null;
  return (
    <div className={`clarification-layout clarification-${component.type.toLowerCase()} gap-${component.gap}`}>
      {children}
    </div>
  );
}

function inputProps(component: InputComponent, context: RenderContext) {
  return {
    value: context.value(component),
    disabled: context.disabled,
    invalid: context.invalidIds.includes(component.id),
    onChange: (value: unknown) => context.update(component, value),
  };
}

export const registry = {
  Column: renderer<Layout>(layout),
  Row: renderer<Layout>(layout),
  Text: renderer<Extract<Component, { type: "Text" }>>((component) => (
    <p className={`clarification-text is-${component.variant}`}>{component.text}</p>
  )),
  Divider: renderer(() => <hr className="clarification-divider" />),
  ChoicePicker: renderer<Extract<Component, { type: "ChoicePicker" }>>((component, context) =>
    <ChoiceField component={component} {...inputProps(component, context)} />),
  TextField: renderer<Extract<Component, { type: "TextField" }>>((component, context) =>
    <TextInput component={component} {...inputProps(component, context)} />),
  Toggle: renderer<Extract<Component, { type: "Toggle" }>>((component, context) =>
    <ToggleInput component={component} {...inputProps(component, context)} />),
  AssetSlotPicker: renderer<AssetSlot>((component, context) =>
    <AssetInput component={component} {...inputProps(component, context)} projectId={context.projectId}
      readonly={context.readonly} upload={(files) => context.upload(component, files)} />),
  Button: renderer<Extract<Component, { type: "Button" }>>((component, context) => context.readonly ? null : (
    <button type="button" className={`clarification-action ${component.variant}`}
      disabled={!context.canAct} onClick={() => context.submit(component.actionId)}>
      {component.label}
    </button>
  )),
} satisfies Record<Component["type"], Renderer>;
