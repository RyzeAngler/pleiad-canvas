import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { ApiError, write, type A2UISurface, type SubmitSurfaceAction } from "../../../shared/api/index";
import { draftKey, loadLocal } from "../../../shared/storage/local";
import { collectAnswers, missingAnswers, type DataModel, type InputComponent } from "../model/catalog";
import { writePointer } from "../model/pointer";

const modelSchema = z.record(z.string(), z.json());
const pendingSchema = z.object({
  command_id: z.string().min(1).max(128),
  expected_revision: z.number().int().positive(),
  action_id: z.enum(["submit_clarification", "use_defaults", "dismiss"]),
  values: modelSchema,
  attachment_version_ids: z.array(z.string()).max(12),
});
const draftSchema = z.object({
  revision: z.number().int().positive(),
  values: modelSchema,
  pending: pendingSchema.nullable(),
});
const receiptSchema = z.object({
  surface_id: z.string(),
  revision: z.number().int().positive(),
  state: z.enum(["submitted", "dismissed"]),
});

type Draft = { revision: number; values: DataModel; pending: SubmitSurfaceAction | null };

const ignoreCreditRefresh = async () => undefined;

export function useSurfaceDraft(
  surface: A2UISurface,
  inputs: InputComponent[],
  reload: () => Promise<void>,
  onCreditsChanged: () => Promise<void> = ignoreCreditRefresh,
) {
  const storageKey = draftKey(surface.project_id, `surface:${surface.surface_id}`);
  const baseline: Draft = { revision: surface.revision, values: surface.data_model ?? {}, pending: null };
  const [draft, setDraft] = useState<Draft>(() => {
    try {
      const saved = loadLocal(storageKey, null, draftSchema.nullable());
      return saved?.revision === surface.revision && (!saved.pending || saved.pending.expected_revision === surface.revision)
        ? saved : baseline;
    } catch {
      return baseline;
    }
  });
  const active = draft.revision === surface.revision ? draft : baseline;
  const latestDraft = useRef(active);
  const liveSurface = useRef(surface);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const [message, setMessage] = useState("");
  const [storageWarning, setStorageWarning] = useState("");
  const [invalidIds, setInvalidIds] = useState<string[]>([]);
  const [accepted, setAccepted] = useState<{
    state: "submitted" | "dismissed"; values: DataModel; revision: number;
  } | null>(null);
  const state = accepted && accepted.revision > surface.revision ? accepted.state : surface.state;
  const values = state === "submitted" ? surface.submitted_values ?? accepted?.values ?? {} : active.values;
  const pending = state === "open" ? active.pending : null;
  useEffect(() => { liveSurface.current = surface; }, [surface]);
  useEffect(() => {
    if (state === "open") return;
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // The stored revision cannot be used after a state change.
    }
  }, [state, storageKey]);

  function remember(next: Draft) {
    if (liveSurface.current.state !== "open" || liveSurface.current.revision !== next.revision) return;
    latestDraft.current = next;
    setDraft(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      setStorageWarning("浏览器无法保存这张卡片的草稿，请保持页面打开。");
    }
  }

  function update(binding: string, value: unknown) {
    if (state !== "open" || inFlight.current || pending) return;
    const current = latestDraft.current.revision === surface.revision ? latestDraft.current : baseline;
    try {
      remember({ ...current, values: writePointer(current.values, binding, value) });
      setInvalidIds((ids) => ids.filter((id) => inputs.find((component) => component.id === id)?.bind !== binding));
      setMessage("");
    } catch {
      setMessage("此选项暂时无法编辑。");
    }
  }

  async function submit(action: SubmitSurfaceAction["action_id"]) {
    if (state !== "open" || inFlight.current) return;
    const operation = pending?.action_id ?? action;
    const effective = operation === "use_defaults" ? baseline.values : active.values;
    if (!pending && operation !== "dismiss") {
      const missing = missingAnswers(inputs, effective);
      if (missing.length) {
        setInvalidIds(missing.map((component) => component.id));
        setMessage(`请填写或选择：${missing.map((component) => component.label).join("、")}`);
        return;
      }
    }
    const { bound, attachments } = collectAnswers(inputs, effective);
    if (!pending && operation === "submit_clarification" && attachments.length > 12) {
      setMessage("最多提交 12 张补充图片。");
      return;
    }
    const command: SubmitSurfaceAction = pending ?? {
      command_id: crypto.randomUUID(),
      expected_revision: surface.revision,
      action_id: operation,
      values: operation === "submit_clarification" ? bound : {},
      attachment_version_ids: operation === "submit_clarification" ? attachments : [],
    };

    inFlight.current = true;
    setBusy(true);
    setMessage("");
    remember({ ...active, pending: command });
    try {
      const receipt = await write({
        path: `/projects/${surface.project_id}/surfaces/${surface.surface_id}/actions`,
        body: command,
      });
      const confirmation = receiptSchema.parse(receipt.result);
      if (confirmation.surface_id !== surface.surface_id || confirmation.revision <= surface.revision)
        throw new Error("确认回执与卡片不匹配");
      setAccepted({ state: confirmation.state, values: operation === "use_defaults" ? bound : command.values ?? {}, revision: confirmation.revision });
      await reload();
      try {
        await onCreditsChanged();
      } catch {
        // Credit refresh is supplementary to the already-confirmed surface action.
      }
    } catch (failure) {
      if (failure instanceof ApiError && failure.status >= 400 && failure.status < 500 &&
          ![408, 425, 429].includes(failure.status)) {
        remember({ ...active, pending: null });
        setMessage(failure.message);
        if (failure.status === 409 || failure.status === 404) await reload();
      } else {
        setMessage("提交结果待确认，请核验并重试原请求。");
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return { state, values, pending, busy, message, storageWarning, invalidIds, update, submit };
}
