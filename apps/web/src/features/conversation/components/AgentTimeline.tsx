import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CaretDown, CircleNotch, WarningCircle, Wrench, Stack, TreeStructure, XCircle } from "@phosphor-icons/react";
import type { TimelineItem, TimelineMessage, TimelineRun } from "../../../shared/stream/timeline";
import type { AgentTask, AssetVersion, Snapshot } from "../../../shared/api/types";
import { MessageContent } from "../../../shared/ui/MessageContent";
import { contentUrl } from "../../assets/api";
import { versionLabel } from "../../assets/model/image-presentation";
import { coordinationStatus, presentActivity, type ActivityAction } from "../model/activity-presentation";
import { latestRunEvent } from "../model/execution-status";

type Timeline = {
  runs: TimelineRun[]; loading: boolean; hasMore: boolean; error: string;
  loadMore: () => void; retry: () => void;
};
function durationLabel(milliseconds: number) {
  if (milliseconds < 1000) return `${Math.round(milliseconds)} 毫秒`;
  const seconds = milliseconds / 1000;
  return seconds < 60 ? `${Number(seconds.toFixed(1))} 秒` : `${Math.floor(seconds / 60)} 分 ${Math.floor(seconds % 60)} 秒`;
}
function elapsedBetween(startedAt?: string | null, finishedAt?: string | null) {
  if (!startedAt || !finishedAt) return null;
  const duration = Date.parse(finishedAt) - Date.parse(startedAt);
  return Number.isFinite(duration) && duration >= 0 ? durationLabel(duration) : null;
}
function MessageBody({ item, interrupted = false }: { item: TimelineMessage; interrupted?: boolean }) {
  return <div className="timeline-message-content">
    {item.text && <MessageContent text={item.text} />}
    {item.refusal && <div className="activity-refusal"><WarningCircle size={16} /><MessageContent text={item.refusal} /></div>}
    {(item.state === "aborted" || interrupted) && <p className="activity-error"><XCircle size={15} />输出已中断{item.abortReason ? ` · ${item.abortReason}` : ""}</p>}
  </div>;
}
function ActionIcon({ action }: { action: ActivityAction }) {
  if (action.state === "active") return <CircleNotch size={17} className="spinning" />;
  if (["error", "waiting", "interrupted"].includes(action.state)) return <WarningCircle size={17} />;
  return action.kind === "compaction" ? <Stack size={17} /> : <Wrench size={17} />;
}
function ActionRow({ action, projectId, versions, compact = false, terminalFailure = false }: { action: ActivityAction; projectId?: string; versions: AssetVersion[]; compact?: boolean; terminalFailure?: boolean }) {
  const assets = versions.filter((version) => action.assetVersionIds.includes(version.asset_version_id));
  const heading = <><ActionIcon action={action} /><span>{action.title}</span></>;
  const detail = <>
    {action.details.map((detail, index) => <p className="activity-action-detail" key={index}>{detail}</p>)}
    {projectId && !!assets.length && <div className="activity-images">{assets.map((version) => <a key={version.asset_version_id} href={contentUrl(projectId, version.asset_version_id)} target="_blank" rel="noreferrer"><img src={contentUrl(projectId, version.asset_version_id)} alt={version.role === "generated" ? "工具生成的图片" : "工具引用的图片"} loading="lazy" /><span>查看图片 · {versionLabel(version, versions)}</span></a>)}</div>}
  </>;
  return <li className={`activity-action ${action.state}`} data-terminal-failure={terminalFailure || undefined}>
    {compact && (action.details.length > 0 || (projectId && assets.length > 0))
      ? <details open={terminalFailure}><summary className="activity-action-title">{heading}<CaretDown size={13} /></summary>{detail}</details>
      : <><div className="activity-action-title">{heading}</div>{detail}</>}
  </li>;
}
function latestAction(actions: ActivityAction[]) {
  return actions.reduce((last, action) => action.item.lastSequence >= last.item.lastSequence ? action : last);
}
function ActivityGroup({ actions, projectId, versions, expanded, onToggle }: { actions: ActivityAction[]; projectId?: string; versions: AssetVersion[]; expanded: boolean; onToggle: () => void }) {
  const detailsId = useId();
  const latest = latestAction(actions);
  return <section className="activity-group" data-state={latest.state} aria-label="执行过程">
    <button className="activity-summary" aria-label={`执行过程：${latest.title}`} aria-expanded={expanded} aria-controls={expanded ? detailsId : undefined} onClick={onToggle}>
      <ActionIcon action={latest} /><span>{latest.title}</span><CaretDown size={14} className={expanded ? "expanded" : ""} />
    </button>
    {expanded && <ol id={detailsId} className="activity-actions" tabIndex={0} aria-label="工具调用明细">
      {actions.map((action) => <ActionRow key={action.key} action={action} projectId={projectId} versions={versions} />)}
    </ol>}
  </section>;
}
type TaskEntry = { id: string; content: ReactNode };
type ProcessBlock = { kind: "tasks"; key: string; entries: TaskEntry[] } | { kind: "message"; key: string; item: TimelineMessage } | { kind: "actions"; key: string; actions: ActivityAction[] };
function delegatedBy(item: TimelineItem) {
  if (item.kind !== "tool") return null;
  const name = item.name ?? item.toolCode;
  return name === "spawn_agent" || name === "followup_task" ? name : null;
}
function processPosition(item: TimelineItem) {
  if (item.kind === "tool" && item.resultText && delegatedBy(item)) return item.lastSequence;
  if (item.kind === "lifecycle" && item.phase !== "compaction" && item.state === "failed") return item.lastSequence;
  return item.sequence;
}
function processBlocks(runs: TimelineRun[], compact: Map<string, "current" | "final">, taskEntries: TaskEntry[]) {
  const placedTasks = new Set<string>();
  const blocks: ProcessBlock[] = [];
  function appendTask(task: TaskEntry) {
    const previous = blocks.at(-1);
    if (previous?.kind === "tasks") previous.entries.push(task);
    else blocks.push({kind: "tasks", key: `tasks:${task.id}`, entries: [task]});
    placedTasks.add(task.id);
  }
  for (const run of runs) {
    let group: Extract<ProcessBlock, {kind: "actions"}> | undefined;
    let boundary = run.key;
    let previousAction: ActivityAction | undefined;
    const items = [...run.items].sort((left, right) => processPosition(left) - processPosition(right));
    for (const item of items) {
      const toolName = delegatedBy(item);
      if (item.kind === "tool" && toolName && item.resultText) {
        try {
          const result = JSON.parse(item.resultText);
          const receipt = result.output ?? result;
          // Only a new Work belongs here. An active follow-up references its existing row.
          const created = receipt.route === "new_work" || (toolName === "spawn_agent" && receipt.route == null);
          const task = created && result.ok !== false && receipt.accepted !== false
            ? taskEntries.find((entry) => entry.id === receipt.work_id) : undefined;
          if (task && !placedTasks.has(task.id)) {
            appendTask(task);
            group = undefined;
            boundary = item.key;
          }
        } catch { /* A partial result can be linked when its complete receipt arrives. */ }
      }
      if (item.kind === "message" && item.role === "assistant" && (item.text || item.refusal) && compact.get(item.key) !== "final") {
        blocks.push({kind: "message", key: item.key, item});
        group = undefined;
        boundary = item.key;
        continue;
      }
      const action = presentActivity(item);
      if (!action) continue;
      if (item.kind === "lifecycle" && item.phase === "run" && item.state === "failed" && previousAction?.state === "error") {
        const recovered = run.events.some((entry) => entry.sequence > previousAction!.item.lastSequence && entry.sequence < item.lastSequence && (
          entry.event.kind === "run.resumed" || entry.event.kind === "tool.started" || entry.event.kind === "model.started" ||
          entry.event.kind === "context.compaction.started" || entry.event.kind === "context.compaction.completed" ||
          entry.event.kind === "tool.completed" && entry.event.ok ||
          entry.event.kind === "message.completed" && entry.event.message.role === "assistant"
        ));
        if (!recovered) {
          previousAction.details = [...new Set([...previousAction.details, ...action.details])];
          continue;
        }
      }
      previousAction = action;
      if (!group) {
        group = {kind: "actions", key: `${boundary}:actions`, actions: []};
        blocks.push(group);
      }
      group.actions.push(action);
    }
  }
  for (const task of taskEntries) if (!placedTasks.has(task.id)) appendTask(task);
  return blocks;
}
type ProductState = AgentTask["state"] | Snapshot["executions"][number]["state"];
/** A run owns its sequence. Tool completions can update an item created much earlier. */
function activityView(runs: TimelineRun[], outcome: ProductState | undefined, formal: {key: string; text: string}[], outcomeRunId?: string | null, historyIncomplete = false) {
  const run = runs.at(-1);
  const status = latestRunEvent(run)?.kind;
  const historyPending = Boolean(historyIncomplete && run && outcomeRunId === run.runId
    && (!status || status === "run.started")
    && outcome && ["succeeded", "partial", "failed", "cancelled"].includes(outcome));
  const matchingOutcome = !run || !outcomeRunId || run.runId === outcomeRunId ? outcome : undefined;
  const terminal: "completed" | "failed" | "cancelled" | "paused" | "unknown" | null = status === "run.completed" ? "completed" : status === "run.failed" ? "failed" : status === "run.cancelled" ? "cancelled" : status === "run.paused" ? (run?.runId === outcomeRunId && (outcome === "cancelled" || outcome === "failed") ? outcome : "paused") : status === "run.started" && !historyPending || status === "run.resumed" ? null :
    matchingOutcome === "succeeded" ? "completed" : matchingOutcome === "failed" ? "failed" : matchingOutcome === "cancelled" ? "cancelled" : matchingOutcome === "paused" || matchingOutcome === "blocked" ? "paused" : matchingOutcome === "partial" ? "unknown" : null;
  const messages = run?.items.filter((item): item is TimelineMessage => item.kind === "message" && item.role === "assistant" && Boolean(item.text || item.refusal)) ?? [];
  const lastAssistant = run?.events.filter(({event}) => event.kind === "message.completed" && event.message.role === "assistant").at(-1)?.event;
  const completedMessage = lastAssistant?.kind === "message.completed" && lastAssistant.message.role === "assistant" && !lastAssistant.message.tool_calls.length
    ? messages.find((message) => message.messageId === lastAssistant.message.message_id && message.state === "completed") : undefined;
  const candidate = (terminal !== "failed" && terminal !== "cancelled" ? messages.find((message) => message.duplicateFinal) : undefined) ?? (status === "run.completed" ? completedMessage : undefined);
  const matchesFormal = (message: TimelineMessage) => message.toolCallCount === 0 && formal.some((entry) => entry.text === (message.text || message.refusal));
  const final = candidate && !matchesFormal(candidate) ? candidate : undefined;
  const latestMessage = messages.reduce<TimelineMessage | undefined>((last, message) => !last || message.lastSequence > last.lastSequence ? message : last, undefined);
  const pending = !terminal ? latestMessage : terminal !== "completed" && latestMessage && ["streaming", "aborted"].includes(latestMessage.state) && !latestMessage.duplicateFinal ? latestMessage : undefined;
  const current = pending && !matchesFormal(pending) ? pending : undefined;
  const compact = new Map<string, "current" | "final">();
  if (current) compact.set(current.key, "current");
  if (pending && matchesFormal(pending)) compact.set(pending.key, "final");
  if (candidate) compact.set(candidate.key, "final");
  for (const entry of runs) for (const item of entry.items) if (item.kind === "message" && item.duplicateFinal && matchesFormal(item)) compact.set(item.key, "final");
  return {run, terminal, final, current, compact, historyPending, matchingOutcome};
}
function runDuration(run?: TimelineRun, startedAt?: string | null, finishedAt?: string | null) {
  const started = run?.events.find(({event}) => event.kind === "run.started");
  const ended = run?.events.filter(({event}) => ["run.completed", "run.failed", "run.cancelled"].includes(event.kind)).at(-1);
  return elapsedBetween(
    started?.event.timestamp ?? startedAt,
    ended?.event.timestamp ?? finishedAt,
  );
}
function liveStatus(run: TimelineRun | undefined, outcome: ProductState | undefined, current: TimelineMessage | undefined, blocks: ProcessBlock[], primary: boolean) {
  if (outcome === "cancelling" || outcome === "stopping") return "正在停止";
  if (outcome === "waiting_input") return "等待补充信息";
  if (outcome === "waiting_children") return "正在等待子任务结果";
  if (!run && (outcome === "accepted" || outcome === "queued")) return "等待执行";
  // A child can finish while the parent is still waiting or calling the model.
  // Only the parent's own open operations determine its current phase.
  let preparingCoordination: string | undefined;
  for (const item of run?.items ?? []) {
    if (item.kind !== "tool") continue;
    const status = coordinationStatus(item);
    if (status && item.state === "running") return status;
    if (status) preparingCoordination = status;
  }
  if (preparingCoordination) return preparingCoordination;
  const active = blocks.flatMap((block) => block.kind === "actions" ? block.actions : [])
    .filter((action) => action.item.runId === run?.runId && action.state === "active");
  if (active.length) return primary ? latestAction(active).title : null;
  if (current?.state === "streaming") return "正在输出";
  if (run?.items.some((item) => item.kind === "lifecycle" && item.phase === "model" && item.state === "started")) return "正在等待模型响应";
  return "正在处理…";
}
function HistoryControls({ timeline }: { timeline: Timeline }) {
  return <div className="activity-history" aria-label="活动历史">
    {timeline.error && <div className="error" role="alert"><p>{timeline.error}</p><button onClick={timeline.retry}>重新读取工作记录</button></div>}
    {timeline.loading && <p className="activity-loading"><CircleNotch size={15} className="spinning" />正在读取工作记录…</p>}
    {timeline.hasMore && <button className="activity-load-more" disabled={timeline.loading} onClick={timeline.loadMore}>加载更多工作记录</button>}
  </div>;
}
function WorkRecord({ blocks, projectId, versions, duration, failedRun, timeline }: {
  blocks: ProcessBlock[]; projectId?: string; versions: AssetVersion[]; duration: string | null;
  failedRun?: string; timeline: Timeline;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const panel = useRef<HTMLDivElement>(null);
  const revealFailure = useRef(false);
  // The user opening a failed run should immediately see its last failure inside the panel.
  const errors = failedRun ? blocks.flatMap((block) => block.kind === "actions" ? block.actions : [])
    .filter((action) => action.item.runId === failedRun && action.state === "error") : [];
  const lastFailure = errors.length ? latestAction(errors).key : null;
  useLayoutEffect(() => {
    if (!open || !revealFailure.current || timeline.loading || timeline.hasMore) return;
    const container = panel.current;
    const target = container?.querySelector('[data-terminal-failure]');
    if (target && container) {
      container.scrollTop += target.getBoundingClientRect().top - container.getBoundingClientRect().top - 8;
      revealFailure.current = false;
    }
  }, [open, lastFailure, timeline.loading, timeline.hasMore]);
  const hasControls = Boolean(timeline.loading || timeline.error || timeline.hasMore);
  if (!blocks.length && !hasControls) return duration ? <small className="run-duration">用时 {duration}</small> : null;
  return <section className="work-record" aria-label="工作记录">
    <button type="button" className="work-record-trigger" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => {
      revealFailure.current = !open && Boolean(failedRun);
      setOpen(!open);
    }}>
      <CaretDown size={14} aria-hidden="true" /><span>查看工作记录</span>{duration && <small>用时 {duration}</small>}
      {timeline.error && <WarningCircle size={15} aria-label="部分记录未读取" />}
    </button>
    {open && <div className="activity-actions work-record-panel" ref={panel} id={panelId} role="region" aria-label="工作记录明细"
      tabIndex={0} onScroll={() => { revealFailure.current = false; }}>
      <ol>{blocks.flatMap<ReactNode>((block) => {
        if (block.kind === "actions") return block.actions.map((action) => <ActionRow key={action.key} compact terminalFailure={action.key === lastFailure} action={action} projectId={projectId} versions={versions} />);
        if (block.kind === "tasks") return block.entries.map((entry) => <li key={entry.id} className="work-record-task"><TreeStructure size={16} aria-hidden="true" />{entry.content}</li>);
        return <li className="work-record-message" key={block.key}><MessageBody item={block.item} /></li>;
      })}</ol>
      {hasControls && <HistoryControls timeline={timeline} />}
    </div>}
  </section>;
}
export function AgentTimeline({ timeline, projectId, versions = [], outcome, outcomeRunId, startedAt, finishedAt, finalMessages = [], children, taskEntries = [], primary = false, progressNote, resultFirst = false, clarification = false }: {
  timeline: Timeline; projectId?: string; versions?: AssetVersion[]; outcome?: ProductState; outcomeRunId?: string | null;
  startedAt?: string | null; finishedAt?: string | null;
  finalMessages?: { key: string; text: string }[]; children?: ReactNode; taskEntries?: TaskEntry[]; primary?: boolean; progressNote?: string; resultFirst?: boolean; clarification?: boolean;
}) {
  const [receiptOpen, setReceiptOpen] = useState<boolean | null>(null);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const {run, terminal, final, current, compact, historyPending, matchingOutcome} = activityView(timeline.runs, outcome, finalMessages, outcomeRunId, Boolean(timeline.loading || timeline.hasMore || timeline.error));
  const expanded = receiptOpen ?? Boolean(terminal && Object.values(openGroups).some(Boolean));
  const started = run?.events.find(({event}) => event.kind === "run.started")?.event.timestamp ?? startedAt;
  const activeStart = !terminal && started ? Date.parse(started) : null;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (activeStart === null || !Number.isFinite(activeStart)) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeStart]);
  const duration = terminal ? runDuration(run, startedAt, finishedAt) : activeStart !== null && Number.isFinite(activeStart) && now >= activeStart ? durationLabel(now - activeStart) : null;
  const blocks = processBlocks(timeline.runs, compact, taskEntries);
  const initial = blocks[0]?.kind === "message" ? blocks[0] : undefined;
  const history = initial ? blocks.slice(1) : blocks;
  const hasHistoryControls = Boolean(timeline.error || timeline.loading || timeline.hasMore);
  const hasFoldableHistory = hasHistoryControls || history.some((block) => block.kind !== "tasks");
  let statusLabel: string | null = null;
  if (!terminal) {
    if (!hasHistoryControls) statusLabel = liveStatus(run, matchingOutcome, current, blocks, primary);
    else if (primary) statusLabel = timeline.error ? "工作记录暂未同步" : "正在同步工作记录…";
  }
  const summary = historyPending ? "正在读取历史…" : terminal ? ({completed: duration ? `用时 ${duration}` : "已完成", failed: "执行失败", cancelled: "已停止", paused: "等待处理", unknown: "部分完成"})[terminal] : duration ? `用时 ${duration}` : timeline.loading ? "正在读取工作记录…" : outcome === "accepted" || outcome === "queued" ? "等待执行" : "工作记录";
  function blockContent(block: ProcessBlock) {
    if (block.kind === "tasks") return <section className="agent-tasks" aria-label="子智能体任务" key={block.key}>
      <div className="task-group-heading"><TreeStructure size={16} aria-hidden="true" /><span>{block.entries.length} 项任务</span></div>
      <ul className="task-trace">{block.entries.map((entry) => <li key={entry.id}>{entry.content}</li>)}</ul>
    </section>;
    return block.kind === "actions" ? <ActivityGroup key={block.key} actions={block.actions} projectId={projectId} versions={versions} expanded={Boolean(openGroups[block.key])} onToggle={() => setOpenGroups((groups) => ({...groups, [block.key]: !groups[block.key]}))} /> : <article key={block.key} className={`timeline-message ${current?.key === block.key ? "current-response" : "process-response"}`} data-message-id={block.item.messageId}><MessageBody item={block.item} interrupted={Boolean(terminal && current?.key === block.key)} /></article>;
  }
  const finalReplies = <>
    {finalMessages.map((message) => <article className="timeline-message final-response" aria-label="最终回复" key={message.key}><MessageContent text={message.text} /></article>)}
    {final && !clarification && <article className="timeline-message final-response" aria-label="最终回复" data-message-id={final.messageId}><MessageBody item={final} /></article>}
  </>;
  if (resultFirst && (final || finalMessages.length > 0)) {
    return <div className="agent-timeline settled task-result-first">
      {finalReplies}
      <WorkRecord blocks={blocks} projectId={projectId} versions={versions} timeline={timeline} duration={duration} />
    </div>;
  }
  if (primary) {
    const firstMessage = blocks.find((block) => block.kind === "message");
    const isVisibleMessage = (block: ProcessBlock) => !clarification && block.kind === "message" && (!terminal || block === firstMessage || block.key === current?.key);
    return <div className={`agent-timeline primary-timeline${terminal ? " settled" : ""}`}>
      {children}
      {blocks.filter(isVisibleMessage).map(blockContent)}
      {finalReplies}
      {statusLabel && <div className="run-progress">
        <p role="status"><CircleNotch size={18} className="spinning" aria-hidden="true" />{statusLabel}</p>
        {progressNote && <p className="run-progress-note">{progressNote}</p>}
      </div>}
      <WorkRecord blocks={blocks.filter((block) => !isVisibleMessage(block))} projectId={projectId}
        versions={versions} timeline={timeline} duration={duration} failedRun={terminal === "failed" ? run?.runId : undefined} />
    </div>;
  }
  return <div className={`agent-timeline${terminal ? " settled" : ""}`}>
    {initial && blockContent(initial)}
    <div className="activity-process">{history.map((block) => <div key={block.key} hidden={Boolean(terminal && !expanded && block.kind !== "tasks")}>{blockContent(block)}</div>)}</div>
    {children}
    <section className={`activity-log ${terminal ?? "active"}`} aria-label="工作记录" hidden={Boolean(!terminal && !statusLabel && !hasHistoryControls)}>
      {!terminal && !hasHistoryControls ? <p className="activity-loading"><span role="status">{statusLabel}</span>{duration && <small>用时 {duration}</small>}</p> : <>
      {hasFoldableHistory ? <button className="activity-summary activity-duration" aria-label={`工作记录：${summary}`} aria-expanded={expanded} onClick={() => setReceiptOpen(!expanded)}>
        <span>{summary}</span>{duration && terminal && terminal !== "completed" && <small>用时 {duration}</small>}{timeline.error && <WarningCircle size={16} aria-label="部分记录未读取" />}<CaretDown size={14} className={expanded ? "expanded" : ""} />
      </button> : <p className="activity-summary activity-duration"><span>{summary}</span>{duration && terminal && terminal !== "completed" && <small>用时 {duration}</small>}</p>}
      {expanded && hasHistoryControls && <HistoryControls timeline={timeline} />}
      </>}
    </section>
    {finalReplies}
  </div>;
}
