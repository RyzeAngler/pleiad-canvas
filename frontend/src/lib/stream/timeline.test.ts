import { expect, it } from "vitest";
import { createProjectStore } from "@/lib/stream/project-store";
import { projectRun } from "@/lib/stream/timeline";
import { runEvent } from "@/lib/stream/testing/events";

const compaction = {
  compaction_id: "compact_a", trigger_reasons: ["compact_at_reached"], compact_at: 900, available_tokens: 1000,
  before: {input_tokens: 950, estimated: true, image_tokens: null, unestimated_images: 1},
};
it.each(["completed", "failed", "cancelled"] as const)("preserves native compaction %s facts without inventing token results", (state) => {
  const terminal = state === "completed" ? {
    after: {input_tokens: 400, estimated: true, image_tokens: null, unestimated_images: 1},
    summary: null, retained_steps: [], omitted_steps: [], retained_context_blocks: [], removed_context_blocks: [], replaced_tool_result_ids: ["result"],
  } : state === "failed" ? {error_code: "context_budget", error_message: "summary failed"} : {};
  const started = runEvent(1, {...compaction, kind: "context.compaction.started"});
  const ended = runEvent(2, {...compaction, kind: `context.compaction.${state}`, duration_ms: 12.5,
    strategies_attempted: ["history_trim"], strategies_completed: [], ...terminal});
  const item = projectRun([ended, started]).items[0];
  expect(item).toMatchObject({kind: "lifecycle", phase: "compaction", state, sequence: 1, lastSequence: 2, stepId: "step_a"});
  if (item.kind !== "lifecycle") throw new Error("Missing compaction lifecycle");
  expect(item.startEvent).toBe(started);
  expect(item.endEvent).toBe(ended);
  expect(item.endEvent?.event).toMatchObject({duration_ms: 12.5, before: compaction.before});
  expect("after" in item.endEvent!.event).toBe(state === "completed");
  expect("percentage" in item).toBe(false);
});
it("keeps each model attempt and step/handoff/run lifecycle with original fields", () => {
  const run = projectRun([
    runEvent(1, {kind: "run.started"}),
    runEvent(2, {kind: "step.started"}),
    runEvent(3, {kind: "model.started", model: "first", provider: "provider", message_count: 2}),
    runEvent(4, {kind: "model.failed", model: "first", provider: "provider", error_code: "rate_limit"}),
    runEvent(5, {kind: "model.started", model: "second", provider: "provider", message_count: 2}),
    runEvent(6, {kind: "model.completed", model: "second", provider: "provider", finish_reason: "stop", input_tokens: null, output_tokens: 12}),
    runEvent(7, {kind: "step.completed"}),
    runEvent(8, {kind: "handoff.started", source_agent: "writer", target_agent: "reviewer", call_id: "handoff"}),
    runEvent(9, {kind: "handoff.completed", source_agent: "writer", target_agent: "reviewer", call_id: "handoff", transition_id: "transition"}),
    runEvent(10, {kind: "run.completed"}),
  ]);
  expect(run.items.map((item) => item.kind === "lifecycle" ? [item.phase, item.state] : item.kind)).toEqual([
    ["run", "completed"], ["step", "completed"], ["model", "failed"], ["model", "completed"], ["handoff", "completed"],
  ]);
  const completion = run.items[3];
  if (completion.kind !== "lifecycle") throw new Error("Missing model lifecycle");
  expect(completion.endEvent?.event).toMatchObject({input_tokens: null, output_tokens: 12});
});
it("updates a live fragment without replacing an unrelated 14000-event run or mutating prior snapshots", () => {
  const store = createProjectStore("project_a");
  const first = runEvent(1, {kind: "message.text.delta", run_id: "old", message_id: "old-message", delta: "字"});
  const history = Array.from({length: 14000}, (_, index) => ({...first, sequence: index + 1, event: {...first.event, event_id: `old_${index}`}}));
  store.ingestHistory({kind: "execution", id: "execution_a"}, history);
  const oldRun = store.getActivity({kind: "execution", id: "execution_a"}).runs[0];
  store.dispatch(runEvent(1, {kind: "message.text.delta", run_id: "live", message_id: "live-message", delta: "正"}));
  const before = store.getActivity({kind: "execution", id: "execution_a"});
  store.dispatch(runEvent(2, {kind: "message.text.delta", run_id: "live", message_id: "live-message", delta: "在"}));
  const after = store.getActivity({kind: "execution", id: "execution_a"});
  expect(after.runs[0]).toBe(oldRun);
  expect(before.runs.at(-1)?.items.find((item) => item.kind === "message")?.text).toBe("正");
  expect(after.runs.at(-1)?.items.find((item) => item.kind === "message")?.text).toBe("正在");
  expect(after.runs[0].events).toHaveLength(14000);
});

