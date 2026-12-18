import type { RunEvent } from "@/lib/stream/contracts";

type ItemBase = {
  key: string;
  runId: string;
  sessionId: string;
  stepId: string | null;
  sequence: number;
  lastSequence: number;
  events: RunEvent[];
};
export type TimelineMessage = ItemBase & {
  kind: "message";
  messageId: string;
  role: "system" | "user" | "assistant" | "tool";
  text: string;
  refusal: string;
  state: "streaming" | "completed" | "aborted";
  abortReason: string | null;
  duplicateFinal: boolean;
  toolCallCount: number;
  toolCallId: string | null;
};
export type TimelineTool = ItemBase & {
  kind: "tool";
  assistantMessageId: string;
  callId: string | null;
  name: string | null;
  toolCode: string | null;
  argumentsText: string;
  resultMessageId: string | null;
  resultText: string | null;
  state: "pending" | "running" | "succeeded" | "failed" | "interrupted" | "unknown";
};
export type TimelineLifecycle = ItemBase & {
  kind: "lifecycle";
  phase: "run" | "step" | "model" | "handoff" | "compaction";
  state: "started" | "completed" | "failed" | "cancelled" | "paused" | "resumed" | "unknown";
  startEvent: RunEvent | null;
  endEvent: RunEvent | null;
  interruptedBy: RunEvent | null;
};
export type TimelineItem = TimelineMessage | TimelineTool | TimelineLifecycle;
export type TimelineRun = { key: string; sessionId: string; runId: string; items: TimelineItem[]; events: RunEvent[]; terminal: boolean };
export type ActivityTarget = { kind: "execution" | "task"; id: string };
export type FinalOutput = { text: string; runId?: string | null };

export function runKey(envelope: RunEvent): string { return `${envelope.session_id}:${envelope.event.run_id}`; }
export function eventKey(envelope: RunEvent): string { return `${runKey(envelope)}:${envelope.event.event_id ?? envelope.sequence}`; }

function base(envelope: RunEvent, key: string): ItemBase {
  return { key, sessionId: envelope.session_id, runId: envelope.event.run_id,
    stepId: "step_id" in envelope.event ? envelope.event.step_id : null,
    sequence: envelope.sequence, lastSequence: envelope.sequence, events: [envelope] };
}
function include(item: ItemBase, envelope: RunEvent) {
  if (item.events.at(-1) !== envelope) item.events.push(envelope);
  item.lastSequence = Math.max(item.lastSequence, envelope.sequence);
}
function resultState(text: string): "succeeded" | "failed" | "unknown" | null {
  try {
    const value: unknown = JSON.parse(text);
    if (!value || typeof value !== "object") return null;
    const result = value as Record<string, unknown>;
    const output = result.output && typeof result.output === "object" ? result.output as Record<string, unknown> : result;
    if (output.status === "unknown" || output.status === "download_pending" || output.state === "unknown" || result.error_code === "operation_unknown") return "unknown";
    if (output.status === "failed") return "failed";
    return result.ok === true ? "succeeded" : result.ok === false ? "failed" : null;
  } catch { return null; }
}

