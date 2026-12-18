import { parseProjectEvent, type RunEvent } from "@/lib/stream/contracts";
export function runEvent(sequence: number, event: Record<string, unknown>, taskId: string | null = null): RunEvent {
  const kind = String(event.kind);
  const agent = /^(message|model|step|context)\./.test(kind) || ["run.started", "run.resumed"].includes(kind);
  const step = /^(message|model|step|tool|context)\./.test(kind);
  return parseProjectEvent({
    source: "run", project_id: "project_a", execution_id: "execution_a", task_id: taskId, session_id: taskId ? `child_${taskId}` : "main_a", sequence,
    event: { schema_version: 1, event_id: `event_${taskId}_${sequence}`, timestamp: "2026-11-16T00:00:00Z", run_id: "run_a", ...(agent ? {agent_name: "assistant"} : {}), ...(step ? {step_id: "step_a"} : {}), ...event },
  }) as RunEvent;
}
