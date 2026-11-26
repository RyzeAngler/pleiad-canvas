import { z } from "zod";
import { pendingSchema, write, type Pending } from "../../../shared/api/index";
import { uploadReference, uploadedReferenceId } from "../../assets/api";
import { createSetupDraft, REFERENCE_FIELDS, saveSetupSchema } from "../../project-setup/model/setup";
import { storeSetupDraft } from "../../project-setup/hooks/useProjectSetup";
import { draftKey } from "../../../shared/storage/local";
import { countConfiguredSettings, stateSchema, type LaunchpadAsset, type LaunchpadState } from "./launchpad-draft";
import { deriveProjectTitle } from "../../projects/model/catalog";
import { LAUNCH_RECIPES } from "./recipes";

export const operationSchema = z.object({
  command_id: z.string().min(1), title: z.string(), target: z.string().nullable().default(null),
  state: stateSchema.optional(), sendInitialMessage: z.boolean().default(true),
  assets: z.array(z.object({ id: z.string(), name: z.string(), size: z.number(), type: z.string(),
    role: z.enum(["product", "style", "person"]), commandId: z.string(), uploadedId: z.string().optional() })).default([]),
  setup: pendingSchema.nullable().default(null), setupDone: z.boolean().default(false),
  message: pendingSchema.nullable().default(null), messageDone: z.boolean().default(false),
});
export type LaunchOperation = z.infer<typeof operationSchema>;

export function createLaunchOperation(state: LaunchpadState, assets: LaunchpadAsset[], sendInitialMessage: boolean): LaunchOperation {
  const recipe = LAUNCH_RECIPES.find((item) => item.id === state.recipeId);
  return operationSchema.parse({ command_id: crypto.randomUUID(),
    title: state.projectName.trim() || deriveProjectTitle(state.text, recipe?.label), state: structuredClone(state), sendInitialMessage,
    assets: assets.map(({ id, file, role }) => ({ id, name: file.name, size: file.size, type: file.type, role, commandId: crypto.randomUUID() })),
  });
}

export function persistOperation(operation: LaunchOperation) {
  localStorage.setItem("canvas:home-create", JSON.stringify(operation));
}

export async function executeLaunch(operation: LaunchOperation, files: LaunchpadAsset[], checkpoint: () => void) {
  const state = operation.state;
  if (!state) throw new Error("缺少恢复所需的创作配置");
  checkpoint();
  if (!operation.target) {
    const receipt = await write({ path: "/projects", body: { command_id: operation.command_id, title: operation.title } });
    if (typeof receipt.result.project_id !== "string") throw new Error("项目回执缺少身份，请重试原请求");
    operation.target = receipt.result.project_id;
    checkpoint();
  }
  const target = operation.target;
  const pending = (value: Pending) => {
    try { localStorage.setItem(draftKey(target, "pending"), JSON.stringify(value)); } catch { return; }
  };
  for (const asset of operation.assets) {
    if (asset.uploadedId) continue;
    const file = files.find((item) => item.id === asset.id)?.file;
    if (!file) throw new Error(`请重新选择尚未上传的文件：${asset.name}`);
    pending({ path: `/projects/${target}/uploads`, body: { command_id: asset.commandId, reference_kind: asset.role }, upload: true });
    asset.uploadedId = uploadedReferenceId(await uploadReference(target, file, asset.role, asset.commandId));
    checkpoint();
  }
  if (!operation.setupDone && (operation.assets.length > 0 || countConfiguredSettings(state) > 0)) {
    if (!operation.setup) {
      const settings = { ...state.settings };
      for (const role of ["product", "style", "person"] as const)
        settings[REFERENCE_FIELDS[role]] = operation.assets.filter((asset) => asset.role === role).map((asset) => asset.uploadedId!);
      operation.setup = { path: `/projects/${target}/setup`, body: {
        ...settings, command_id: crypto.randomUUID(), expected_revision: 0, method: "PUT",
      } };
      checkpoint();
    }
    pending(operation.setup);
    const setupDraft = createSetupDraft();
    try { storeSetupDraft(target, { ...setupDraft, values: { ...setupDraft.values, ...state.settings,
      ...Object.fromEntries(Object.values(REFERENCE_FIELDS).map((field) => [field, operation.setup!.body[field]])),
    }, pending: saveSetupSchema.parse(operation.setup.body) }); } catch { checkpoint(); }
    await write(operation.setup);
    operation.setupDone = true;
    checkpoint();
    try { storeSetupDraft(target, null); } catch { checkpoint(); }
  }
  if (operation.sendInitialMessage && !operation.messageDone) {
    if (!operation.message) {
      operation.message = { path: `/projects/${target}/messages`, body: {
        command_id: crypto.randomUUID(), text: state.text.trim() || "请根据上传的参考图与项目创作设定开始创作。",
        attachment_version_ids: operation.assets.map((asset) => asset.uploadedId!), target_execution_id: null,
        turn_overrides: { person_mode: state.settings.default_person_mode, channels: state.settings.default_channels,
          text_overlay_preference: state.settings.text_overlay_preference, aspect_ratio: state.aspectRatio },
      } };
      checkpoint();
    }
    pending(operation.message);
    await write(operation.message);
    operation.messageDone = true;
    checkpoint();
  }
  return target;
}
