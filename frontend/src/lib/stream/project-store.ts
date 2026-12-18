import type { AgentTask, Snapshot, TaskDetail } from "@/lib/api/types";
import type { ProjectEvent, RunEvent } from "@/lib/stream/contracts";
import { appendRunEvent, eventKey, markFinalOutput, projectRun, runKey, type ActivityTarget, type FinalOutput, type TimelineRun } from "@/lib/stream/timeline";

export type ActivitySnapshot = { runs: TimelineRun[]; detail: TaskDetail | null };
const emptyActivity: ActivitySnapshot = { runs: [], detail: null };
type StoredActivity = {
  events: Map<string, Map<string, RunEvent>>;
  projections: Map<string, TimelineRun>;
  runOrder: string[];
  historyRunOrder: string[];
  final?: FinalOutput;
  snapshot: ActivitySnapshot;
};
const terminal = new Set(["succeeded", "failed", "cancelled"]);
export function targetKey(target: ActivityTarget) { return `${target.kind}:${target.id}`; }

export function createProjectStore(projectId: string) {
  const activities = new Map<string, StoredActivity>();
  const listeners = new Set<() => void>();
  const recoveryListeners = new Set<() => void>();
  const targetListeners = new Map<string, Set<() => void>>();
  let mainRevision = 0;
  function ensure(target: ActivityTarget): StoredActivity {
    const key = targetKey(target);
    let activity = activities.get(key);
    if (!activity) {
      activity = { events: new Map(), projections: new Map(), runOrder: [], historyRunOrder: [], snapshot: emptyActivity };
      activities.set(key, activity);
    }
    return activity;
  }
  function notify(target: ActivityTarget) {
    if (target.kind === "execution") mainRevision++;
    targetListeners.get(targetKey(target))?.forEach((listener) => listener());
    listeners.forEach((listener) => listener());
  }
  function rebuild(target: ActivityTarget) {
    const activity = ensure(target);
    const order = [...activity.historyRunOrder, ...activity.runOrder.filter((key) => !activity.historyRunOrder.includes(key))];
    const runs = markFinalOutput(order.flatMap((key) => {
      const run = activity.projections.get(key); return run ? [run] : [];
    }), activity.final);
    for (const run of runs) activity.projections.set(run.key, run);
    activity.snapshot = { ...activity.snapshot, runs };
    notify(target);
  }
  function acceptFinal(target: ActivityTarget, final: FinalOutput) {
    const activity = ensure(target);
    if (activity.final?.text === final.text && activity.final?.runId === final.runId) return;
    activity.final = final;
    if (activity.events.size) rebuild(target);
  }
  function acceptTask(task: AgentTask) {
    if (task.project_id !== projectId) return;
    if (terminal.has(task.state) && task.output != null) acceptFinal({ kind: "task", id: task.task_id }, { text: task.output, runId: task.run_id });
  }
  function reconcile(snapshot: Snapshot) {
    if (snapshot.project.project_id !== projectId) return;
    for (const message of snapshot.messages) if (message.role === "assistant") acceptFinal({ kind: "execution", id: message.execution_id }, { text: message.text });
    for (const task of snapshot.agent_tasks ?? []) acceptTask(task);
    recoveryListeners.forEach((listener) => listener());
  }
  function ingest(target: ActivityTarget, events: RunEvent[], history: boolean) {
    const activity = ensure(target);
    let changed = false;
    const rebuildRuns = new Set<string>();
    for (const envelope of events) {
      if (envelope.project_id !== projectId || (target.kind === "task"
        ? envelope.task_id !== target.id
        : envelope.execution_id !== target.id || envelope.task_id !== null)) continue;
      const key = runKey(envelope);
      if (!activity.runOrder.includes(key)) activity.runOrder.push(key);
      if (history && !activity.historyRunOrder.includes(key)) { activity.historyRunOrder.push(key); changed = true; }
      const identity = eventKey(envelope);
      const records = activity.events.get(key) ?? new Map<string, RunEvent>();
      if (records.has(identity)) continue;
      records.set(identity, envelope); activity.events.set(key, records); changed = true;
      const previous = activity.projections.get(key);
      if (!history && previous && envelope.sequence > previous.events.at(-1)!.sequence && !rebuildRuns.has(key)) {
        activity.projections.set(key, appendRunEvent(previous, envelope));
      } else rebuildRuns.add(key);
    }
    for (const key of rebuildRuns) activity.projections.set(key, projectRun([...activity.events.get(key)!.values()]));
    if (changed) rebuild(target);
  }
  function dispatch(envelope: ProjectEvent) {
    if (envelope.project_id !== projectId) return;
    if (envelope.source === "product") {
      if (envelope.entity_kind === "message" && envelope.entity.role === "assistant") acceptFinal({ kind: "execution", id: envelope.entity.execution_id }, { text: envelope.entity.text });
      else if (envelope.entity_kind === "agent_task") acceptTask(envelope.entity);
      return;
    }
    if (envelope.source === "task") {
      if (envelope.detail.task.project_id !== projectId || envelope.detail.task.task_id !== envelope.task_id) return;
      const target: ActivityTarget = { kind: "task", id: envelope.task_id };
      const activity = ensure(target);
      if (activity.snapshot.detail && activity.snapshot.detail.task.revision > envelope.detail.task.revision) return;
      if (activity.snapshot.detail === envelope.detail) return;
      activity.snapshot = { ...activity.snapshot, detail: envelope.detail };
      acceptTask(envelope.detail.task);
      notify(target);
      return;
    }
    ingest(envelope.task_id === null ? { kind: "execution", id: envelope.execution_id } : { kind: "task", id: envelope.task_id }, [envelope], false);
  }
  function subscribeTarget(target: ActivityTarget, listener: () => void) {
    const key = targetKey(target); const set = targetListeners.get(key) ?? new Set();
    set.add(listener); targetListeners.set(key, set);
    return () => { set.delete(listener); if (!set.size) targetListeners.delete(key); };
  }
  const getActivity = (target: ActivityTarget) => activities.get(targetKey(target))?.snapshot ?? emptyActivity;
  return {
    projectId, dispatch, reconcile, acceptTask, subscribeTarget, getActivity,
    subscribeRecovery(listener: () => void) { recoveryListeners.add(listener); return () => { recoveryListeners.delete(listener); }; },
    ingestHistory: (target: ActivityTarget, events: RunEvent[]) => ingest(target, events, true),
    getMainRevision: () => mainRevision,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
export type ProjectStore = ReturnType<typeof createProjectStore>;
