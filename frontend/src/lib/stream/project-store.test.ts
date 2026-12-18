import { describe, expect, it, vi } from "vitest";
import { createProjectStore, type ProjectStore } from "@/lib/stream/project-store";
import { runEvent } from "@/lib/stream/testing/events";
import { parseProjectEvent } from "@/lib/stream/contracts";
import type { AgentTask, Snapshot } from "@/lib/api/types";
import type { ActivityTarget, TimelineTool } from "@/lib/stream/timeline";

const project: Snapshot["project"] = {project_id: "project_a", main_session_id: "main_a", title: "商品", revision: 1, chat_sequence: 1};
const snapshot: Snapshot = {project, event_sequence: 1, messages: [], executions: [], asset_versions: [], product_revision: null};
const task: AgentTask = {task_id: "child", project_id: "project_a", execution_id: "execution_a", role: "text", title: "任务", instructions: "处理", state: "succeeded", revision: 2, run_id: "run_a", output: "最终文本", reason: null};
const execution = {kind: "execution", id: "execution_a"} as const;

function messages(store: ProjectStore, target: ActivityTarget = execution) {
  return store.getActivity(target).runs.flatMap((run) => run.items).filter((item) => item.kind === "message");
}

describe("execution and task event timelines", () => {
  it("merges late historical fragments in run sequence without duplication or terminal regression", () => {
    const store = createProjectStore("project_a");
    const completed = runEvent(4, {kind: "message.completed", message: {message_id: "first", role: "assistant", content: "完整内容"}});
    store.dispatch(completed);
    store.ingestHistory(execution, [
      runEvent(1, {kind: "message.started", message_id: "first", role: "assistant"}),
      runEvent(3, {kind: "message.text.delta", message_id: "first", delta: "内容"}),
      runEvent(2, {kind: "message.text.delta", message_id: "first", delta: "完整"}), completed,
    ]);
    expect(messages(store)).toHaveLength(1);
    expect(messages(store)[0]).toMatchObject({text: "完整内容", state: "completed"});
    const before = store.getActivity(execution);
    store.dispatch(completed);
    expect(store.getActivity(execution)).toBe(before);
    expect(before.runs[0].events.map((event) => event.sequence)).toEqual([1, 2, 3, 4]);
  });
  it("retains interrupted text, refusals, and distinct main and child identities", () => {
    const store = createProjectStore("project_a");
    store.dispatch(runEvent(1, {kind: "message.text.delta", message_id: "same", delta: "主过程"}));
    store.dispatch(runEvent(1, {kind: "message.refusal.delta", message_id: "same", delta: "不能继续"}, "child"));
    store.dispatch(runEvent(2, {kind: "message.aborted", message_id: "same", reason: "cancelled"}, "child"));
    expect(messages(store)[0].text).toBe("主过程");
    expect(messages(store, {kind: "task", id: "child"})[0]).toMatchObject({refusal: "不能继续", state: "aborted", abortReason: "cancelled"});
  });
  it("retains more than 200 events per resource without evicting another task", () => {
    const store = createProjectStore("project_a");
    store.dispatch(runEvent(1, {kind: "run.started"}, "other"));
    const other = store.getActivity({kind: "task", id: "other"});
    store.ingestHistory({kind: "task", id: "child"}, Array.from({length: 251}, (_, index) => runEvent(index + 1, {kind: "run.started"}, "child")));
    expect(store.getActivity({kind: "task", id: "child"}).runs[0].events).toHaveLength(251);
    expect(store.getActivity({kind: "task", id: "child"}).runs[0].events[0].sequence).toBe(1);
    expect(store.getActivity({kind: "task", id: "other"})).toBe(other);
  });
  it("keeps separate run sequence ranges and uses history run order ahead of live-only groups", () => {
    const store = createProjectStore("project_a");
    store.dispatch(runEvent(1, {kind: "message.text.delta", run_id: "new", message_id: "new", delta: "后来"}));
    store.ingestHistory(execution, [runEvent(90, {kind: "message.text.delta", run_id: "old", message_id: "old", delta: "之前"}), runEvent(1, {kind: "run.started", run_id: "new"})]);
    expect(store.getActivity(execution).runs.map((run) => [run.runId, run.events[0].sequence])).toEqual([["old", 90], ["new", 1]]);
  });
  it("notifies only the changed target and leaves main snapshots stable for child tokens", () => {
    const store = createProjectStore("project_a");
    const mainListener = vi.fn(), childListener = vi.fn(), otherListener = vi.fn();
    store.subscribeTarget(execution, mainListener);
    store.subscribeTarget({kind: "task", id: "child"}, childListener);
    store.subscribeTarget({kind: "task", id: "other"}, otherListener);
    const main = store.getActivity(execution), other = store.getActivity({kind: "task", id: "other"});
    store.dispatch(runEvent(1, {kind: "message.text.delta", message_id: "message", delta: "子输出"}, "child"));
    expect(childListener).toHaveBeenCalledOnce();
    expect(mainListener).not.toHaveBeenCalled(); expect(otherListener).not.toHaveBeenCalled();
    expect(store.getActivity(execution)).toBe(main); expect(store.getActivity({kind: "task", id: "other"})).toBe(other);
    expect(store.getMainRevision()).toBe(0);
  });
  it("marks only the terminal final message and preserves identical intermediate messages", () => {
    const store = createProjectStore("project_a");
    store.reconcile({...snapshot, messages: [{message_id: "formal", project_id: "project_a", execution_id: "execution_a", role: "assistant", text: "最终文本", chat_sequence: 2, attachment_version_ids: []}]});
    store.ingestHistory(execution, [
      runEvent(1, {kind: "message.completed", message: {message_id: "intermediate", role: "assistant", content: "最终文本"}}),
      runEvent(2, {kind: "message.completed", message: {message_id: "final", role: "assistant", content: "最终文本"}}),
    ]);
    expect(messages(store).map((message) => message.duplicateFinal)).toEqual([false, false]);
    store.dispatch(runEvent(3, {kind: "run.completed"}));
    expect(messages(store).map(({messageId, duplicateFinal}) => ({messageId, duplicateFinal}))).toEqual([
      {messageId: "intermediate", duplicateFinal: false}, {messageId: "final", duplicateFinal: true},
    ]);
    expect(store.getActivity(execution).runs[0].events).toHaveLength(3);
  });
  it("preserves settled child history and admits a follow-up run independently", () => {
    const store = createProjectStore("project_a");
    store.acceptTask(task);
    store.dispatch(runEvent(1, {kind: "message.completed", message: {message_id: "final", role: "assistant", content: "最终文本"}}, "child"));
    store.dispatch(runEvent(2, {kind: "run.completed"}, "child"));
    store.dispatch(runEvent(1, {kind: "message.text.delta", run_id: "followup", message_id: "next", delta: "追加过程"}, "child"));
    expect(messages(store, {kind: "task", id: "child"}).map(({text, duplicateFinal}) => ({text, duplicateFinal}))).toEqual([
      {text: "最终文本", duplicateFinal: true}, {text: "追加过程", duplicateFinal: false},
    ]);
  });
  it("aggregates streamed tool arguments and attaches only the actual result message identity", () => {
    const store = createProjectStore("project_a");
    store.ingestHistory(execution, [
      runEvent(1, {kind: "message.tool_call.delta", message_id: "assistant", index: 0, id: "call", name: "lookup", arguments_delta: '{"q":'}),
      runEvent(2, {kind: "message.tool_call.delta", message_id: "assistant", index: 0, arguments_delta: '"商品"}'}),
      runEvent(3, {kind: "tool.started", assistant_message_id: "assistant", call_id: "call", tool_code: "lookup"}),
      runEvent(4, {kind: "message.completed", message: {message_id: "unrelated", role: "tool", tool_call_id: "call", content: "不同结果"}}),
      runEvent(5, {kind: "tool.completed", assistant_message_id: "assistant", call_id: "call", tool_code: "lookup", result_message_id: "actual", ok: true}),
      runEvent(6, {kind: "message.completed", message: {message_id: "actual", role: "tool", tool_call_id: "call", content: '{"ok":true,"output":{"status":"unknown"}}'}}),
    ]);
    const items = store.getActivity(execution).runs[0].items;
    const tool = items.find((item) => item.kind === "tool") as TimelineTool;
    expect(items.filter((item) => item.kind === "tool")).toHaveLength(1);
    expect(tool).toMatchObject({argumentsText: '{"q":"商品"}', resultMessageId: "actual", state: "unknown"});
    expect(tool.resultText).toContain('"status":"unknown"');
    expect(items.filter((item) => item.kind === "message").map((item) => item.messageId)).toEqual(["unrelated"]);
  });
  it("reports explicit tool failure and an unconfirmed interrupted-run tool as unknown", () => {
    const store = createProjectStore("project_a");
    store.ingestHistory(execution, [
      runEvent(1, {kind: "tool.started", assistant_message_id: "assistant", call_id: "failed", tool_code: "lookup"}),
      runEvent(2, {kind: "tool.completed", assistant_message_id: "assistant", call_id: "failed", tool_code: "lookup", result_message_id: "error", ok: false}),
      runEvent(3, {kind: "tool.started", assistant_message_id: "assistant", call_id: "pending", tool_code: "write"}),
      runEvent(4, {kind: "run.cancelled"}),
    ]);
    expect(store.getActivity(execution).runs[0].items.filter((item) => item.kind === "tool").map((item) => item.state)).toEqual(["failed", "unknown"]);
  });
  it("rejects unknown kinds and foreign project history at the contract/store boundaries", () => {
    expect(() => runEvent(1, {kind: "made.up"})).toThrow();
    expect(() => parseProjectEvent({source: "product", project_id: "project_a", sequence: 1, entity: {}})).toThrow();
    const store = createProjectStore("project_a");
    store.ingestHistory(execution, [{...runEvent(1, {kind: "run.started"}), project_id: "other"}]);
    expect(store.getActivity(execution).runs).toEqual([]);
  });
});
