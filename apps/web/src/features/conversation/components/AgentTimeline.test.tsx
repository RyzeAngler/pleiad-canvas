import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AgentTimeline } from "./AgentTimeline";
import { projectRun } from "../../../shared/stream/timeline";
import { runEvent } from "../../../shared/stream/testing/events";
import type { RunEvent } from "../../../shared/stream/contracts";
import type { AssetVersion } from "../../../shared/api/types";

afterEach(() => { cleanup(); vi.useRealTimers(); });
const timeline = (events: RunEvent[]) => ({runs: events.length ? [projectRun(events)] : [], loading: false, hasMore: false, error: "", loadMore: vi.fn(), retry: vi.fn()});
const historyButton = () => screen.getByRole("button", {name: /^工作记录：/});
const openHistory = () => fireEvent.click(historyButton());
const groups = () => screen.getAllByRole("button", {name: /^执行过程：/});
const comment = (sequence: number, id: string, text: string, calls = false) => runEvent(sequence, {kind: "message.completed", message: {message_id: id, role: "assistant", content: text, refusal: null, tool_calls: calls ? [{id: `call_${id}`, name: "create_images", arguments: '{"width":1024}'}] : []}});
const toolStart = (sequence: number, id: string) => runEvent(sequence, {kind: "tool.started", assistant_message_id: id, call_id: `call_${id}`, tool_code: "create_images"});
const toolEnd = (sequence: number, id: string, ok = true) => runEvent(sequence, {kind: "tool.completed", assistant_message_id: id, call_id: `call_${id}`, tool_code: "create_images", result_message_id: `result_${id}`, ok});
const result = (sequence: number, id: string, content: string) => runEvent(sequence, {kind: "message.completed", message: {message_id: `result_${id}`, role: "tool", tool_call_id: `call_${id}`, content}});
const compact = {agent_name: "assistant", step_id: "step_a", compaction_id: "compact_a", parent_run_id: null, trigger_reasons: ["compact_at_reached"], compact_at: 9000, available_tokens: 12000, before: {input_tokens: 10000, estimated: true, image_tokens: null, unestimated_images: 1}};

it("shows the actual parent wait, result read and model response between visible actions", () => {
  const events = [runEvent(1, {kind: "run.started"}), comment(2, "image", "准备分工", true), toolStart(3, "image"), toolEnd(4, "image")];
  const taskEntries = [{id: "copy", content: <button>文案子任务 · 已完成</button>}];
  const renderTimeline = () => <AgentTimeline primary timeline={timeline(events)} taskEntries={taskEntries} />;
  const view = render(renderTimeline());
  const next = (event: Record<string, unknown>) => {
    events.push(runEvent(events.length + 1, event));
    view.rerender(renderTimeline());
  };
  for (const [name, label] of [["wait_agents", "正在等待子任务结果"], ["read_agent_result", "正在读取子任务结果"]]) {
    next({kind: "message.completed", message: {role: "assistant", message_id: name, content: null, tool_calls: [{id: name, name, arguments: "{}"}]}});
    expect(screen.getByRole("status").textContent).toBe("正在准备协作请求");
    next({kind: "tool.started", assistant_message_id: name, call_id: name, tool_code: name});
    expect(screen.getByRole("status").textContent).toBe(label);
    next({kind: "tool.completed", assistant_message_id: name, call_id: name, tool_code: name, result_message_id: `result_${name}`, ok: true});
    expect(screen.getByRole("status").textContent).toBe("正在处理…");
  }
  next({kind: "model.started", model: "m", provider: "p", message_count: 4});
  expect(screen.getByRole("status").textContent).toBe("正在等待模型响应");
  next({kind: "message.text.delta", message_id: "reply", delta: "已收到文案"});
  expect(screen.getByRole("status").textContent).toBe("正在输出");
  next({kind: "run.cancelled"});
  expect(screen.queryByRole("status")).toBeNull();
});

