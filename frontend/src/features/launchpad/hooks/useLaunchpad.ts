import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { draftKey } from "@/lib/storage/local";
import { type SetupReference } from "@/lib/domain/setup";
import { createLaunchOperation, executeLaunch, operationSchema, persistOperation, type LaunchOperation } from "@/features/launchpad/model/launch-operation";
import { countConfiguredSettings, cycleAssetRole, restoreLaunchpad, validateAssetBatch, type LaunchpadAsset, type LaunchpadState } from "@/features/launchpad/model/launchpad-draft";
import { LAUNCH_RECIPES, type LaunchRecipe } from "@/features/launchpad/model/recipes";
import { deriveProjectTitle } from "@/lib/domain/projects";

const ignoreCreditRefresh = async () => undefined;

function restore() {
  const saved = restoreLaunchpad();
  let operation: LaunchOperation | null = null;
  let blocked = false;
  let raw: string | null;
  let oldCreate: string | null;
  let home: string | null;
  try {
    raw = localStorage.getItem("canvas:home-create");
    oldCreate = localStorage.getItem("canvas:create-project");
    home = localStorage.getItem("canvas:home");
  } catch { return { ...saved, operation, blocked, warning: "草稿仅保留在当前页面，请勿刷新或关闭页面" }; }
  try {
    if (raw) {
      operation = operationSchema.parse(JSON.parse(raw));
      operation.state ??= saved.state;
      saved.state = operation.state;
      if (operation.assets.some((asset) => !asset.uploadedId)) saved.warning = "文字和配置已恢复，请重新选择尚未上传的文件";
    } else {
      let legacy: { projectId?: unknown; pendingFiles?: unknown } = {};
      try { legacy = JSON.parse(home || "{}"); } catch { legacy = {}; }
      if (oldCreate) {
        const pending = JSON.parse(oldCreate);
        if (pending.path !== "/projects") throw new Error("旧创建请求无效");
        operation = operationSchema.parse({ ...pending.body, state: saved.state, sendInitialMessage: false });
        saved.warning = "已恢复原创建请求，重试不会创建重复项目";
      }
      if (!operation && typeof legacy.projectId === "string") {
        operation = createLaunchOperation(saved.state, [], true);
        operation.target = legacy.projectId;
        saved.warning = "已恢复未完成项目；浏览器无法保留旧文件，请核对工作台素材后继续";
      }
      if (Array.isArray(legacy.pendingFiles) && legacy.pendingFiles.length)
        saved.warning = "文字和配置已恢复；上次选择的文件字节未保留，请重新选择参考图片";
    }
  } catch { blocked = true; saved.warning = "无法读取未决请求，请勿重复创建；请在项目列表核对原请求结果"; }
  return { ...saved, operation, blocked };
}

