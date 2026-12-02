import type { AnnotationRef } from "../features/assets/model/annotations";
import { ProjectStreamContext } from "../shared/stream/context";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  PaperPlaneTilt,
  Paperclip,
  ArrowDown,
  X,
  CircleNotch,
  Square,
  ChatCircle,
} from "@phosphor-icons/react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useComposer } from "../features/conversation/hooks/useComposer";
import { contentUrl } from "../features/assets/api";
import { draftKey } from "../shared/storage/local";
import { useProject } from "../features/projects/hooks/useProject";
import { useDragDrop } from "../shared/hooks/useDragDrop";
import { ConversationTurn, ExecutionStatus } from "../features/conversation/components/ConversationTurn";
import { AgentTaskPanel } from "../features/agent-tasks/components/AgentTasks";
import { withAssignmentTitles } from "../features/agent-tasks/model/task-titles";
import { ReferencePreview } from "../features/assets/components/ReferencePreview";
import { versionLabel } from "../features/assets/model/image-presentation";
import { AssistantAvatar } from "../features/conversation/components/AssistantIdentity";
import { IntentChipsBar } from "../features/conversation/components/IntentChipsBar";
import { ProjectSetupBar } from "../features/project-setup/components/ProjectSetupBar";
import { ProjectSetupDrawer } from "../features/project-setup/components/ProjectSetupDrawer";
import { useProjectSetup } from "../features/project-setup/hooks/useProjectSetup";
import { legacyReferenceCount, REFERENCE_LIMITS } from "../features/project-setup/model/setup";
import type { CreditSummary } from "../features/auth/types";

const EMPTY_STARTERS = [
  "生成 3 张电商主图与小红书种草文案",
  "突出商品质感，做一组极简风上新海报",
  "先帮我分析商品图的核心卖点",
] as const;
const ignoreCreditRefresh = async () => undefined;