it("shows the live action and keeps streamed prose above a single work record", () => {
  const events = [comment(1, "image", "我先查看参考图", true), toolStart(2, "image")];
  const tasks = [{id: "copy", content: <button>撰写宣传文案</button>}];
  const renderTimeline = () => <AgentTimeline primary timeline={timeline(events)} taskEntries={tasks} progressNote="文案工作已完成。" />;
  const view = render(renderTimeline());
  expect(screen.getByRole("status").textContent).toBe("正在生成图片");
  expect(screen.getByText("文案工作已完成。")).toBeTruthy();
  expect(screen.getByText("我先查看参考图")).toBeTruthy();
  expect(screen.queryByRole("button", {name: "撰写宣传文案"})).toBeNull();
  const history = screen.getByRole("button", {name: /查看工作记录/});
  fireEvent.click(history);
  const log = screen.getByRole("region", {name: "工作记录明细"});
  expect(history.getAttribute("aria-controls")).toBe(log.id);
  expect(within(log).getByRole("button", {name: "撰写宣传文案"})).toBeTruthy();
  events.push(toolEnd(3, "image"), runEvent(4, {kind: "message.text.delta", message_id: "next", delta: "两张图都已生成"}));
  view.rerender(renderTimeline());
  expect(screen.getByRole("status").textContent).toBe("正在输出");
  expect(screen.getAllByText("两张图都已生成")).toHaveLength(1);
  expect(within(log).queryByText("两张图都已生成")).toBeNull();
  expect(screen.getByRole("button", {name: /查看工作记录/})).toBe(history);
});

it("places the delivered outcome before the record, opening a failed step with its real diagnostic", () => {
  const events = [
    runEvent(1, {kind: "run.started"}), toolStart(2, "image"), toolEnd(3, "image"),
    runEvent(4, {kind: "model.failed", model: "m", provider: "p", error_code: "runtime.model.stream_failed"}),
    runEvent(5, {kind: "run.failed", error_code: "model.permission.denied", error_message: "The Run stopped because of an internal failure.", timestamp: "2026-11-16T00:00:08Z"}),
  ];
  render(<AgentTimeline primary timeline={timeline(events)}><h3>作品集未能交付</h3></AgentTimeline>);
  const record = screen.getByRole("button", {name: /查看工作记录/});
  expect(record.textContent).toContain("8 秒");
  expect(record.compareDocumentPosition(screen.getByRole("heading")) & Node.DOCUMENT_POSITION_PRECEDING).not.toBe(0);
  expect(screen.queryByText("模型服务拒绝了本次调用")).toBeNull();
  fireEvent.click(record);
  const diagnostic = within(screen.getByRole("region", {name: "工作记录明细"})).getByText("模型服务拒绝了本次调用");
  expect(diagnostic.closest("details")?.open).toBe(true);
  expect(screen.queryByText(/internal failure/)).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
});

it("uses a running business action as progress until it finishes", () => {
  const events = [comment(1, "image", "制作主图", true), toolStart(2, "image")];
  const view = render(<AgentTimeline timeline={timeline(events)} />);
  expect(groups()[0].textContent).toContain("正在生成图片");
  expect(screen.queryByRole("status")).toBeNull();
  view.rerender(<AgentTimeline timeline={timeline([...events, toolEnd(3, "image")])} />);
  expect(screen.getByRole("status").textContent).toBe("正在处理…");
});

it.each([
  ["create_images", "正在准备图片生成参数", "正在生成图片"],
  ["preview_artwork", "正在准备作品预览参数", "正在生成作品预览"],
  ["read_reference", "正在准备读取参考图的参数", "正在读取参考图"],
  ["private_tool", "正在准备工具参数", "正在调用工具"],
])("distinguishes streamed arguments from execution for %s", (name, preparing, running) => {
  const identity = {message_id: "assistant", index: 0, id: "call", name};
  const events = [runEvent(1, {kind: "message.tool_call.delta", ...identity, arguments_delta: '{"prompt":"private'})];
  const view = render(<AgentTimeline timeline={timeline(events)} />);
  expect(groups()[0].textContent).toBe(preparing);
  events.push(runEvent(2, {kind: "message.completed", message: {role: "assistant", message_id: "assistant", content: null, tool_calls: [{id: "call", name, arguments: '{"prompt":"private"}'}]}}));
  view.rerender(<AgentTimeline timeline={timeline(events)} />);
  expect(groups()[0].textContent).toBe(preparing);
  events.push(runEvent(3, {kind: "tool.started", assistant_message_id: "assistant", call_id: "call", tool_code: name}));
  view.rerender(<AgentTimeline timeline={timeline(events)} />);
  expect(groups()[0].textContent).toBe(running);
  expect(document.body.textContent).not.toContain("private");
});

