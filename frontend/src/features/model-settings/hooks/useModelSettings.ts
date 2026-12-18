import { useCallback, useEffect, useRef, useState } from "react";
import { useBlocker, useNavigate, useSearchParams } from "react-router-dom";
import { z } from "zod";
import { ApiError, read } from "@/lib/api";
import { modelApiTypesSchema, modelReceiptSchema, modelReturnPath, modelSlotSchema, modelSnapshotSchema, writeModel, type ModelApiTypes, type ModelRole, type ModelSlot, type ModelSnapshot } from "@/features/model-settings/api";
import { roles, checkLabels, requiredChecks, formSchema, pendingSchema, storageKey, formFor, isActivatableDraft, slotFor, validateForm, type ModelForm, type TestAction, type PendingCommand } from "@/features/model-settings/model/form";
import { useModelSettingsStream } from "@/features/model-settings/hooks/useModelSettingsStream";

export function useModelSettings(readOnly = false) {
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const returnPath = modelReturnPath(search.get("returnTo"));
  const [snapshot, setSnapshot] = useState<ModelSnapshot | null>(null);
  const [apiTypes, setApiTypes] = useState<ModelApiTypes | null>(null);
  const snapshotRef = useRef<ModelSnapshot | null>(null);
  const loaded = useRef(false);
  const [forms, setForms] = useState<Record<ModelRole, ModelForm>>({
    text: formFor(null),
    vision: formFor(null),
    image: formFor(null),
  });
  const [errors, setErrors] = useState<Record<ModelRole, string>>({
    text: "",
    vision: "",
    image: "",
  });
  const [error, setError] = useState("");
  const [retryLoad, setRetryLoad] = useState(0);
  const [conflicts, setConflicts] = useState<Record<ModelRole, boolean>>({
    text: false,
    vision: false,
    image: false,
  });
  const [notice, setNotice] = useState("");
  const [storageError, setStorageError] = useState("");
  const [ready, setReady] = useState(false);
  const [streamSequence, setStreamSequence] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [testAction, setTestAction] = useState<TestAction | null>(null);
  const [pending, setPending] = useState<PendingCommand | null>(null);
  const pendingRef = useRef<PendingCommand | null>(null);
  const leaving = useRef<HTMLDialogElement>(null);
  const testDialog = useRef<HTMLDialogElement>(null);
  const dirty = !readOnly && roles.some((role) => forms[role].dirty);
  const hasActivatableDraft = !readOnly && (snapshot?.roles.some(isActivatableDraft) ?? false);
  const blocker = useBlocker(!readOnly && (dirty || pending !== null));

  const applySnapshot = useCallback((next: ModelSnapshot) => {
    if (
      snapshotRef.current === null ||
      next.configuration_sequence >= snapshotRef.current.configuration_sequence
    ) {
      snapshotRef.current = next;
      setSnapshot(next);
      if (loaded.current)
        setForms(
          (current) =>
            Object.fromEntries(
              roles.map((role) => {
                const slot = slotFor(next, role);
                return [
                  role,
                  !readOnly && current[role].dirty
                    ? current[role]
                    : formFor(slot.draft ?? slot.active, slot.revision),
                ];
              }),
            ) as Record<ModelRole, ModelForm>,
        );
    }
    return snapshotRef.current;
  }, [readOnly]);
  const refresh = useCallback(async (signal?: AbortSignal) => applySnapshot(modelSnapshotSchema.parse(await read<unknown>("/admin/models", signal))), [applySnapshot]);
  useModelSettingsStream(streamSequence, applySnapshot, refresh, setError);

  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    async function initialize() {
      try {
        const [next, supported] = await Promise.all([
          refresh(controller.signal),
          read<unknown>("/admin/model-api-types", controller.signal).then(
            (value) => modelApiTypesSchema.parse(value),
          ),
        ]);
        if (!live) return;
        const initial = {
          text: formFor(
            slotFor(next, "text").draft ?? slotFor(next, "text").active,
            slotFor(next, "text").revision,
          ),
          vision: formFor(slotFor(next, "vision").draft ?? slotFor(next, "vision").active, slotFor(next, "vision").revision),
          image: formFor(
            slotFor(next, "image").draft ?? slotFor(next, "image").active,
            slotFor(next, "image").revision,
          ),
        };
        if (!readOnly) {
          try {
            const saved = localStorage.getItem(storageKey);
            if (saved !== null) {
              const stored = z
                .object({ text: formSchema, vision: formSchema.default(formFor(null)), image: formSchema })
                .parse(JSON.parse(saved));
              for (const role of roles)
                if (stored[role].dirty)
                  initial[role] = { ...stored[role], key: "" };
            }
            const command = localStorage.getItem(`${storageKey}:pending`);
            if (command !== null) {
              const value = pendingSchema.parse(JSON.parse(command));
              pendingRef.current = value;
              setPending(value);
            }
          } catch {
            setStorageError("无法恢复本地草稿，请核对配置。");
          }
        }
        setForms(initial);
        setApiTypes(supported);
        loaded.current = true;
        setStreamSequence(next.configuration_sequence);
        setReady(true);
      } catch (failure) {
        if (live)
          setError(
            failure instanceof Error ? failure.message : String(failure),
          );
      }
    }
    void initialize();
    return () => {
      live = false;
      controller.abort();
    };
  }, [readOnly, refresh, retryLoad]);

  useEffect(() => {
    if (readOnly || !ready) return;
    try {
      const saved = Object.fromEntries(
        roles.map((role) => [role, { ...forms[role], key: undefined }]),
      );
      localStorage.setItem(storageKey, JSON.stringify(saved));
    } catch {
      setStorageError("草稿仅保留在当前页面。");
    }
  }, [forms, readOnly, ready]);

  useEffect(() => {
    if (!readOnly) return;
    pendingRef.current = null;
    setPending(null);
    setTestAction(null);
    setConflicts({ text: false, vision: false, image: false });
    setStorageError("");
    const current = snapshotRef.current;
    if (current)
      setForms(
        Object.fromEntries(
          roles.map((role) => {
            const slot = slotFor(current, role);
            return [role, formFor(slot.draft ?? slot.active, slot.revision)];
          }),
        ) as Record<ModelRole, ModelForm>,
      );
  }, [readOnly]);

  useEffect(() => {
    if (!dirty) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  useEffect(() => {
    function focus() {
      void refresh().catch((failure) => setError(String(failure)));
    }
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [refresh]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (blocker.state === "blocked") leaving.current?.showModal();
  }, [blocker]);

  function change(role: ModelRole, patch: Partial<ModelForm>) {
    if (readOnly) return;
    setForms((current) => ({
      ...current,
      [role]: { ...current[role], ...patch, dirty: true },
    }));
    setErrors((current) => ({ ...current, [role]: "" }));
    setNotice("");
  }

  function remember(value: PendingCommand | null) {
    if (readOnly) return;
    pendingRef.current = value;
    setPending(value);
    try {
      if (value === null) localStorage.removeItem(`${storageKey}:pending`);
      else localStorage.setItem(`${storageKey}:pending`, JSON.stringify(value));
    } catch {
      setStorageError("操作身份仅保留在当前页面，请保持页面打开。");
    }
  }

  async function command(path: string, body: Record<string, unknown>) {
    if (readOnly) throw new Error("当前账号仅可读取模型设置");
    if (pendingRef.current !== null) throw new Error("请先核验原请求");
    const operation = { path, command_id: crypto.randomUUID() };
    remember(operation);
    try {
      const receipt = await writeModel(path, {
        ...body,
        command_id: operation.command_id,
      });
      if (receipt.command_id !== operation.command_id)
        throw new Error("请求回执身份不一致");
      remember(null);
      return receipt;
    } catch (failure) {
      if (
        failure instanceof ApiError &&
        failure.status >= 400 &&
        failure.status < 500
      )
        remember(null);
      throw failure;
    }
  }

  async function saveRole(role: ModelRole): Promise<ModelSlot> {
    if (readOnly) throw new Error("当前账号仅可读取模型设置");
    const current = snapshotRef.current;
    if (current === null) throw new Error("模型设置尚未读取完成");
    const slot = slotFor(current, role);
    const form = forms[role];
    if (!form.dirty && (slot.draft !== null || slot.active !== null))
      return slot;
    const problem = validateForm(form, role);
    if (problem) {
      setErrors((previous) => ({ ...previous, [role]: problem }));
      throw new Error(problem);
    }
    let receipt;
    try {
      receipt = await command(`/admin/models/${role}/drafts`, {
        expected_revision: form.expectedRevision,
        base_configuration_id: form.baseConfigurationId,
        api_type: form.apiType ?? (role !== "image" ? "openai_chat_completions" : "openai_images"),
        base_url: form.baseUrl.trim(),
        model_name: form.modelName.trim(),
        timeout_seconds: Number(form.timeout),
        ...(role !== "image"
          ? { text_options: { max_output_tokens: Number(form.outputLimit) } }
          : { image_options: { size: form.size, quality: form.quality, watermark: form.watermark, max_images_per_execution: Number(form.maxImages) } }),
        credential_change:
          form.keyOperation === "replace"
            ? { operation: "replace", api_key: form.key }
            : { operation: form.keyOperation },
      });
    } catch (failure) {
      if (
        failure instanceof ApiError &&
        failure.code === "revision_conflict"
      ) {
        await refresh();
        setConflicts((previous) => ({ ...previous, [role]: true }));
      }
      throw failure;
    }
    const saved = modelSlotSchema.parse(receipt.result);
    const latest = snapshotRef.current;
    if (
      latest === null ||
      receipt.configuration_sequence >= latest.configuration_sequence
    ) {
      const next = {
        ...current,
        configuration_sequence: receipt.configuration_sequence,
        roles: (latest ?? current).roles.map((entry) =>
          entry.role === role ? saved : entry,
        ),
      };
      snapshotRef.current = next;
      setSnapshot(next);
    }
    setForms((previous) => ({
      ...previous,
      [role]: formFor(saved.draft ?? saved.active, saved.revision),
    }));
    setConflicts((previous) => ({ ...previous, [role]: false }));
    return saved;
  }

  async function reconcile() {
    if (readOnly || pending === null) return;
    setBusy(true);
    setError("");
    try {
      const receipt = modelReceiptSchema.parse(
        await read<unknown>(`/admin/model-commands/${pending.command_id}`),
      );
      if (receipt.command_id !== pending.command_id)
        throw new Error("请求回执身份不一致");
      const next = await refresh();
      const targetRole = pending.path.split("/")[3];
      setForms(
        (previous) =>
          Object.fromEntries(
            roles.map((role) => {
              const slot = slotFor(next, role);
              return [
                role,
                role === targetRole || !previous[role].dirty
                  ? formFor(slot.draft ?? slot.active, slot.revision)
                  : previous[role],
              ];
            }),
          ) as Record<ModelRole, ModelForm>,
      );
      remember(null);
      setNotice("已核验原请求");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function runTest() {
    if (readOnly) return;
    const action = testAction;
    if (action === null) return;
    testDialog.current?.close();
    setTestAction(null);
    setBusy(true);
    setError("");
    setErrors((current) => ({ ...current, [action.role]: "" }));
    try {
      const slot = await saveRole(action.role);
      const configuration = slot.draft ?? slot.active;
      if (configuration === null) throw new Error("请先填写模型配置");
      await command(`/admin/models/${action.role}/tests`, {
        configuration_id: configuration.configuration_id,
        checks: action.checks,
        max_provider_calls: action.calls,
      });
      await refresh();
    } catch (failure) {
      setErrors((current) => ({
        ...current,
        [action.role]:
          failure instanceof Error ? failure.message : String(failure),
      }));
    } finally {
      setBusy(false);
    }
  }

  function askTest(action: TestAction) {
    if (readOnly) return;
    setTestAction(action);
    testDialog.current?.showModal();
  }

  async function save(activate: boolean, leave = false) {
    if (readOnly) return;
    if (activate && !dirty && !hasActivatableDraft) return;
    setBusy(true);
    setError("");
    try {
      for (const role of roles) if (forms[role].dirty) await saveRole(role);
      if (activate) {
        const current = snapshotRef.current;
        if (current === null) throw new Error("模型设置尚未读取完成");
        const targets = current.roles.filter(
          (slot) =>
            slot.draft !== null &&
            slot.draft.configuration_id !== slot.active?.configuration_id,
        );
        const activation = targets.map((slot) => {
          const configuration = slot.draft;
          if (configuration === null) throw new Error("缺少配置草稿");
          const tests = slot.tests.filter(
            (test) =>
              test.configuration_id === configuration.configuration_id &&
              test.state === "passed",
          );
          const passed = new Set(
            tests.flatMap((test) =>
              test.checks
                .filter((check) => check.state === "passed")
                .map((check) => check.name),
            ),
          );
          const missing = requiredChecks[slot.role].filter(
            (name) => !passed.has(name),
          );
          if (missing.length) {
            const message = `请先测试${missing.map((name) => checkLabels[name]).join("、")}`;
            setErrors((previous) => ({ ...previous, [slot.role]: message }));
            throw new Error(message);
          }
          return {
            role: slot.role,
            expected_revision: slot.revision,
            configuration_id: configuration.configuration_id,
            test_ids: tests.map((test) => test.test_id),
          };
        });
        if (activation.length > 0)
          await command("/admin/model-activations", { roles: activation });
      }
      await refresh();
      setErrors({ text: "", vision: "", image: "" });
      setNotice("已保存");
      if (leave) {
        leaving.current?.close();
        if (blocker.state === "blocked") blocker.proceed();
        else navigate(returnPath);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      if (
        failure instanceof ApiError &&
        failure.code === "revision_conflict"
      )
        await refresh();
    } finally {
      setBusy(false);
    }
  }

  function leave() {
    navigate(returnPath);
  }

  async function retryPreview(testId: string) {
    if (readOnly) return;
    setBusy(true);
    setError("");
    try {
      await command(`/admin/model-tests/${testId}/preview-retrievals`, {});
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  function discard() {
    if (readOnly) return;
    try {
      localStorage.removeItem(storageKey);
      leaving.current?.close();
      if (blocker.state === "blocked") blocker.proceed();
      else navigate(returnPath);
    } catch {
      setStorageError("本地草稿未能清理，请继续编辑或保存。");
      leaving.current?.close();
    }
  }

  function reviewConflict(role: ModelRole) {
    if (readOnly) return;
    const current = snapshotRef.current;
    if (current === null) return;
    const slot = slotFor(current, role);
    setForms((previous) => ({
      ...previous,
      [role]: {
        ...previous[role],
        expectedRevision: slot.revision,
        baseConfigurationId:
          slot.draft?.configuration_id ?? slot.active?.configuration_id ?? null,
      },
    }));
    setConflicts((previous) => ({ ...previous, [role]: false }));
    setErrors((previous) => ({ ...previous, [role]: "" }));
    setError("");
  }

  async function deactivate(role: ModelRole) {
    if (readOnly) return;
    const current = snapshotRef.current;
    if (current === null) return;
    setBusy(true);
    setError("");
    try {
      await command(`/admin/models/${role}/deactivations`, {
        expected_revision: slotFor(current, role).revision,
      });
      await refresh();
      setNotice("已停用");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return { ready, snapshot, apiTypes, error, setError, setRetryLoad, leave, returnPath, pending: readOnly ? null : pending, busy, reconcile, storageError, forms, conflicts, errors, change, askTest, reviewConflict, retryPreview, deactivate, notice, dirty, hasActivatableDraft, save, testDialog, setTestAction, testAction, runTest, leaving, blocker, discard };
}
