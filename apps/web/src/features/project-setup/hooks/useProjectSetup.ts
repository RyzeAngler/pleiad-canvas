import { useRef, useState } from "react";
import { uploadReference, uploadedReferenceId } from "../../assets/api";
import { ApiError, read, write, type ProjectSetup, type Snapshot } from "../../../shared/api/index";
import { draftKey, loadLocal } from "../../../shared/storage/local";
import {
  createSetupDraft, rebaseSetupDraft, REFERENCE_FIELDS, REFERENCE_LIMITS,
  saveSetupPath, setupCommand, setupDraftSchema, setupEdits, setupReceiptSchema,
  setupValues, type SetupDraft, type SetupReference, type SetupValues,
} from "../model/setup";

const setupKey = (id: string) => draftKey(id, "setup");

export function storeSetupDraft(projectId: string, draft: SetupDraft | null) {
  const key = setupKey(projectId);
  if (draft) localStorage.setItem(key, JSON.stringify(draft));
  else localStorage.removeItem(key);
}

export function useProjectSetup(
  projectId: string,
  incoming: ProjectSetup | null | undefined,
  reload: () => Promise<void>,
  initialDraft?: unknown,
) {
  const [storageWarning, setStorageWarning] = useState("");
  const [session, setSession] = useState<SetupDraft | null>(() => {
    const transferred = setupDraftSchema.safeParse(initialDraft);
    if (transferred.success) return transferred.data;
    try {
      return loadLocal(setupKey(projectId), null, setupDraftSchema.nullable());
    } catch {
      return null;
    }
  });
  const [acknowledged, setAcknowledged] = useState<ProjectSetup | null>(null);
  const [status, setStatus] = useState("");
  const [conflict, setConflict] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const latest = (acknowledged?.revision ?? 0) > (incoming?.revision ?? 0)
    ? acknowledged : incoming;
  const activeDraft = session ?? createSetupDraft(latest);
  const { values, pending, revision } = activeDraft;
  const dirty = Boolean(Object.keys(setupEdits(activeDraft)).length);
  const changedElsewhere = session !== null && (latest?.revision ?? 0) > revision;

  function remember(draft: SetupDraft | null) {
    setSession(draft);
    try {
      storeSetupDraft(projectId, draft);
    } catch {
      setStorageWarning("浏览器无法保存设定草稿，请保持页面打开。");
    }
  }

  function update(patch: Partial<SetupValues>, confirm?: keyof SetupValues) {
    if (inFlight.current || pending) return;
    if (!conflict) setStatus("");
    const explicit = new Set(activeDraft.explicit);
    if (confirm && !latest?.sources?.[confirm]) explicit.add(confirm);
    const next = { ...activeDraft, values: { ...values, ...patch }, explicit: [...explicit] };
    remember(Object.keys(setupEdits(next)).length ? next : null);
  }

  async function save() {
    if (inFlight.current || (!dirty && !pending)) return;
    const command = pending ?? setupCommand(activeDraft);
    inFlight.current = true;
    setBusy(true);
    setStatus("");
    remember({ ...activeDraft, pending: command });
    try {
      const receipt = await write({ path: saveSetupPath(projectId), body: command });
      const saved = setupReceiptSchema.parse(receipt.result);
      setAcknowledged(saved);
      remember(null);
      setConflict(false);
      setStatus("已保存");
      await reload();
    } catch (failure) {
      const rejected = failure instanceof ApiError && failure.status >= 400 && failure.status < 500 &&
        ![408, 425, 429].includes(failure.status);
      if (rejected) {
        remember({ ...activeDraft, pending: null });
        if (failure.status === 409 && failure.code === "revision_conflict") {
          setConflict(true);
          setStatus("项目设定已更新。草稿已保留，请载入最新设定后重新保存。");
          return;
        }
      }
      setStatus(rejected
        ? failure.message : "保存结果待确认，请核验原请求。");
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  async function loadLatest() {
    if (inFlight.current || pending) return;
    inFlight.current = true;
    setBusy(true);
    setStatus("");
    try {
      const snapshot = await read<Snapshot>(`/projects/${projectId}/snapshot`);
      const saved = snapshot.project_setup ?? null;
      const newest = (latest?.revision ?? 0) > (saved?.revision ?? 0) ? latest : saved;
      setAcknowledged(newest ?? null);
      const rebased = rebaseSetupDraft(activeDraft, newest);
      remember(Object.keys(setupEdits(rebased)).length ? rebased : null);
      setConflict(false);
      setStatus("已载入最新设定");
      await reload();
    } catch (failure) {
      setStatus(failure instanceof Error ? failure.message : "无法载入最新设定。");
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  async function upload(kind: SetupReference, files: FileList | File[]) {
    if (inFlight.current || pending) return;
    const field = REFERENCE_FIELDS[kind];
    const ids = [...values[field]];
    if (ids.length + files.length > REFERENCE_LIMITS[kind]) {
      setStatus(`此处最多上传 ${REFERENCE_LIMITS[kind]} 张图片。`);
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setStatus("");
    try {
      for (const file of Array.from(files)) {
        const receipt = await uploadReference(projectId, file, kind, crypto.randomUUID());
        ids.push(uploadedReferenceId(receipt));
        remember({ ...activeDraft, values: { ...values, [field]: [...ids] } });
      }
      await reload();
    } catch (failure) {
      setStatus(failure instanceof Error ? failure.message : "上传失败。");
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }

  return {
    values, saved: setupValues(latest), hasSaved: Boolean(latest), pending,
    dirty, busy, status, storageWarning, conflict: conflict || changedElsewhere,
    update, save, upload, loadLatest,
  };
}