it("groups consecutive actions in place between Markdown commentary with independent disclosure and no raw records", () => {
  render(<AgentTimeline timeline={timeline([comment(1, "a", "先**核对**参考图", true), toolStart(2, "a"), toolEnd(3, "a", false), result(4, "a", '{"error_message":"图片服务暂时不可用","secret":"internal"}'), comment(5, "b", "正在重新生成", true), toolStart(6, "b")])} />);
  expect(screen.getByText("核对").tagName).toBe("STRONG");
  expect(groups()).toHaveLength(2);
  expect(screen.queryByRole("button", {name: /^工作记录：/})).toBeNull();
  expect(groups()[0].getAttribute("aria-expanded")).toBe("false");
  expect(groups()[0].compareDocumentPosition(screen.getByText("正在重新生成")) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  fireEvent.click(groups()[0]);
  expect(screen.getByText("图片服务暂时不可用")).toBeTruthy();
  expect(groups()[1].getAttribute("aria-expanded")).toBe("false");
  expect(document.querySelector("pre")).toBeNull();
  expect(document.body.textContent).not.toMatch(/internal|width|事件记录|tool.completed|参数|模型调用/);
});

it("updates an existing group by lastSequence when an earlier tool finishes after a later model event", () => {
  const events = [toolStart(1, "a"), runEvent(2, {kind: "model.started", model: "model", provider: "provider", message_count: 1})];
  const view = render(<AgentTimeline timeline={timeline(events)} />);
  const group = groups()[0];
  fireEvent.click(group);
  events.push(toolEnd(3, "a"));
  view.rerender(<AgentTimeline timeline={timeline(events)} />);
  expect(groups()[0]).toBe(group);
  expect(groups()[0].getAttribute("aria-expanded")).toBe("true");
  expect(document.querySelectorAll(".activity-action.done")).toHaveLength(1);
  expect(screen.queryByText("模型调用")).toBeNull();
});

it("keeps an expanded group and its position when completion folds the remaining process", () => {
  const events = [runEvent(1, {kind: "run.started"}), comment(2, "a", "先核对参考图", true), toolStart(3, "a")];
  const view = render(<AgentTimeline timeline={timeline(events)} />);
  const group = groups()[0]; fireEvent.click(group);
  events.push(toolEnd(4, "a"), comment(5, "final", "图片已完成"), runEvent(6, {kind: "run.completed"}));
  view.rerender(<AgentTimeline timeline={timeline(events)} />);
  expect(groups()[0]).toBe(group);
  expect(groups()[0].getAttribute("aria-expanded")).toBe("true");
  expect(historyButton().getAttribute("aria-expanded")).toBe("true");
  expect(screen.getAllByText("图片已完成")).toHaveLength(1);
});

it("renders real image thumbnails in expanded semantic actions", () => {
  const image: AssetVersion = {asset_version_id: "image_a", asset_id: "asset_a", project_id: "project_a", parent_version_id: null, content_hash: "a".repeat(64), mime: "image/png", width: 1024, height: 1024, role: "generated", availability: "ready", provenance: {}};
  render(<AgentTimeline projectId="project_a" versions={[image]} timeline={timeline([toolStart(1, "a"), toolEnd(2, "a"), result(3, "a", '{"asset_version_ids":["image_a"]}')])} />);
  fireEvent.click(groups()[0]);
  expect(screen.getByAltText("工具生成的图片").getAttribute("src")).toBe("/api/v1/projects/project_a/asset-versions/image_a/content");
  expect(screen.queryByText(/asset_version_ids/)).toBeNull();
});

it("keeps compaction and errors visible while hiding successful model and step lifecycle", () => {
  render(<AgentTimeline timeline={timeline([runEvent(1, {kind: "step.started"}), runEvent(2, {kind: "context.compaction.started", ...compact}), runEvent(3, {kind: "context.compaction.failed", ...compact, duration_ms: 7, strategies_attempted: ["history_trim"], strategies_completed: [], error_code: "context.compaction.failed", error_message: "摘要请求失败"}), runEvent(4, {kind: "step.completed"})])} />);
  expect(groups()[0].textContent).toContain("上下文压缩失败"); fireEvent.click(groups()[0]);
  expect(screen.getByText("摘要请求失败")).toBeTruthy();
  expect(screen.queryByText(/→/)).toBeNull();
  expect(screen.queryByText("步骤")).toBeNull();
});

it.each(["run.cancelled", "run.failed"] as const)("keeps partial output and never promotes commentary for %s", (kind) => {
  render(<AgentTimeline timeline={timeline([runEvent(1, {kind: "run.started"}), comment(2, "earlier", "我先检查资料"), runEvent(3, {kind: "message.text.delta", message_id: "partial", delta: "检查到一半"}), runEvent(4, kind === "run.failed" ? {kind, error_code: "failure", error_message: "服务失败"} : {kind})])} />);
  expect(screen.getByText("我先检查资料")).toBeTruthy();
  expect(screen.queryByRole("article", {name: "最终回复"})).toBeNull();
  openHistory();
  expect(screen.getByText("检查到一半")).toBeTruthy();
  expect(screen.getByText("输出已中断")).toBeTruthy();
});

it("does not promote commentary when completion ends with a tool-call message", () => {
  render(<AgentTimeline timeline={timeline([comment(1, "comment", "稍后给你结果"), comment(2, "tools", "正在创建", true), runEvent(3, {kind: "run.completed"})])} />);
  expect(screen.queryByRole("article", {name: "最终回复"})).toBeNull();
  expect(screen.getByText("稍后给你结果")).toBeTruthy();
});

it("keeps final text once when formal output precedes the native terminal event", () => {
  const events = [runEvent(1, {kind: "run.started"}), comment(2, "final", "最终设计")];
  const view = render(<AgentTimeline timeline={timeline(events)} finalMessages={[{key: "formal", text: "最终设计"}]} />);
  expect(screen.getAllByText("最终设计")).toHaveLength(1);
  const box = screen.getByRole("region", {name: "工作记录"});
  events.push(runEvent(3, {kind: "run.completed"}));
  view.rerender(<AgentTimeline timeline={timeline(events)} finalMessages={[{key: "formal", text: "最终设计"}]} />);
  expect(screen.queryByRole("button", {name: /^工作记录：/})).toBeNull();
  expect(screen.getAllByText("最终设计")).toHaveLength(1);
  expect(box.compareDocumentPosition(screen.getByRole("article", {name: "最终回复"})) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
});

it("retains same-text tool-declaring commentary and different new SDK final output by identity", () => {
  render(<AgentTimeline timeline={timeline([comment(1, "comment", "已准备好", true), comment(2, "final", "新结果"), runEvent(3, {kind: "run.completed"})])} finalMessages={[{key: "old", text: "已准备好"}]} />);
  expect(screen.getAllByText("已准备好")).toHaveLength(2);
  expect(screen.getByText("新结果")).toBeTruthy();
  expect(screen.getAllByRole("article", {name: "最终回复"})).toHaveLength(2);
});

it("uses only latest-run status and never compares sequences across runs", () => {
  const previous = projectRun([runEvent(100, {kind: "run.completed", run_id: "old"})]);
  const latest = projectRun([runEvent(1, {kind: "run.started", run_id: "new"})]);
  render(<AgentTimeline timeline={{...timeline([]), runs: [previous, latest]}} outcome="succeeded" outcomeRunId="old" />);
  expect(screen.queryByRole("button", {name: /^工作记录：已完成/})).toBeNull();
  expect(document.querySelector(".agent-timeline.settled")).toBeNull();
});

it("does not settle an unmatched new run when its start event has not arrived", () => {
  render(<AgentTimeline timeline={timeline([comment(1, "new", "新任务处理中")])} outcome="succeeded" outcomeRunId="old_run" />);
  expect(document.querySelector(".agent-timeline.settled")).toBeNull();
  expect(screen.getByText("新任务处理中")).toBeTruthy();
});

it("resumes native execution despite a stale paused product snapshot", () => {
  render(<AgentTimeline timeline={timeline([runEvent(1, {kind: "run.paused", interruption_ids: ["pause"]}), runEvent(2, {kind: "run.resumed"})])} outcome="paused" />);
  expect(document.querySelector(".agent-timeline.settled")).toBeNull();
  expect(screen.queryByRole("button", {name: /^工作记录：等待处理/})).toBeNull();
});

it("measures real elapsed time and stops at the actual terminal timestamp", () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-16T00:00:02Z"));
  const events = [runEvent(1, {kind: "run.started"})]; const view = render(
    <AgentTimeline
      timeline={timeline(events)}
      startedAt="2026-11-15T23:00:00Z"
      finishedAt="2026-11-16T01:00:00Z"
    />,
  );
  expect(screen.getByText("用时 2 秒")).toBeTruthy();
  act(() => vi.advanceTimersByTime(3000)); expect(screen.getByText("用时 5 秒")).toBeTruthy();
  events.push(runEvent(2, {kind: "run.completed", timestamp: "2026-11-16T00:00:05Z"})); view.rerender(
    <AgentTimeline
      timeline={timeline(events)}
      startedAt="2026-11-15T23:00:00Z"
      finishedAt="2026-11-16T01:00:00Z"
    />,
  );
  expect(screen.getByText("用时 5 秒")).toBeTruthy(); expect(vi.getTimerCount()).toBe(0);
});

it("falls back to the persisted start when terminal history has no run start", () => {
  render(
    <AgentTimeline
      timeline={timeline([runEvent(2, {kind: "run.completed", timestamp: "2026-11-16T00:00:05Z"})])}
      outcome="succeeded"
      startedAt="2026-11-16T00:00:00Z"
      finishedAt="2026-11-16T00:00:09Z"
    />,
  );
  expect(screen.getByText("用时 5 秒")).toBeTruthy();
});

it("keeps a refreshed paused run frozen until resume then continues from its persisted start", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-16T00:00:10Z"));
  const paused = [runEvent(2, {kind: "run.paused", timestamp: "2026-11-16T00:00:04Z", interruption_ids: ["pause"]})];
  const view = render(
    <AgentTimeline timeline={timeline(paused)} outcome="paused" startedAt="2026-11-16T00:00:00Z" />,
  );
  expect(screen.queryByText(/^用时 /)).toBeNull();
  expect(vi.getTimerCount()).toBe(0);

  view.rerender(
    <AgentTimeline
      timeline={timeline([...paused, runEvent(3, {kind: "run.resumed", timestamp: "2026-11-16T00:00:08Z"})])}
      outcome="paused"
      startedAt="2026-11-16T00:00:00Z"
    />,
  );
  expect(document.querySelector(".agent-timeline.settled")).toBeNull();
  expect(screen.getByText("用时 10 秒")).toBeTruthy();
  expect(vi.getTimerCount()).toBe(1);
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.getByText("用时 12 秒")).toBeTruthy();
});

