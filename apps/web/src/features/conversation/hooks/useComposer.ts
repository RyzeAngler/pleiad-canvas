import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ApiError, pendingSchema, receiptSchema, read, write, type Pending, type Receipt, type SendMessage, type Snapshot, type TurnOverrides } from "../../../shared/api/index";
import { draftKey, loadLocal } from "../../../shared/storage/local";
import { composerSchema } from "../model/draft";
import type { AnnotationRef } from "../../assets/model/annotations";

const ignoreCreditRefresh = async () => undefined;

export function useComposer(
  projectId: string,
  snapshot: Snapshot | null,
  reload: () => Promise<void>,
  onProjectChange: () => Promise<void>,
  onCreditsChanged: () => Promise<void> = ignoreCreditRefresh,
  onProductUpload?: (id: string) => void,
  creditsExhausted = false,
) {
  const [text, setText] = useState("");
  const [attachments, setAttachments] = useState<string[]>([]);
  const [taskRefs, setTaskRefs] = useState<string[]>([]);
  const [annotationRefs, setAnnotationRefs] = useState<AnnotationRef[]>([]);
  const [turnOverrides, setTurnOverrides] = useState<TurnOverrides>({});
  const [pending, setPending] = useState<Pending | null>(null);
  const [storageWarning, setStorageWarning] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const location = useLocation();
  const initialNavigation = useRef(location.state);
  const navigate = useNavigate();
  const [showConfiguration, setShowConfiguration] = useState(false);
  const [conversation, setConversation] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const activeExecution = snapshot?.executions.find((execution) => ["queued", "running", "waiting_children", "cancelling"].includes(execution.state));
  useEffect(() => {
    try {
      setPending(
        loadLocal<Pending | null>(
          draftKey(projectId, "pending"),
          null,
          pendingSchema.nullable(),
        ),
      );
      const saved = loadLocal(
        draftKey(projectId, "composer"),
        { text: "", attachments: [] as string[] },
        composerSchema,
      );
      setText(saved.text);
      setAttachments(saved.attachments);
      setTaskRefs(saved.taskRefs ?? []);
      setAnnotationRefs(saved.annotationRefs ?? []);
      setTurnOverrides(saved.turnOverrides ?? {});

    } catch {
      setStorageWarning(
        "草稿仅保留在当前页面。浏览器存储不可用或草稿格式损坏，请复制保留。",
      );
    }
    if (initialNavigation.current?.composerTransfer) {
      const transferred = composerSchema
        .extend({ pending: pendingSchema.nullable() })
        .parse(initialNavigation.current.composerTransfer);
      setText(transferred.text);
      setAttachments(transferred.attachments);
      setTurnOverrides(transferred.turnOverrides ?? {});
      setPending(transferred.pending);
    }
    if (typeof initialNavigation.current?.storageWarning === "string")
      setStorageWarning(initialNavigation.current.storageWarning);
    if (typeof initialNavigation.current?.notice === "string")
      setNotice(initialNavigation.current.notice);
    if (initialNavigation.current?.modelConfigurationRequired === true)
      setShowConfiguration(true);
    setDraftLoaded(true);
    const refreshCapabilities = () => {
      read<{ conversation: boolean }>("/capabilities")
        .then((value) => setConversation(value.conversation))
        .catch((failure) => setNotice(String(failure)));
    };
    refreshCapabilities();
    window.addEventListener("focus", refreshCapabilities);
    return () => window.removeEventListener("focus", refreshCapabilities);
  }, [projectId]);

  useEffect(() => {
    if (
      location.state?.composerTransfer ||
      location.state?.storageWarning ||
      location.state?.notice
    )
      navigate(location.pathname + location.search, {
        replace: true,
        state: null,
      });
  }, [location, navigate]);

  useEffect(() => {
    if (!draftLoaded) return;
    try {
      localStorage.setItem(
        draftKey(projectId, "composer"),
        JSON.stringify({ text, attachments, taskRefs, annotationRefs, turnOverrides }),
      );
    } catch {
      setStorageWarning("草稿仅保留在当前页面，请复制保留。");
    }
  }, [projectId, text, attachments, taskRefs, annotationRefs, turnOverrides, draftLoaded]);

  function savePending(value: Pending | null) {
    setPending(value);
    try {
      if (value)
        localStorage.setItem(
          draftKey(projectId, "pending"),
          JSON.stringify(value),
        );
      else localStorage.removeItem(draftKey(projectId, "pending"));
    } catch {
      setStorageWarning("请求身份仅保留在当前页面，请保持页面打开以核验结果。");
    }
  }

  async function accept(receipt: Receipt, operation: Pending) {
    if (operation.path.endsWith("/messages")) {
      setTaskRefs([]);
      setAnnotationRefs([]);
      setText("");
      setAttachments([]);
      setTurnOverrides({});
    }
    if (operation.upload) {
      const asset = receipt.result.asset_version;
      if (
        asset &&
        typeof asset === "object" &&
        !Array.isArray(asset) &&
        "asset_version_id" in asset &&
        typeof asset.asset_version_id === "string"
      ) {
        const id = asset.asset_version_id;
        setAttachments((values) =>
          values.includes(id) ||
          values.length >= 12
            ? values
            : [...values, id],
        );
        if (operation.body.reference_kind === "product") onProductUpload?.(id);
      }
    }

    savePending(null);
    setNotice("");
    await reload();
    await onProjectChange();
    if (operation.path.endsWith("/messages")) await onCreditsChanged();
  }

  async function execute(operation: Pending, form?: FormData) {
    setBusy(true);
    setNotice("");
    savePending(operation);
    try {
      await accept(await write(operation, form), operation);
      return true;
    } catch (failure) {
      if (failure instanceof ApiError && failure.status < 500)
        savePending(null);
      if (
        failure instanceof ApiError &&
        failure.code === "model_not_configured"
      )
        setShowConfiguration(true);
      setNotice(
        failure instanceof ApiError
          ? failure.message
          : "请求结果待确认。请核验原请求，草稿已保留。",
      );
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function reconcile() {
    if (!pending) return;
    setBusy(true);
    try {
      await accept(
        receiptSchema.parse(
          await read<Receipt>(`/commands/${pending.body.command_id}`),
        ),
        pending,
      );
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) {
        if (pending.upload)
          setNotice("原上传尚无回执。请重新选择同一文件以重试原命令。");
        else await execute(pending);
      } else setNotice(String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function upload(files: FileList | File[]) {
    if (busy || uploading || (pending && !pending.upload)) return;
    if (attachments.length + files.length > 12) {
      setNotice("最多引用 12 张图片");
      return;
    }
    setUploading(true);
    try {
      for (const [fileIndex, file] of Array.from(files).entries()) {
        if (file.size > 25 * 1024 * 1024) {
          setNotice(`${file.name} 超过 25 MiB，请重新选择。`);
          break;
        }
        const operation: Pending = (fileIndex === 0 ? pending : null) ?? {
          path: `/projects/${projectId}/uploads`,
          // Composer uploads default to turn-level general references; Home handoff retries preserve reference_kind="product".
          body: { command_id: crypto.randomUUID() },
          upload: true,
        };
        const form = new FormData();
        form.append("file", file);
        form.append("role", "reference");
        if (operation.body.reference_kind === "product") form.append("reference_kind", "product");
        form.append("command_id", String(operation.body.command_id));
        savePending(operation);
        setBusy(true);
        try {
          await accept(await write(operation, form), operation);
        } catch (failure) {
          if (failure instanceof ApiError && failure.status < 500)
            savePending(null);
          setNotice(
            failure instanceof ApiError
              ? `${file.name} 上传失败。${failure.message}`
              : `${file.name} 上传结果待确认，请核验原请求。`,
          );
          break;
        } finally {
          setBusy(false);
        }
      }
    } finally {
      setUploading(false);
      if (input.current) input.current.value = "";
    }
  }

  function send(event: FormEvent) {
    event.preventDefault();
    if (
      creditsExhausted ||
      busy ||
      uploading ||
      pending ||
      activeExecution ||
      snapshot?.project.archived_at ||
      (!text.trim() && !attachments.length)
    )
      return;
    if (!conversation) {
      setShowConfiguration(true);
      return;
    }
    const body: SendMessage = {
      command_id: crypto.randomUUID(),
      text,
      attachment_version_ids: attachments,
      target_execution_id: null,
      referenced_task_ids: taskRefs,
      annotation_references: annotationRefs.map(
        ({ asset_version_id, revision }) => ({ asset_version_id, revision }),
      ),
      ...(Object.values(turnOverrides).some((value) => value != null)
        ? { turn_overrides: turnOverrides } : {}),
    };
    void execute({ path: `/projects/${projectId}/messages`, body });
  }

  return { text, setText, attachments, setAttachments, taskRefs, setTaskRefs, annotationRefs, setAnnotationRefs, turnOverrides, setTurnOverrides, pending, storageWarning, setStorageWarning, notice, setNotice, busy, uploading, input, showConfiguration, execute, reconcile, upload, send };
}