export function useLaunchpad(
  onProjectChange: () => Promise<void>,
  creditsExhausted = false,
  onCreditsChanged: () => Promise<void> = ignoreCreditRefresh,
) {
  const navigate = useNavigate();
  const [initial] = useState(restore);
  const [state, setState] = useState(initial.state);
  const [assets, setAssets] = useState<LaunchpadAsset[]>([]);
  const [error, setError] = useState("");
  const [warning, setWarning] = useState(initial.warning);
  const [busy, setBusy] = useState(false);
  const [attempted, setAttempted] = useState(Boolean(initial.operation));
  const operation = useRef(initial.operation);
  const submitting = useRef(false);

  useEffect(() => {
    try { localStorage.setItem("canvas:home", JSON.stringify({ ...state, projectId: operation.current?.target ?? null,
      pendingFiles: assets.map(({ file, role }) => ({ name: file.name, size: file.size, type: file.type, role })),
    })); }
    catch { setWarning("草稿仅保留在当前页面，请保持页面打开并备份文字"); }
  }, [state, assets]);

  function update(patch: Partial<LaunchpadState>) {
    if (submitting.current) return;
    if (!operation.current) setState((current) => ({ ...current, ...patch }));
    else if (patch.expanded !== undefined) setState((current) => ({ ...current, expanded: patch.expanded! }));
  }

  function addFiles(files: File[], role: SetupReference) {
    if (submitting.current) return;
    if (operation.current) {
      const available = [...files];
      const restored: LaunchpadAsset[] = [];
      for (const asset of operation.current.assets) {
        if (asset.uploadedId || assets.some((item) => item.id === asset.id)) continue;
        const index = available.findIndex((file) => file.name === asset.name && file.size === asset.size && file.type === asset.type);
        if (index < 0) continue;
        restored.push({ id: asset.id, file: available.splice(index, 1)[0], role: asset.role });
      }
      setAssets((current) => [...current, ...restored]);
      setError(available.length ? "重试时只能重新选择原请求中尚未上传的文件" : "");
      return;
    }
    const problem = validateAssetBatch(assets, files, role);
    if (problem) { setError(problem); return; }
    setAssets((current) => [...current, ...files.map((file) => ({ id: crypto.randomUUID(), file, role }))]);
    setError("");
  }

  function cycleRole(id: string) {
    if (operation.current || submitting.current) return;
    const asset = assets.find((item) => item.id === id);
    if (!asset) return;
    const role = cycleAssetRole(asset.role);
    const problem = validateAssetBatch(assets.filter((item) => item.id !== id), [asset.file], role);
    if (problem) { setError(problem); return; }
    setAssets((current) => current.map((item) => item.id === id ? { ...item, role } : item));
    setError("");
  }

  function applyRecipe(recipe: LaunchRecipe) {
    update({ text: recipe.prompt, recipeId: recipe.id, aspectRatio: recipe.aspectRatio,
      settings: { ...state.settings, default_channels: [...recipe.channels], text_overlay_preference: recipe.textOverlay,
        default_prompt: recipe.defaultPrompt } });
  }

  async function launch({ sendInitialMessage }: { sendInitialMessage: boolean }) {
    if (sendInitialMessage && creditsExhausted) return;
    if (initial.blocked) { setError("原请求身份无法恢复，请先在项目列表核对，不能安全创建新项目"); return; }
    if (submitting.current || (sendInitialMessage && !state.text.trim() && !assets.length && !operation.current)) return;
    if (!sendInitialMessage && !operation.current && !state.projectName.trim() && !assets.length && !countConfiguredSettings(state)) return;
    submitting.current = true; setBusy(true); setError("");
    operation.current ??= createLaunchOperation(state, assets, sendInitialMessage);
    setAttempted(true);
    const current = operation.current;
    try {
      const target = await executeLaunch(current, assets, () => {
        try { persistOperation(current); }
        catch { setWarning("请求身份仅保留在当前页面，请勿刷新或关闭页面"); }
      });
      await onProjectChange();
      await onCreditsChanged();
      try {
        for (const key of ["canvas:home", "canvas:home-create", "canvas:create-project", draftKey(target, "pending")]) localStorage.removeItem(key);
      } catch { setWarning("项目已完成，本地草稿清理失败，请在项目列表核对"); }
      operation.current = null;
      navigate(`/projects/${target}`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "创作未完成，请重试原请求");
    } finally { submitting.current = false; setBusy(false); }
  }

  return { state, assets, error, warning, busy, locked: attempted, target: operation.current?.target,
    canCreateOnly: !attempted && Boolean(state.projectName.trim() || assets.length || countConfiguredSettings(state)),
    missing: operation.current?.assets.filter((asset) => !asset.uploadedId && !assets.some((item) => item.id === asset.id)) ?? [],
    update, addFiles, cycleRole, applyRecipe, launch,
    removeAsset: (id: string) => { if (!operation.current && !submitting.current) setAssets((current) => current.filter((asset) => asset.id !== id)); },
    suggestName: () => update({ projectName: deriveProjectTitle(state.text, LAUNCH_RECIPES.find((item) => item.id === state.recipeId)?.label) }),
  };
}