it.each([['cancelled', 'cancelled'], ['failed', 'unknown']] as const)("settles open phases when their run is %s without synthesizing phase terminal events", (state, projected) => {
  const stopped = runEvent(4, state === "failed" ? {kind: "run.failed", error_code: "provider", error_message: "provider failed"} : {kind: "run.cancelled"});
  const run = projectRun([
    runEvent(1, {kind: "run.started"}), runEvent(2, {kind: "step.started"}),
    runEvent(3, {kind: "model.started", model: "model", provider: "provider", message_count: 1}), stopped,
  ]);
  for (const item of run.items.slice(1)) {
    expect(item).toMatchObject({kind: "lifecycle", state: projected, endEvent: null, interruptedBy: stopped});
    expect(item.events).toHaveLength(1);
    expect(item.events[0].event.kind).toMatch(/\.started$/);
  }
});
it("preserves pause and resume boundaries while an unfinished step resumes and completes", () => {
  const store = createProjectStore("project_a");
  const target = {kind: "execution", id: "execution_a"} as const;
  store.ingestHistory(target, [
    runEvent(1, {kind: "run.started"}), runEvent(2, {kind: "step.started"}),
    runEvent(3, {kind: "run.paused", interruption_ids: ["approval"]}),
  ]);
  expect(store.getActivity(target).runs[0].items[1]).toMatchObject({phase: "step", state: "paused", endEvent: null});
  store.dispatch(runEvent(4, {kind: "run.resumed"}));
  expect(store.getActivity(target).runs[0].items[1]).toMatchObject({phase: "step", state: "started", interruptedBy: null});
  store.dispatch(runEvent(5, {kind: "step.completed"}));
  store.dispatch(runEvent(6, {kind: "run.completed"}));
  expect(store.getActivity(target).runs[0].items.map((item) => item.kind === "lifecycle" ? [item.phase, item.state] : item.kind)).toEqual([
    ["run", "paused"], ["step", "completed"], ["run", "completed"],
  ]);
});

it("keeps a reused tool call id in separate assistant messages and attaches each real result", () => {
  const run = projectRun([
    runEvent(1, {kind: "tool.completed", step_id: "step_1", assistant_message_id: "assistant_1", call_id: "call", tool_code: "lookup", result_message_id: "result_1", ok: true}),
    runEvent(2, {kind: "message.completed", step_id: "step_1", message: {message_id: "result_1", role: "tool", tool_call_id: "call", content: "first"}}),
    runEvent(3, {kind: "tool.completed", step_id: "step_2", assistant_message_id: "assistant_2", call_id: "call", tool_code: "lookup", result_message_id: "result_2", ok: true}),
    runEvent(4, {kind: "message.completed", step_id: "step_2", message: {message_id: "result_2", role: "tool", tool_call_id: "call", content: "second"}}),
  ]);
  expect(run.items.filter((item) => item.kind === "tool").map((item) => [item.assistantMessageId, item.resultText])).toEqual([
    ["assistant_1", "first"], ["assistant_2", "second"],
  ]);
});

it.each([true, false])("correlates native handoff ToolMessage without a tool.completed event, ok=%s", (ok) => {
  const content = JSON.stringify({ok, output: ok ? {transition_id: "transition"} : null, error_code: ok ? null : "handoff_conflict"});
  const run = projectRun([
    runEvent(1, {kind: "message.completed", message: {message_id: "assistant", role: "assistant", tool_calls: [{id: "handoff", name: "transfer", arguments: "{}"}]}}),
    runEvent(2, {kind: "message.completed", message: {message_id: "actual-handoff-result", role: "tool", tool_call_id: "handoff", content}}),
    runEvent(3, {kind: "run.completed"}),
  ]);
  const tools = run.items.filter((item) => item.kind === "tool");
  expect(tools).toHaveLength(1);
  expect(tools[0]).toMatchObject({resultMessageId: "actual-handoff-result", resultText: content, state: ok ? "succeeded" : "failed"});
  expect(run.items.some((item) => item.kind === "message" && item.role === "tool")).toBe(false);
});
it("does not guess a handoff result when the declaring call identity is ambiguous", () => {
  const run = projectRun([
    runEvent(1, {kind: "message.completed", message: {message_id: "first", role: "assistant", tool_calls: [{id: "call", name: "transfer", arguments: "{}"}]}}),
    runEvent(2, {kind: "message.completed", message: {message_id: "second", role: "assistant", tool_calls: [{id: "call", name: "transfer", arguments: "{}"}]}}),
    runEvent(3, {kind: "message.completed", message: {message_id: "result", role: "tool", tool_call_id: "call", content: '{"ok":true}'}}),
  ]);
  expect(run.items.filter((item) => item.kind === "tool").map((item) => item.resultMessageId)).toEqual([null, null]);
  expect(run.items.some((item) => item.kind === "message" && item.messageId === "result")).toBe(true);
});

it.each([['failed', 'failed'], ['download_pending', 'unknown']] as const)("shows image operation %s despite successful tool transport", (status, state) => {
  const content = JSON.stringify({ok: true, output: {status, operation_id: "image-operation", reason: status === "failed" ? "invalid_request" : "download_failed"}, error_code: null, error_message: null, error_type: null});
  const run = projectRun([
    runEvent(1, {kind: "tool.completed", assistant_message_id: "assistant", call_id: "image", tool_code: "create_images", result_message_id: "image-result", ok: true}),
    runEvent(2, {kind: "message.completed", message: {message_id: "image-result", role: "tool", tool_call_id: "image", content}}),
  ]);
  expect(run.items.find((item) => item.kind === "tool")).toMatchObject({state, resultText: content});
  expect(run.events[0].event).toMatchObject({kind: "tool.completed", ok: true});
});

it.each(['cancelled', 'failed'] as const)("closes an interrupted tool when its enclosing run is %s", (state) => {
  const interrupted = runEvent(2, {kind: "tool.interrupted", assistant_message_id: "assistant", call_id: "approval", tool_code: "write", interruption_id: "decision"});
  const terminal = state === "failed" ? {kind: "run.failed", error_code: "provider", error_message: "provider failed"} : {kind: "run.cancelled"};
  const run = projectRun([
    runEvent(1, {kind: "tool.started", assistant_message_id: "assistant", call_id: "approval", tool_code: "write"}),
    interrupted, runEvent(3, terminal),
  ]);
  const tool = run.items.find((item) => item.kind === "tool");
  expect(tool).toMatchObject({state: "unknown", resultMessageId: null, resultText: null});
  expect(tool?.events).toContain(interrupted);
  expect(run.events.at(-1)?.event.kind).toBe(`run.${state}`);
});