it("restores elapsed time from persisted execution timestamps before history loads", () => {
  render(
    <AgentTimeline
      timeline={timeline([])}
      outcome="succeeded"
      startedAt="2026-11-16T00:00:00Z"
      finishedAt="2026-11-16T00:05:04Z"
    />,
  );
  expect(screen.getByText("用时 5 分 4 秒")).toBeTruthy();
});

it("retries history and loads remaining pages while preserving visible output", () => {
  const state = {...timeline([comment(1, "live", "当前工作仍可见")]), error: "历史读取失败", hasMore: true};
  const view = render(<AgentTimeline timeline={state} />); expect(screen.getByText("当前工作仍可见")).toBeTruthy();
  expect(screen.queryByRole("button", {name: "加载更多工作记录"})).toBeNull(); openHistory();
  fireEvent.click(screen.getByRole("button", {name: "重新读取工作记录"})); expect(state.retry).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", {name: "加载更多工作记录"})); expect(state.loadMore).toHaveBeenCalledTimes(1);
  view.rerender(<AgentTimeline timeline={{...state, loading: true}} />); expect((screen.getByRole("button", {name: "加载更多工作记录"}) as HTMLButtonElement).disabled).toBe(true);
});

it("hides SDK input context and raw event batches even in expanded history", () => {
  render(<AgentTimeline timeline={timeline([runEvent(1, {kind: "message.completed", message: {message_id: "input", role: "user", content: "主会话已有的请求"}}), runEvent(2, {kind: "message.completed", message: {message_id: "system", role: "system", content: "拼接的系统上下文"}}), ...Array.from({length: 201}, (_, index) => runEvent(index + 3, {kind: "message.text.delta", message_id: "long", delta: "字"}))])} />);
  expect(screen.queryByText("主会话已有的请求")).toBeNull(); expect(screen.queryByText("拼接的系统上下文")).toBeNull(); expect(document.querySelector("pre")).toBeNull(); expect(screen.queryByText(/事件记录/)).toBeNull();
});

