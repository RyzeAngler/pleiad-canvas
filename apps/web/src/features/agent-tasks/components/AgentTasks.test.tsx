import { ProjectStreamContext } from "../../../shared/stream/context";
import { createProjectStore } from "../../../shared/stream/project-store";
import { runEvent } from "../../../shared/stream/testing/events";
import { parseProjectEvent } from "../../../shared/stream/contracts";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AgentTaskDetail, AgentTaskPanel, AgentTaskEntry } from "./AgentTasks";
import type { AgentTask } from "../../../shared/api/index";

const task: AgentTask = {
  task_id: "one",
  role: "text",
  project_id: "project_a",
  execution_id: "execution_a",
  title: "核对卖点",
  instructions: "核对卖点来源",
  state: "running",
  revision: 2,
  run_id: "run_a",
  output: null,
  reason: null,
  created_at: "2026-11-11T00:00:00Z",
};
const fetchMock = vi.fn();
const response = (value: unknown) => new Response(JSON.stringify(value));
beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", (url: string, options?: RequestInit) => url.includes("/events/history") ? Promise.resolve(response({ events: [], next_cursor: "history_end", has_more: false })) : fetchMock(url, options));
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("receives SDK output and task status through SSE without polling", async () => {
  const stream = createProjectStore("project_a");
  fetchMock.mockResolvedValue(response({ task, messages: [], can_followup: false, can_interrupt: true }));
  render(<ProjectStreamContext value={stream}><AgentTaskDetail projectId="project_a" taskId="one" /></ProjectStreamContext>);
  await screen.findByText("核对卖点来源");
  act(() => {
    stream.dispatch(runEvent(1, {kind: "run.started"}, "one"));
    stream.dispatch(runEvent(2, {kind: "message.started", message_id: "message_a", role: "assistant"}, "one"));
    stream.dispatch(runEvent(3, {kind: "message.text.delta", message_id: "message_a", delta: "已核对"}, "one"));
  });
  expect(screen.getByText("已核对")).toBeTruthy();
  expect(document.querySelector(".current-response")?.textContent).toBe("已核对");
  act(() => {
    stream.dispatch(runEvent(4, {kind: "message.completed", message: {message_id: "message_a", role: "assistant", content: "最终结果", tool_calls: [], refusal: null}}, "one"));
    stream.dispatch(runEvent(5, {kind: "run.completed"}, "one"));
  });
  act(() => stream.dispatch(parseProjectEvent({source: "task", project_id: "project_a", task_id: "one", detail: {
    task: {...task, revision: 3, state: "succeeded", output: "最终结果"}, messages: [], can_followup: true, can_interrupt: false,
  }})));
  expect(screen.getByText("最终结果")).toBeTruthy();
  expect(screen.getAllByText("最终结果")).toHaveLength(1);
  expect(screen.getByRole("article", {name: "最终回复"})).toBeTruthy();
  vi.useFakeTimers();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/projects/project_a/tasks/one");
});

it("opens completed work at the result, with instructions and prior steps available separately", async () => {
  const stream = createProjectStore("project_a");
  const finished = {...task, state: "succeeded" as const, output: "最终结果"};
  stream.dispatch(runEvent(1, {kind: "run.started"}, "one"));
  stream.dispatch(runEvent(2, {kind: "message.completed", message: {message_id: "earlier", role: "assistant", content: "先检查来源", refusal: null, tool_calls: []}}, "one"));
  stream.dispatch(runEvent(3, {kind: "message.completed", message: {message_id: "final", role: "assistant", content: "最终结果", refusal: null, tool_calls: []}}, "one"));
  stream.dispatch(runEvent(4, {kind: "run.completed"}, "one"));
  fetchMock.mockResolvedValue(response({task: finished, can_followup: true, can_interrupt: false, messages: []}));
  render(<ProjectStreamContext value={stream}><AgentTaskPanel task={finished} onClose={vi.fn()} /></ProjectStreamContext>);
  const body = document.querySelector<HTMLDivElement>(".task-panel-body")!;
  Object.defineProperty(body, "scrollHeight", {value: 1000});
  const output = await screen.findByRole("article", {name: "最终回复"});
  const instructions = screen.getByText("任务说明").closest("details")!;
  const history = screen.getByRole("button", {name: /查看工作记录/});
  expect(output.textContent).toBe(finished.output);
  expect(body.scrollTop).toBe(0);
  expect(output.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  expect(output.compareDocumentPosition(instructions) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  expect(instructions.open).toBe(false);
  fireEvent.click(within(instructions).getByText("任务说明"));
  expect(instructions.open).toBe(true);
  expect(within(instructions).getByText(task.instructions)).toBeTruthy();
  fireEvent.click(history);
  expect(within(screen.getByRole("region", {name: "工作记录明细"})).getByText("先检查来源")).toBeTruthy();
  expect(screen.getAllByText(finished.output)).toHaveLength(1);
});

it("aborts a closed task and ignores its late response", async () => {
  let finish: (value: Response) => void = () => {};
  fetchMock.mockImplementation(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(<AgentTaskDetail projectId="project_a" taskId="one" />);
  const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;
  view.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => {
    finish(response({ task, messages: [], can_followup: false, can_interrupt: false, }));
  });
  expect(screen.queryByText("核对卖点")).toBeNull();
});

it("shows read failures and retries without inventing a completed result", async () => {
  fetchMock.mockRejectedValueOnce(new Error("连接中断"));
  fetchMock.mockResolvedValueOnce(
    response({
      task: {
        ...task,
        state: "failed",
        output: "",
        reason: "provider_failure",
      },
      messages: [], can_followup: false, can_interrupt: false,
    }),
  );
  render(<AgentTaskDetail projectId="project_a" taskId="one" />);
  await screen.findByRole("alert");
  expect(screen.queryByText("结果")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "重新读取" }));
  await waitFor(() =>
    expect(screen.getByText("provider_failure")).toBeTruthy(),
  );
  expect(screen.queryByText("结果")).toBeNull();
});