/** Project one run in its own durable sequence; no sequence comparison crosses runs. */
export function projectRun(envelopes: RunEvent[]): TimelineRun {
  const events = [...envelopes].sort((a, b) => a.sequence - b.sequence);
  const first = events[0];
  const messages = new Map<string, TimelineMessage>();
  const tools = new Map<string, TimelineTool>();
  const calls = new Map<string, TimelineTool>();
  const lifecycles: TimelineLifecycle[] = [];
  const open = new Map<string, TimelineLifecycle>();
  function message(envelope: RunEvent, messageId: string): TimelineMessage {
    let item = messages.get(messageId);
    if (!item) {
      item = { ...base(envelope, `${runKey(envelope)}:message:${messageId}`), kind: "message", messageId,
        role: "assistant", text: "", refusal: "", state: "streaming", abortReason: null, duplicateFinal: false, toolCallCount: 0, toolCallId: null };
      messages.set(messageId, item);
    } else include(item, envelope);
    return item;
  }
  function tool(envelope: RunEvent, assistantMessageId: string, index?: number, callId?: string | null): TimelineTool {
    const slot = `${assistantMessageId}:${index ?? callId}`;
    let item = (callId ? calls.get(`${assistantMessageId}:${callId}`) : undefined) ?? tools.get(slot);
    if (!item) {
      item = { ...base(envelope, `${runKey(envelope)}:tool:${slot}`), kind: "tool", assistantMessageId,
        callId: callId ?? null, name: null, toolCode: null, argumentsText: "", resultMessageId: null, resultText: null, state: "pending" };
      tools.set(slot, item);
    } else include(item, envelope);
    if (callId) { item.callId = callId; calls.set(`${assistantMessageId}:${callId}`, item); }
    return item;
  }
  for (const envelope of events) {
    const event = envelope.event;
    switch (event.kind) {
      case "message.started": message(envelope, event.message_id).role = event.role; break;
      case "message.text.delta": message(envelope, event.message_id).text += event.delta; break;
      case "message.refusal.delta": message(envelope, event.message_id).refusal += event.delta; break;
      case "message.aborted": {
        const item = message(envelope, event.message_id); item.state = "aborted"; item.abortReason = event.reason; break;
      }
      case "message.tool_call.delta": {
        const item = tool(envelope, event.message_id, event.index, event.id);
        if (event.name) item.name = event.name;
        item.argumentsText += event.arguments_delta ?? ""; break;
      }
      case "message.completed": {
        const completed = event.message;
        const messageId = completed.message_id;
        if (!messageId) break;
        const item = message(envelope, messageId);
        item.role = completed.role; item.state = "completed"; item.abortReason = null;
        item.text = typeof completed.content === "string" ? completed.content : Array.isArray(completed.content)
          ? completed.content.flatMap((block) => block.type === "text" ? [block.text] : []).join("\n") : "";
        if (completed.role === "tool") item.toolCallId = completed.tool_call_id;
        if (completed.role === "assistant") {
          item.refusal = completed.refusal ?? "";
          item.toolCallCount = completed.tool_calls?.length ?? 0;
          completed.tool_calls?.forEach((call, index) => {
            const declaration = tool(envelope, messageId, index, call.id);
            declaration.name = call.name; declaration.argumentsText = call.arguments;
          });
        }
        break;
      }
      case "tool.started": case "tool.completed": case "tool.interrupted": {
        const item = tool(envelope, event.assistant_message_id, undefined, event.call_id);
        item.toolCode = event.tool_code;
        if (event.kind === "tool.started") item.state = "running";
        else if (event.kind === "tool.interrupted") item.state = "interrupted";
        else { item.resultMessageId = event.result_message_id; item.state = event.ok ? "succeeded" : "failed"; }
        break;
      }
      default: {
        const parts = event.kind.split(".");
        const phase = (parts[0] === "context" ? "compaction" : parts[0]) as TimelineLifecycle["phase"];
        const state = parts.at(-1) as TimelineLifecycle["state"];
        const identity = "compaction_id" in event ? event.compaction_id
          : "call_id" in event ? event.call_id
            : "step_id" in event ? event.step_id : "run";
        const key = `${phase}:${identity}`;
        let item = open.get(key);
        if (!item || state === "started" || state === "resumed") {
          if (item && item.phase !== "run") item.state = "unknown";
          item = { ...base(envelope, `${runKey(envelope)}:${key}:${envelope.sequence}`), kind: "lifecycle", phase, state,
            startEvent: state === "started" || state === "resumed" ? envelope : null,
            endEvent: state === "started" || state === "resumed" ? null : envelope, interruptedBy: null };
          lifecycles.push(item);
        } else { include(item, envelope); item.state = state; item.endEvent = envelope; item.interruptedBy = null; }
        if (state === "started" || state === "resumed") open.set(key, item); else open.delete(key);
        if (phase === "run") {
          for (const [pendingKey, pending] of open) {
            if (pending.phase === "run") continue;
            if (state === "resumed" && pending.state === "paused") {
              pending.state = "started"; pending.interruptedBy = null;
            } else if (state === "cancelled" || state === "failed" || state === "paused" || state === "completed") {
              pending.state = state === "cancelled" ? "cancelled" : state === "paused" ? "paused" : "unknown";
              pending.interruptedBy = envelope;
              if (state !== "paused") open.delete(pendingKey);
            }
          }
        }
      }
    }
  }
  const attachedResults = new Set<string>();
  const uniqueTools = [...new Set(tools.values())];
  const terminal = events.some(({event}) => ["run.completed", "run.failed", "run.cancelled"].includes(event.kind));
  for (const item of uniqueTools) {
    let result = item.resultMessageId ? messages.get(item.resultMessageId) : undefined;
    if (!item.resultMessageId && item.callId && uniqueTools.filter((tool) => tool.callId === item.callId && tool.stepId === item.stepId).length === 1) {
      const candidates = [...messages.values()].filter((message) => message.role === "tool" && message.toolCallId === item.callId && message.stepId === item.stepId);
      if (candidates.length === 1) { result = candidates[0]; item.resultMessageId = result.messageId; }
    }
    if (result?.role === "tool") {
      item.resultText = result.text;
      result.events.forEach((event) => include(item, event));
      attachedResults.add(result.messageId);
      const state = resultState(result.text);
      if ((state !== null && state !== "succeeded") || !item.events.some(({event}) => event.kind === "tool.completed")) item.state = state ?? "unknown";
    }
    item.events.sort((a, b) => a.sequence - b.sequence);
    if (terminal && ["running", "pending", "interrupted"].includes(item.state)) item.state = "unknown";
  }
  const items: TimelineItem[] = [
    ...messages.values(), ...uniqueTools, ...lifecycles,
  ].filter((item) => item.kind !== "message" || (!attachedResults.has(item.messageId) && (item.text || item.refusal || item.role !== "assistant" || item.state === "streaming")));
  items.sort((a, b) => a.sequence - b.sequence || a.key.localeCompare(b.key));
  return { key: runKey(first), sessionId: first.session_id, runId: first.event.run_id, items, events, terminal };
}