it("settles paused product receipts only for a matching run", () => {
  const paused = timeline([runEvent(1, {kind: "run.started"}), runEvent(2, {kind: "run.paused", interruption_ids: ["pending"]})]);
  const view = render(<AgentTimeline timeline={paused} outcome="cancelled" outcomeRunId="run_a" />); expect(screen.getByText("已停止")).toBeTruthy();
  view.rerender(<AgentTimeline timeline={paused} outcome="cancelled" outcomeRunId="older_run" />); expect(screen.getByText("等待处理")).toBeTruthy();
  view.rerender(<AgentTimeline timeline={paused} outcome="failed" outcomeRunId="run_a" />); expect(screen.getByText("执行失败")).toBeTruthy();
});

it("links a child once at its real spawn receipt and keeps unmatched children reachable", () => {
  const events = [comment(1, "a", "准备分工"), runEvent(2, {kind: "message.completed", message: {message_id: "spawn", role: "assistant", content: null, refusal: null, tool_calls: [{id: "spawn_call", name: "spawn_agent", arguments: "{}"}]}}), runEvent(3, {kind: "tool.started", assistant_message_id: "spawn", call_id: "spawn_call", tool_code: "spawn_agent"}), runEvent(4, {kind: "tool.completed", assistant_message_id: "spawn", call_id: "spawn_call", tool_code: "spawn_agent", result_message_id: "spawn_result", ok: true}), runEvent(5, {kind: "message.completed", message: {message_id: "spawn_result", role: "tool", tool_call_id: "spawn_call", content: '{"ok":true,"output":{"work_id":"child"}}'}}), comment(6, "b", "继续主任务", true)];
  render(<AgentTimeline timeline={timeline(events)} taskEntries={[{id: "child", content: <button>文案撰写</button>}, {id: "unlinked", content: <button>历史子任务</button>}]} />);
  const child = screen.getByRole("button", {name: "文案撰写"}); expect(screen.getAllByRole("button", {name: "文案撰写"})).toHaveLength(1);
  expect(child.compareDocumentPosition(screen.getByText("继续主任务")) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  expect(screen.getByRole("button", {name: "历史子任务"})).toBeTruthy(); expect(document.body.textContent).not.toContain("spawn_agent");
});

it.each([
  {route: "new_work", accepted: true, placed: true},
  {route: "active_run", accepted: true, placed: false},
  {route: "rejected", accepted: false, placed: false},
])("places followup_task at its receipt only when it creates a Work ($route)", ({route, accepted, placed}) => {
  const id = "follow";
  const events = [
    runEvent(1, {kind: "tool.started", assistant_message_id: id, call_id: `call_${id}`, tool_code: "followup_task"}),
    comment(2, "interleaved", "等待回执"),
    runEvent(3, {kind: "tool.completed", assistant_message_id: id, call_id: `call_${id}`, tool_code: "followup_task", result_message_id: `result_${id}`, ok: true}),
    result(4, id, JSON.stringify({ok: true, output: {route, accepted, work_id: "linked"}})),
    comment(5, "next", "下一步处理"),
  ];
  render(<AgentTimeline timeline={timeline(events)} taskEntries={[{id: "linked", content: <button>审核预览图</button>}]} />);
  const entry = screen.getByRole("button", {name: "审核预览图"});
  expect(screen.getByText("等待回执").compareDocumentPosition(entry) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  const beforeNextMessage = entry.compareDocumentPosition(screen.getByText("下一步处理")) & Node.DOCUMENT_POSITION_FOLLOWING;
  expect(Boolean(beforeNextMessage)).toBe(placed);
});

it("merges the model-to-run failure cascade while preserving its diagnostic", () => {
  render(<AgentTimeline timeline={timeline([runEvent(1, {kind: "run.started"}), comment(2, "a", "正在处理"), runEvent(3, {kind: "model.started", model: "m", provider: "p", message_count: 1}), runEvent(4, {kind: "model.failed", model: "m", provider: "p", error_code: "timeout"}), runEvent(5, {kind: "run.failed", error_code: "timeout", error_message: "执行连接断开"})])} />);
  expect(screen.getByText("正在处理")).toBeTruthy(); openHistory(); expect(groups()).toHaveLength(1); fireEvent.click(groups()[0]);
  expect(document.querySelectorAll(".activity-action")).toHaveLength(1); expect(screen.getAllByText("模型调用失败")).toHaveLength(2); expect(screen.getByText("执行连接断开")).toBeTruthy();
});

it("keeps finished actions collapsed above one final result until elapsed time is expanded", () => {
  render(<AgentTimeline timeline={timeline([runEvent(1, {kind: "run.started"}), comment(2, "a", "先处理图片", true), toolStart(3, "a"), toolEnd(4, "a"), comment(5, "final", "完成的结果"), runEvent(6, {kind: "run.completed", timestamp: "2026-11-16T00:00:08Z"})])} />);
  expect(screen.queryByRole("button", {name: /^执行过程：/})).toBeNull();
  expect(historyButton().textContent).toContain("用时 8 秒");
  expect(screen.getAllByText("完成的结果")).toHaveLength(1);
  openHistory(); expect(groups()).toHaveLength(1); fireEvent.click(groups()[0]);
  expect(document.querySelectorAll(".activity-action.done")).toHaveLength(1);
});

it("preserves disclosure when earlier history is prepended to the same group", () => {
  const events = [toolStart(3, "later"), toolEnd(4, "later")];
  const view = render(<AgentTimeline timeline={timeline(events)} />); const group = groups()[0]; fireEvent.click(group);
  view.rerender(<AgentTimeline timeline={timeline([toolStart(1, "earlier"), toolEnd(2, "earlier"), ...events])} />);
  expect(groups()[0]).toBe(group); expect(groups()[0].getAttribute("aria-expanded")).toBe("true"); expect(document.querySelectorAll(".activity-action")).toHaveLength(2);
});

it("keeps independent retries and a later standalone run failure after recovery", () => {
  render(<AgentTimeline timeline={timeline([runEvent(1, {kind: "run.started"}), comment(2, "a", "先处理", true), toolStart(3, "a"), toolEnd(4, "a", false), comment(5, "b", "正在重试", true), toolStart(6, "b"), toolEnd(7, "b", false), comment(8, "recovered", "重新检查后继续"), runEvent(9, {kind: "run.failed", error_code: "other", error_message: "独立的执行错误"})])} />);
  openHistory(); expect(groups()).toHaveLength(3); groups().forEach((button) => fireEvent.click(button));
  expect(document.querySelectorAll(".activity-action.error")).toHaveLength(3); expect(screen.getByText("独立的执行错误")).toBeTruthy();
});


it("shows plain elapsed text when a completed run has only its first commentary, final output and visible child entries", () => {
  const events = [runEvent(1, {kind: "run.started"}), comment(2, "intro", "先核对卖点"), comment(3, "final", "最终文案"), runEvent(4, {kind: "run.completed", timestamp: "2026-11-16T00:00:08Z"})];
  const view = render(<AgentTimeline timeline={timeline(events)} taskEntries={[{id: "child", content: <button>文案子任务</button>}]} />);
  expect(screen.getByText("用时 8 秒")).toBeTruthy();
  expect(screen.getByText("先核对卖点")).toBeTruthy();
  expect(screen.getByRole("button", {name: "文案子任务"})).toBeTruthy();
  expect(screen.getAllByText("最终文案")).toHaveLength(1);
  expect(screen.queryByRole("button", {name: /^工作记录：/})).toBeNull();
  expect(document.querySelector(".activity-duration svg")).toBeNull();
  view.rerender(<AgentTimeline timeline={timeline([events[0], events[2], events[3]])} />);
  expect(screen.getByText("用时 8 秒")).toBeTruthy();
  expect(screen.getAllByText("最终文案")).toHaveLength(1);
  expect(screen.queryByRole("button", {name: /^工作记录：/})).toBeNull();
  expect(document.querySelector(".activity-duration svg")).toBeNull();
});

it("keeps a matching completed receipt settled while history is incomplete without reviving its clock or completing unread tools", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-16T08:21:00Z"));
  const events = [runEvent(1, {kind: "run.started"}), toolStart(2, "a")];
  const base = timeline(events);
  const view = render(<AgentTimeline timeline={{...base, loading: true}} outcome="succeeded" outcomeRunId="run_a" />);
  expect(historyButton().textContent).toBe("正在读取历史…");
  expect(document.querySelector(".agent-timeline.settled")).toBeTruthy();
  expect(vi.getTimerCount()).toBe(0);
  openHistory(); fireEvent.click(groups()[0]);
  expect(document.querySelectorAll(".activity-action.active")).toHaveLength(1);
  expect(document.querySelector(".activity-action.done")).toBeNull();
  for (const pending of [{hasMore: true}, {error: "历史读取失败"}]) {
    view.rerender(<AgentTimeline timeline={{...base, ...pending}} outcome="succeeded" outcomeRunId="run_a" />);
    expect(historyButton().textContent).toBe("正在读取历史…");
    expect(vi.getTimerCount()).toBe(0);
  }
  for (const receiptId of ["older_run", undefined]) {
    view.rerender(<AgentTimeline timeline={{...base, loading: true}} outcome="succeeded" outcomeRunId={receiptId} />);
    expect(document.querySelector(".agent-timeline.settled")).toBeNull();
    expect(vi.getTimerCount()).toBe(1);
  }
  view.rerender(<AgentTimeline timeline={{...timeline([...events, runEvent(3, {kind: "run.resumed"})]), loading: true}} outcome="succeeded" outcomeRunId="run_a" />);
  expect(document.querySelector(".agent-timeline.settled")).toBeNull();
  expect(vi.getTimerCount()).toBe(1);
  view.rerender(<AgentTimeline timeline={timeline([...events, runEvent(3, {kind: "run.completed", timestamp: "2026-11-16T00:00:19.200Z"})])} outcome="succeeded" outcomeRunId="run_a" />);
  expect(historyButton().textContent).toBe("用时 19.2 秒");
  expect(vi.getTimerCount()).toBe(0);
});