it("shows the provider timeout and keeps an empty failed output out of results", async () => {
  fetchMock.mockResolvedValueOnce(
    response({
      task: {
        ...task,
        state: "failed",
        output: "",
        reason: "model.request.timed_out",
      },
      messages: [], can_followup: false, can_interrupt: false,
    }),
  );
  render(<AgentTaskDetail projectId="project_a" taskId="one" />);
  expect(await screen.findByText("模型请求超时")).toBeTruthy();
  expect(screen.queryByText("结果")).toBeNull();
});

it("opens the delegated work by task ID and keeps its conversation read only even when controls are available", async () => {
  const onOpen = vi.fn();
  fetchMock.mockResolvedValue(response({task, can_followup: true, can_interrupt: true, messages: [{command_id: "earlier", text: "保留杯身颜色", state: "consumed", step_id: "step_a"}]}));
  render(<><AgentTaskEntry task={task} selected={false} onOpen={onOpen} /><AgentTaskDetail projectId="project_a" taskId="one" /></>);
  fireEvent.click(screen.getByRole("button", {name: "查看子任务 核对卖点 执行中"}));
  expect(onOpen).toHaveBeenCalledWith("one", expect.any(HTMLButtonElement));
  await screen.findByText("核对卖点来源");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", {name: /追加要求|发送追加|停止任务|引用到主对话/})).toBeNull();
  expect(screen.getByText("保留杯身颜色")).toBeTruthy();
  expect(screen.getByText("已被模型读取")).toBeTruthy();
  expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
});

it("keeps a child reader's position during output and follows only after selecting new activity", async () => {
  const stream = createProjectStore("project_a");
  fetchMock.mockResolvedValue(response({task, can_followup: true, can_interrupt: true, messages: []}));
  render(<ProjectStreamContext value={stream}><AgentTaskPanel task={task} onClose={vi.fn()} /></ProjectStreamContext>);
  await screen.findByText("核对卖点来源");
  const scroll = document.querySelector<HTMLDivElement>(".task-panel-body")!;
  Object.defineProperties(scroll, {scrollHeight: {value: 1000, configurable: true}, clientHeight: {value: 300, configurable: true}});
  scroll.scrollTop = 80;
  fireEvent.scroll(scroll);
  act(() => stream.dispatch(runEvent(1, {kind: "message.text.delta", message_id: "partial", delta: "正在核对新资料"}, "one")));
  expect(screen.getByText("正在核对新资料")).toBeTruthy();
  expect(scroll.scrollTop).toBe(80);
  fireEvent.click(screen.getByRole("button", {name: "新动态"}));
  expect(scroll.scrollTop).toBe(1000);
  Object.defineProperty(scroll, "scrollHeight", {value: 1100, configurable: true});
  act(() => stream.dispatch(runEvent(2, {kind: "message.text.delta", message_id: "partial", delta: "，核对完成"}, "one")));
  expect(scroll.scrollTop).toBe(1100);
  expect(screen.queryByRole("button", {name: "新动态"})).toBeNull();
  scroll.scrollTop = 120;
  fireEvent.scroll(scroll);
  act(() => stream.dispatch(parseProjectEvent({source: "task", project_id: "project_a", task_id: "one", detail: {
    task: {...task, revision: 3, state: "succeeded", output: "已完成资料核对"}, messages: [], can_followup: true, can_interrupt: false,
  }})));
  expect(scroll.scrollTop).toBe(120);
  fireEvent.click(screen.getByRole("button", {name: "查看结果"}));
  expect(scroll.scrollTop).toBe(0);
  expect(screen.queryByRole("button", {name: "查看结果"})).toBeNull();
});

it.each([
  ["limit_reached", "该次任务被旧执行限制中断，已完成的内容已保留，可继续完成。"],
  ["context.window.exceeded", "必要上下文仍超出模型窗口，请缩短单次上传内容后继续。"],
  ["context.compaction.failed", "整理上下文时出错，原对话和已完成内容已保留。"],
])("explains the actual failure reason %s using the shared execution labels", async (reason, explanation) => {
  fetchMock.mockResolvedValue(response({ task: { ...task, state: "failed", reason }, messages: [], can_followup: false, can_interrupt: false, }));
  render(<AgentTaskDetail projectId="project_a" taskId="one" />);
  expect(await screen.findByText(explanation)).toBeTruthy();
});