/** Only the last exact final assistant message is a duplicate of the formal reply. */
export function markFinalOutput(runs: TimelineRun[], final: FinalOutput | undefined): TimelineRun[] {
  if (!final) return runs;
  let match: TimelineMessage | undefined;
  if (final) for (const run of runs) {
    if (final.runId && run.runId !== final.runId) continue;
    if (!run.terminal) continue;
    for (const item of run.items) if (item.kind === "message" && item.role === "assistant" && item.state === "completed" && item.toolCallCount === 0) match = item;
  }
  if (!match || match.text !== final?.text) match = undefined;
  return runs.map((run) => {
    let changed = false;
    const items = run.items.map((item) => {
      if (item.kind !== "message" || item.duplicateFinal === (item === match)) return item;
      changed = true; return { ...item, duplicateFinal: item === match };
    });
    return changed ? { ...run, items } : run;
  });
}

/** Token fragments update a single projected item; older history uses projectRun. */
export function appendRunEvent(run: TimelineRun, envelope: RunEvent): TimelineRun {
  const event = envelope.event;
  if (event.kind === "message.text.delta" || event.kind === "message.refusal.delta") {
    const key = `${run.key}:message:${event.message_id}`;
    const previous = run.items.find((item): item is TimelineMessage => item.kind === "message" && item.key === key);
    const item: TimelineMessage = previous ? { ...previous, events: [...previous.events, envelope], lastSequence: envelope.sequence } : {
      ...base(envelope, key), kind: "message", messageId: event.message_id, role: "assistant", text: "", refusal: "",
      state: "streaming", abortReason: null, duplicateFinal: false, toolCallCount: 0, toolCallId: null,
    };
    if (item.state === "streaming") {
      if (event.kind === "message.text.delta") item.text += event.delta;
      else item.refusal += event.delta;
    }
    return { ...run, events: [...run.events, envelope], items: previous ? run.items.map((entry) => entry === previous ? item : entry) : [...run.items, item] };
  }
  if (event.kind === "message.tool_call.delta") {
    const key = `${run.key}:tool:${event.message_id}:${event.index}`;
    const previous = run.items.find((item): item is TimelineTool => item.kind === "tool" && (item.key === key || Boolean(event.id && item.callId === event.id && item.assistantMessageId === event.message_id)));
    const item: TimelineTool = previous ? { ...previous, events: [...previous.events, envelope], lastSequence: envelope.sequence } : {
      ...base(envelope, key), kind: "tool", assistantMessageId: event.message_id, callId: null, name: null, toolCode: null,
      argumentsText: "", resultMessageId: null, resultText: null, state: "pending",
    };
    if (event.id) item.callId = event.id;
    if (event.name) item.name = event.name;
    item.argumentsText += event.arguments_delta ?? "";
    return { ...run, events: [...run.events, envelope], items: previous ? run.items.map((entry) => entry === previous ? item : entry) : [...run.items, item] };
  }
  return projectRun([...run.events, envelope]);
}
