import { useAgentTask } from "../hooks/useAgentTask";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle, CircleNotch, CaretRight, X, WarningCircle, TreeStructure, ArrowDown, ArrowUp } from "@phosphor-icons/react";
import { type AgentTask, type AssetVersion } from "../../../shared/api/index";
import { MessageContent } from "../../../shared/ui/MessageContent";
import { AgentTimeline } from "../../conversation/components/AgentTimeline";
import { reasons } from "../../conversation/model/execution-status";

const labels: Record<AgentTask["state"], string> = {
  accepted: "等待执行", running: "执行中", paused: "已暂停", stopping: "正在停止",
  succeeded: "已完成", failed: "失败", cancelled: "已停止", blocked: "需要处理",
};
function TaskState({ state }: { state: AgentTask["state"] }) {
  if (state === "succeeded") return <CheckCircle size={19} weight="fill" />;
  if (state === "failed" || state === "blocked") return <WarningCircle size={19} weight="fill" />;
  if (state === "cancelled") return <X size={19} />;
  return <CircleNotch size={19} className={state === "running" ? "spinning" : ""} />;
}

export function AgentTaskEntry({ task, selected, onOpen }: {
  task: AgentTask; selected: boolean;
  onOpen: (id: string, trigger: HTMLButtonElement) => void;
}) {
  return (
    <button id={`task-entry-${task.task_id}`} className={`agent-task ${task.state}${selected ? " selected" : ""}`}
      aria-expanded={selected} aria-haspopup="dialog" aria-controls={selected ? "task-panel" : undefined}
      aria-label={`查看子任务 ${task.title} ${labels[task.state]}`}
      onClick={(event) => onOpen(task.task_id, event.currentTarget)}>
      <strong>{task.title}</strong><small>{labels[task.state]}</small><CaretRight size={14} aria-hidden="true" />
    </button>
  );
}

export function AgentTaskPanel({ task, onClose, hidden = false, versions = [] }: { task: AgentTask; onClose: () => void; hidden?: boolean; versions?: AssetVersion[] }) {
  const closeButton = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const completedView = useRef(false);
  const [unread, setUnread] = useState<"activity" | "result" | null>(null);
  useEffect(() => {
    if (!hidden) closeButton.current?.focus({ preventScroll: true });
    // Opening owns focus; background events and temporary modal coverage do not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    following.current = true;
    completedView.current = false;
    setUnread(null);
  }, [task.task_id]);
  useEffect(() => {
    function dismiss(event: KeyboardEvent) {
      if (hidden || event.key !== "Escape" || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        document.querySelector('dialog[open], [role="dialog"][aria-modal="true"], .editor-workspace')) return;
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault(); onClose();
    }
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [hidden, onClose]);
  const onActivity = useCallback(() => {
    const scroll = body.current;
    if (!scroll) return;
    const completed = Boolean(scroll.querySelector(".task-result-first"));
    // A settled result stays at the top while subsequent history pages arrive.
    if (completed && completedView.current) return;
    completedView.current = completed;
    if (following.current) scroll.scrollTop = completed ? 0 : scroll.scrollHeight;
    else setUnread(completed ? "result" : "activity");
  }, []);
  return (
    <section id="task-panel" className="task-panel" role="dialog" aria-modal="false" aria-labelledby="task-panel-title" hidden={hidden}>
      <header className="task-panel-header">
        <span className="task-panel-icon" aria-hidden="true"><TreeStructure size={20} /></span>
        <h2 className="task-panel-heading" id="task-panel-title" title={task.title}>{task.title}</h2>
        <span className={`task-panel-status task-state ${task.state}`}><TaskState state={task.state} />{labels[task.state]}</span>
        <button ref={closeButton} className="icon-button" aria-label="关闭子任务详情" onClick={onClose}><X size={20} /></button>
      </header>
      <div className="task-panel-body" ref={body} key={`${task.project_id}:${task.task_id}`} onScroll={(event) => {
        const scroll = event.currentTarget;
        following.current = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 60;
        if ((completedView.current && scroll.scrollTop === 0) || (!completedView.current && following.current)) setUnread(null);
      }}><AgentTaskDetail projectId={task.project_id} taskId={task.task_id} versions={versions} onActivity={onActivity} /></div>
      {unread && <button className="task-new-activity" onClick={() => {
        if (body.current) body.current.scrollTop = unread === "result" ? 0 : body.current.scrollHeight;
        following.current = true; setUnread(null);
      }}>{unread === "result" ? <><ArrowUp size={14} />查看结果</> : <><ArrowDown size={14} />新动态</>}</button>}
    </section>
  );
}

export function AgentTaskDetail({ projectId, taskId, versions = [], onActivity }: { projectId: string; taskId: string; versions?: AssetVersion[]; onActivity?: () => void }) {
  const { task, error, detail, refresh, timeline } = useAgentTask(projectId, taskId);
  const completed = task?.state === "succeeded";
  const hasTask = Boolean(task);
  useEffect(() => { if (hasTask) onActivity?.(); }, [timeline.runs, task?.output, completed, hasTask, onActivity]);
  return (
    <div className="task-detail" aria-label="子智能体详情">
      {error && <div role="alert" className="error"><p>{error}</p><button onClick={refresh}>重新读取</button></div>}
      {task && <>
        <AgentTimeline timeline={timeline} projectId={projectId} versions={versions} outcome={task.state} outcomeRunId={task.run_id} resultFirst={completed} finalMessages={task.output?.trim() ? [{key: task.task_id, text: task.output}] : []} />
        {task.reason && task.state !== "succeeded" && <p className="status-note activity-error">{reasons[task.reason] ?? task.reason}</p>}
        {task.instructions.trim() && <details className="task-instructions"><summary>任务说明</summary><div className="task-instruction-bubble"><MessageContent text={task.instructions} /></div></details>}
        {!!detail?.messages?.length && <details className="task-input-history"><summary>补充记录</summary>{detail.messages.map((message) => <div key={message.command_id}><MessageContent text={message.text} /><small>{({accepted: "已接收", delivered: "已送达", consumed: "已被模型读取", rejected: "未接收"} as Record<string, string>)[message.state] ?? message.state}</small></div>)}</details>}
      </>}
    </div>
  );
}