function ProjectWorkspaceView({
  projectId,
  onProjectChange,
  credits,
  onCreditsChanged = ignoreCreditRefresh,
  project,
}: {
  projectId: string;
  onProjectChange: () => Promise<void>;
  credits?: CreditSummary;
  onCreditsChanged?: () => Promise<void>;
  project: ReturnType<typeof useProject>;
}) {
  const { snapshot: source, connection, error, reload } = project;
  const snapshot = useMemo(() => source && { ...source, agent_tasks: withAssignmentTitles(source.agent_tasks ?? []) }, [source]);
  const location = useLocation();
  const setup = useProjectSetup(projectId, snapshot?.project_setup, reload, location.state?.setupDraft);
  const [setupOpen, setSetupOpen] = useState(() => Boolean(location.state?.setupDraft));
  function promoteProductReference(id: string) {
    const ids = setup.values.product_reference_ids;
    if (!ids.includes(id) && ids.length < REFERENCE_LIMITS.product)
      setup.update({ product_reference_ids: [...ids, id] });
    setSetupOpen(true);
  }
  const insufficientCredits =
    credits !== undefined &&
    !credits.unlimited &&
    credits.remaining !== null &&
    credits.remaining < credits.cost_turn;
  const { text, setText, attachments, setAttachments, taskRefs, setTaskRefs, annotationRefs, setAnnotationRefs, turnOverrides, setTurnOverrides, pending, storageWarning, setStorageWarning, notice, setNotice, busy, uploading, input, showConfiguration, execute, reconcile, upload, send } =
    useComposer(projectId, snapshot, reload, onProjectChange, onCreditsChanged, promoteProductReference, insufficientCredits);
  const navigate = useNavigate();
  const { assetId, versionId } = useParams();
  const chat = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const restoredChat = useRef(false);
  const scrollSaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastScrollTop = useRef<number | null>(null);
  const [unread, setUnread] = useState(false);
  const stream = useContext(ProjectStreamContext);
  const messageWatermark = snapshot?.project.chat_sequence;
  const surfaceCount = snapshot?.a2ui_surfaces?.length;
  const activeExecution = snapshot?.executions.find((execution) =>
    ["queued", "running", "waiting_children", "cancelling"].includes(execution.state),
  );
  const taskId = new URLSearchParams(location.search).get("task");
  const taskTrigger = useRef<HTMLElement | null>(null);
  const taskHistoryTrigger = useRef<HTMLButtonElement | null>(null);
  const previousTaskId = useRef(taskId);
  function closeSetup() {
    setSetupOpen(false);
    document.getElementById("project-setup-trigger")?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!taskId && previousTaskId.current) {
      const trigger = taskTrigger.current;
      const entry = trigger?.isConnected ? trigger : trigger && document.getElementById(trigger.id);
      const history = taskHistoryTrigger.current;
      const target = entry && !entry.closest("[hidden]") ? entry : history?.isConnected ? history : null;
      (target ?? document.getElementById("composer"))?.focus({ preventScroll: true });
      taskTrigger.current = null;
      taskHistoryTrigger.current = null;
    }
    previousTaskId.current = taskId;
  }, [taskId]);

  useEffect(() => {
    if (!versionId) return;
    const frame = requestAnimationFrame(() => {
      document.getElementById(`image-${versionId}`)?.scrollIntoView?.({ block: "center" });
    });
    return () => cancelAnimationFrame(frame);
  }, [versionId, snapshot?.asset_versions.length]);

  function openTask(id: string | null, trigger?: HTMLElement) {
    if (trigger) {
      taskTrigger.current = trigger;
      taskHistoryTrigger.current = trigger.closest(".conversation-turn")?.querySelector<HTMLButtonElement>(".work-record-trigger") ?? null;
    }
    if (id === taskId) return;
    const query = new URLSearchParams(location.search);
    if (id) query.set("task", id);
    else query.delete("task");
    navigate({ pathname: location.pathname, search: query.toString() });
  }

  useEffect(() => {
    const scroll = chat.current;
    if (!scroll) return;
    if (!restoredChat.current) {
      try {
        const saved = localStorage.getItem(draftKey(projectId, "chat-scroll"));
        if (saved !== null) scroll.scrollTop = Number(saved);
        else scroll.scrollTop = scroll.scrollHeight;
      } catch {
        setStorageWarning("阅读位置仅保留在当前页面");
      }
      restoredChat.current = true;
      following.current =
        scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 60;
    } else if (following.current) scroll.scrollTop = scroll.scrollHeight;
    else setUnread(true);
  }, [messageWatermark, surfaceCount, projectId, setStorageWarning]);

  useEffect(() => {
    if (!stream) return;
    let revision = stream.getMainRevision();
    let frame: number | undefined;
    const unsubscribe = stream.subscribe(() => {
      const next = stream.getMainRevision();
      if (next === revision) return;
      revision = next;
      if (!following.current) { setUnread(true); return; }
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const scroll = chat.current;
        if (scroll) scroll.scrollTop = scroll.scrollHeight;
      });
    });
    return () => { unsubscribe(); if (frame !== undefined) cancelAnimationFrame(frame); };
  }, [stream]);

  useEffect(() => {
    return () => {
      if (scrollSaveTimer.current !== undefined) {
        clearTimeout(scrollSaveTimer.current);
      }
      if (lastScrollTop.current !== null) {
        try {
          localStorage.setItem(
            draftKey(projectId, "chat-scroll"),
            String(lastScrollTop.current),
          );
        } catch {
          /* Ignore storage failures on unmount. */
        }
      }
    };
  }, [projectId]);

  const archived = snapshot?.project.archived_at !== null;
  const readonly = Boolean(archived);
  const locked = busy || uploading || pending !== null || readonly;
  const { dragging, dragProps } = useDragDrop(locked, (dropped) => {
    void upload(dropped);
  });

  if (!snapshot)
    return (
      <main className="loading" id="workspace">
        <CircleNotch size={24} className="spinning" />
        <p>{error || "正在读取项目…"}</p>
        <button onClick={() => void reload()}>重新读取</button>
      </main>
    );
  const preview = snapshot.asset_versions.find(
    (v) => v.asset_version_id === versionId && v.asset_id === assetId && v.role !== "generated",
  );
  const tasks = snapshot.agent_tasks ?? [];
  const selectedTask = tasks.find((task) => task.task_id === taskId);
  const showingTask = selectedTask && !preview && !setupOpen;
  const userMessages = snapshot.messages.filter((m) => m.role === "user");
  function referenceImage(id: string, annotations?: AnnotationRef) {
    if (locked) return;
    if (!attachments.includes(id) && attachments.length >= 12) {
      setNotice("最多引用 12 张图片");
      return;
    }
    setAttachments((current) =>
      current.includes(id) ? current : [...current, id],
    );
    if (annotations)
      setAnnotationRefs((current) => [
        ...current.filter((ref) => ref.asset_version_id !== id),
        annotations,
      ]);
    requestAnimationFrame(() => document.getElementById("composer")?.focus());
  }
  return (
    <main className={`conversation-page${showingTask ? " has-task-panel" : ""}${setupOpen ? " has-setup-drawer" : ""}`} id="workspace" aria-label="项目主会话">
      <ProjectSetupBar
        saved={setup.saved}
        hasSaved={setup.hasSaved}
        open={setupOpen}
        dirty={setup.dirty}
        pending={Boolean(setup.pending)}
        busy={setup.busy}
        readonly={readonly}
        historicalReferenceCount={snapshot.project_setup ? 0 : legacyReferenceCount(snapshot.asset_versions)}
        onSave={() => void setup.save()}
        onToggle={() => setupOpen ? closeSetup() : setSetupOpen(true)}
      />
      <div className="conversation-body">
        <div
          className="conversation-scroll"
          ref={chat}
          onScroll={(event) => {
            const el = event.currentTarget;
            following.current =
              el.scrollHeight - el.scrollTop - el.clientHeight < 60;
            if (following.current) setUnread(false);
            lastScrollTop.current = el.scrollTop;
            if (scrollSaveTimer.current === undefined) {
              scrollSaveTimer.current = setTimeout(() => {
                scrollSaveTimer.current = undefined;
                if (lastScrollTop.current === null) return;
                try {
                  localStorage.setItem(
                    draftKey(projectId, "chat-scroll"),
                    String(lastScrollTop.current),
                  );
                } catch {
                  setStorageWarning("阅读位置仅保留在当前页面");
                }
              }, 250);
            }
          }}
        >
          <div className="conversation-content">
            {archived && (
              <div className="status-note">
                项目已归档{" "}
                <button
                  onClick={() =>
                    void execute({
                      path: `/projects/${projectId}`,
                      body: {
                        method: "PATCH",
                        command_id: crypto.randomUUID(),
                        expected_revision: snapshot.project.revision,
                        title: snapshot.project.title,
                        archived: false,
                      },
                    })
                  }
                >
                  恢复项目
                </button>
              </div>
            )}
            {!userMessages.length && (
              <div className="conversation-empty">
                <AssistantAvatar hero />
                <h1>创作商品图片与文案</h1>
                <p className="conversation-empty-hint">
                  拖拽或粘贴商品参考图，告诉我你的目标渠道与风格偏好
                </p>
                <div className="empty-starters">
                  {EMPTY_STARTERS.map((prompt) => (
                    <button
                      type="button"
                      key={prompt}
                      disabled={locked}
                      onClick={() => {
                        setText(prompt);
                        document.getElementById("composer")?.focus();
                      }}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {userMessages.map((message) => (
              <ConversationTurn
                key={message.message_id}
                message={message}
                snapshot={snapshot}
                selectedVersionId={versionId}
                taskId={taskId}
                locked={locked}
                execute={execute}
                reload={reload}
                onCreditsChanged={onCreditsChanged}
                onTask={openTask}
                onReferenceImage={referenceImage}
              />
            ))}
            {snapshot.executions
              .filter(
                (e) =>
                  !userMessages.some((m) => m.execution_id === e.execution_id),
              )
              .map((execution) => (
                <ExecutionStatus
                  key={execution.execution_id}
                  execution={execution}
                  locked={locked}
                  execute={execute}
                  projectId={projectId}
                />
              ))}
            {assetId &&
              versionId &&
              !snapshot.asset_versions.some((v) => v.asset_version_id === versionId && v.asset_id === assetId) && (
                <p className="error">没有找到这张图片</p>
              )}
          </div>
        </div>
        {selectedTask && (
          <AgentTaskPanel
            task={selectedTask}
            onClose={() => openTask(null)}
            hidden={Boolean(preview || setupOpen)}
            versions={snapshot.asset_versions}
          />
        )}
      </div>
      <div className="composer-dock">
        <div className="composer-affordances">
          <IntentChipsBar saved={setup.saved} value={turnOverrides} disabled={locked} onChange={setTurnOverrides} />
          {unread && (
            <button
              className="new-messages"
              onClick={() => {
                if (chat.current)
                  chat.current.scrollTop = chat.current.scrollHeight;
                following.current = true;
                setUnread(false);
              }}
            >
              <ArrowDown size={14} />
              新消息
            </button>
          )}
        </div>
        <form
          className={`composer${dragging ? " is-dragging" : ""}`}
          onSubmit={send}
          {...dragProps}
        >
          {insufficientCredits && (
            <p className="credit-low-notice" role="status">
              当前模型积分不足，无法继续发起模型创作，但仍可自由浏览项目、编辑图文并导出 ZIP
            </p>
          )}
          {dragging && (
            <div className="drop-overlay" aria-hidden="true">
              松开鼠标上传商品参考图
            </div>
          )}
          {(notice || error) && (
            <p role="status" className={`notice ${error ? "error" : ""}`}>
              {error || notice}
            </p>
          )}
          {storageWarning && (
            <p role="alert" className="error">
              {storageWarning}
            </p>
          )}
          {showConfiguration && (
            <div className="status-note">
              请配置文本模型{" "}
              <Link
                to={`/admin/models?returnTo=${encodeURIComponent(location.pathname + location.search)}`}
              >
                去配置
              </Link>
            </div>
          )}
          {pending && (
            <div className="status-note">
              正在确认提交结果{" "}
              <button
                type="button"
                disabled={busy}
                onClick={() => void reconcile()}
              >
                核验原请求
              </button>
            </div>
          )}
          <div className="composer-context">
            {attachments.map((id, index) => {
              const image = snapshot.asset_versions.find((v) => v.asset_version_id === id);
              const setupVersionIds = [
                ...setup.values.product_reference_ids,
                ...setup.values.person_reference_ids,
                ...setup.values.style_reference_ids,
              ];
              const setupAssetIds = new Set(
                setupVersionIds
                  .map((versionId) => snapshot.asset_versions.find((v) => v.asset_version_id === versionId)?.asset_id)
                  .filter((assetId): assetId is string => Boolean(assetId)),
              );
              const canPromoteProduct =
                !locked &&
                !setup.busy &&
                !setup.pending &&
                image?.role !== "generated" &&
                (!image?.reference_kind || image.reference_kind === "general" || image.reference_kind === "product") &&
                !setupVersionIds.includes(id) &&
                !(image?.asset_id && setupAssetIds.has(image.asset_id)) &&
                setup.values.product_reference_ids.length < REFERENCE_LIMITS.product;
              return (
                <span className="context-chip" key={id}>
                  <Link
                    aria-label="预览待发送图片"
                    to={`/projects/${projectId}/assets/${image?.asset_id}/versions/${id}${location.search}`}
                  >
                    <img src={contentUrl(projectId, id)} alt="待发送附件" />
                  </Link>
                  {image?.role === "generated"
                    ? `作品 · ${versionLabel(image, snapshot.asset_versions)}`
                    : `参考图 ${index + 1}`}
                  {canPromoteProduct && (
                    <button
                      type="button"
                      className="context-chip-action"
                      onClick={() => promoteProductReference(id)}
                    >
                      设为商品原图
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="移除附件"
                    disabled={locked}
                    onClick={() => {
                      setAttachments((values) => values.filter((v) => v !== id));
                      setAnnotationRefs((values) =>
                        values.filter((v) => v.asset_version_id !== id),
                      );
                    }}
                  >
                    <X size={13} />
                  </button>
                </span>
              );
            })}
            {annotationRefs.map((ref) => (
              <span className="context-chip" key={ref.asset_version_id}>
                <ChatCircle size={15} />
                {ref.count} 处批注
                <button
                  type="button"
                  aria-label="移除批注引用"
                  disabled={locked}
                  onClick={() =>
                    setAnnotationRefs((current) =>
                      current.filter(
                        (item) =>
                          item.asset_version_id !== ref.asset_version_id,
                      ),
                    )
                  }
                >
                  <X size={13} />
                </button>
              </span>
            ))}
            {taskRefs.map((id) => (
              <span className="context-chip task-ref" key={id}>
                子任务 · {tasks.find((t) => t.task_id === id)?.title ?? id}
                <button
                  type="button"
                  aria-label="移除任务引用"
                  disabled={locked}
                  onClick={() =>
                    setTaskRefs((current) =>
                      current.filter((value) => value !== id),
                    )
                  }
                >
                  <X size={13} />
                </button>
              </span>
            ))}
          </div>
          <textarea
            rows={1}
            id="composer"
            aria-label="创作需求"
            maxLength={20000}
            value={text}
            readOnly={locked}
            onChange={(event) => setText(event.target.value)}
            placeholder={
              annotationRefs.length
                ? "描述如何调整这张图…"
                : "描述你的创作需求…"
            }
            onPaste={(event) => {
              if (event.clipboardData.files.length && !locked) {
                event.preventDefault();
                void upload(event.clipboardData.files);
              }
            }}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing &&
                event.nativeEvent.keyCode !== 229
              ) {
                event.preventDefault();
                if (!insufficientCredits && !locked && !activeExecution && (text.trim() || attachments.length))
                  event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <div className="composer-actions">
            <button
              type="button"
              className="icon-button"
              aria-label="添加商品图片"
              title="添加商品图片（支持拖拽或粘贴）"
              disabled={
                busy ||
                uploading ||
                readonly ||
                (pending !== null && !pending.upload)
              }
              onClick={() => input.current?.click()}
            >
              <Paperclip size={20} />
            </button>
            {uploading && <span className="upload-status" aria-live="polite">上传中</span>}
            {activeExecution ? (
              <button
                type="button"
                className="send stop"
                aria-label={activeExecution.state === "cancelling" ? "正在停止" : "停止生成"}
                title={activeExecution.state === "cancelling" ? "正在停止" : "停止生成"}
                disabled={busy || pending !== null || activeExecution.state === "cancelling"}
                onClick={() => void execute({
                  path: `/projects/${projectId}/executions/${activeExecution.execution_id}/cancellations`,
                  body: { command_id: crypto.randomUUID() },
                })}
              >
                {activeExecution.state === "cancelling"
                  ? <CircleNotch size={19} className="spinning" />
                  : <Square size={16} weight="fill" />}
              </button>
            ) : (
              <button
                className="send"
                aria-label="发送需求"
                title="发送需求 (Enter)"
                disabled={insufficientCredits || locked || (!text.trim() && !attachments.length)}
              >
                <PaperPlaneTilt size={19} weight="fill" />
              </button>
            )}
          </div>
        </form>
        {connection !== "已连接" && (
          <small className="connection-status" role="status">{connection}</small>
        )}
      </div>
      {setupOpen && <ProjectSetupDrawer projectId={projectId} setup={setup} readonly={readonly} onClose={closeSetup} />}
      <input
        ref={input}
        className="sr-only"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        aria-label="选择商品图片"
        onChange={(event) => {
          if (event.target.files) void upload(event.target.files);
        }}
      />
      {preview && (
        <ReferencePreview
          projectId={projectId}
          version={preview}
          versions={snapshot.asset_versions}
          attached={attachments.includes(preview.asset_version_id)}
          locked={locked}
          onClose={() => navigate(`/projects/${projectId}${location.search}`, { replace: true })}
          onReference={referenceImage}
        />
      )}
    </main>
  );
}

export function ProjectWorkspace(props: {
  projectId: string;
  onProjectChange: () => Promise<void>;
  credits?: CreditSummary;
  onCreditsChanged?: () => Promise<void>;
}) {
  const project = useProject(props.projectId);
  return <ProjectStreamContext value={project.stream}><ProjectWorkspaceView {...props} project={project} /></ProjectStreamContext>;
}
