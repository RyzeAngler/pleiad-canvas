import { runEvent } from "../shared/stream/testing/events";
import { FakeEventSource as Events } from "../shared/stream/testing/fake-event-source";
import { StrictMode } from "react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  act,
  within,
} from "@testing-library/react";
import {
  createMemoryRouter,
  MemoryRouter,
  Route,
  RouterProvider,
  Routes,
} from "react-router-dom";
import { App } from "./App";
import { useProject } from "../features/projects/hooks/useProject";
import { type Snapshot } from "../shared/api/index";
import { draftKey } from "../shared/storage/local";

const stylesheet = readFileSync("src/shared/styles/global.css", "utf8");

function snapshot(id = "project_a", sequence = 1): Snapshot {
  return {
    project: {
      project_id: id,
      main_session_id: `session_${id}`,
      title: id,
      revision: 1,
      chat_sequence: 0,
      archived_at: null,
      created_at: "2026-11-10T00:00:00Z",
    },
    event_sequence: sequence,
    messages: [],
    executions: [],
    asset_versions: [],
    product_revision: null,
  };
}

function publishChanges(value: Snapshot) {
  const entities = [
    ["project", value.project, "project_id"],
    ...value.messages.map((item) => ["message", item, "message_id"]),
    ...value.executions.map((item) => ["execution", item, "execution_id"]),
    ...(value.agent_tasks ?? []).map((item) => ["agent_task", item, "task_id"]),
  ] as [string, Record<string, unknown>, string][];
  entities.forEach(([kind, entity, id], index) => Events.sources.at(-1)?.emit("product.changed", {
    source: "product", project_id: value.project.project_id,
    sequence: value.event_sequence + index, type: `${kind}.updated`, entity_kind: kind,
    entity_id: entity[id], revision: entity.revision ?? 1, entity, project: value.project,
  }));
}

const fetchMock = vi.fn();
function response(value: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(value), { status }));
}

beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
  });
  localStorage.clear();
  Events.sources = [];
  fetchMock.mockReset();
  vi.stubGlobal("EventSource", Events);
  vi.stubGlobal("fetch", (url: string, options?: RequestInit) => url.includes("/events/history") ? response({ events: [], next_cursor: "history_end", has_more: false }) : fetchMock(url, options));
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/capabilities")) return response({ conversation: false });
    if (url.endsWith("/projects"))
      return response({ items: [snapshot().project], next_cursor: null });
    if (url.endsWith("/snapshot")) return response(snapshot());
    return response({ csrf_token: "token" });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("keeps the original return target when the settings navigation is already active", async () => {
  const path = "/admin/models?returnTo=%2Fprojects%2Fproject_a";
  const router = createMemoryRouter(
    [{ path: "/admin/models", element: <App /> }],
    {
      initialEntries: [path],
    },
  );
  render(<RouterProvider router={router} />);
  await waitFor(() =>
    expect(
      screen.getByRole("link", { name: "模型设置" }).getAttribute("href"),
    ).toBe(path),
  );
});

function mount(path = "/projects/project_a") {
  return render(
    <StrictMode>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={<App />} />
          <Route path="/projects/:projectId" element={<App />} />
          <Route
            path="/projects/:projectId/assets/:assetId/versions/:versionId"
            element={<App />}
          />
          <Route
            path="/projects/:projectId/assets/:assetId/compare"
            element={<App />}
          />
        </Routes>
      </MemoryRouter>
    </StrictMode>,
  );
}

describe("Project input", () => {
  it("preserves the project draft through strict effects and refresh", async () => {
    localStorage.setItem(
      draftKey("project_a", "composer"),
      JSON.stringify({ text: "杯子保持原样", attachments: [] }),
    );
    const first = mount();
    await screen.findByLabelText("创作需求");
    expect(
      (screen.getByLabelText("创作需求") as HTMLTextAreaElement).value,
    ).toBe("杯子保持原样");
    first.unmount();
    mount();
    await screen.findByLabelText("创作需求");
    expect(
      (screen.getByLabelText("创作需求") as HTMLTextAreaElement).value,
    ).toBe("杯子保持原样");
  });

  it("does not send while a Chinese IME composition is active", async () => {
    mount();
    const editor = await screen.findByLabelText("创作需求");
    fireEvent.change(editor, { target: { value: "浅色背景" } });
    fireEvent.keyDown(editor, {
      key: "Enter",
      isComposing: true,
      keyCode: 229,
    });
    expect(
      fetchMock.mock.calls.some((call) => call[1]?.method === "POST"),
    ).toBe(false);
    expect((editor as HTMLTextAreaElement).value).toBe("浅色背景");
  });

  it("recovers the original receipt and clears the sent draft after remount", async () => {
    const pending = {
      path: "/projects/project_a/messages",
      body: {
        command_id: "original-command",
        text: "浅色背景",
        attachment_version_ids: [],
      },
    };
    localStorage.setItem(
      draftKey("project_a", "pending"),
      JSON.stringify(pending),
    );
    localStorage.setItem(
      draftKey("project_a", "composer"),
      JSON.stringify({ text: "浅色背景", attachments: [] }),
    );
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith("/commands/original-command"))
        return response({
          command_id: "original-command",
          duplicate: false,
          event_sequence: 2,
          result: { execution_id: "exec_saved" },
        });
      if (url.endsWith("/snapshot")) return response(snapshot());
      if (url.endsWith("/projects"))
        return response({ items: [], next_cursor: null });
      return response({ conversation: false });
    });
    mount();
    fireEvent.click(await screen.findByText("核验原请求"));
    await waitFor(() =>
      expect(localStorage.getItem(draftKey("project_a", "pending"))).toBe(null),
    );
    expect(
      (screen.getByLabelText("创作需求") as HTMLTextAreaElement).value,
    ).toBe("");
    expect(
      fetchMock.mock.calls.some((call) => call[1]?.method === "POST"),
    ).toBe(false);
  });
});

describe("Snapshot lifecycle", () => {
  it("ignores a late response from a project that was left", async () => {
    let finishA: (response: Response) => void = () => {};
    fetchMock.mockImplementation((url: string) =>
      url.includes("project_a")
        ? new Promise<Response>((resolve) => {
            finishA = resolve;
          })
        : response(snapshot("project_b", 3)),
    );
    const hook = renderHook(({ id }) => useProject(id), {
      initialProps: { id: "project_a" },
    });
    hook.rerender({ id: "project_b" });
    await waitFor(() =>
      expect(hook.result.current.snapshot?.project.project_id).toBe(
        "project_b",
      ),
    );
    await act(async () => {
      finishA(new Response(JSON.stringify(snapshot("project_a", 9))));
    });
    expect(hook.result.current.snapshot?.project.project_id).toBe("project_b");
  });

  it("accepts legal sequence gaps and rejects an older snapshot", async () => {
    const hook = renderHook(() => useProject("project_a"));
    await waitFor(() =>
      expect(hook.result.current.snapshot?.event_sequence).toBe(1),
    );
    const reads = fetchMock.mock.calls.length;
    act(() =>
      publishChanges(snapshot("project_a", 10)),
    );
    await waitFor(() =>
      expect(hook.result.current.snapshot?.event_sequence).toBe(10),
    );
    expect(fetchMock).toHaveBeenCalledTimes(reads);
    fetchMock.mockImplementation(() => response(snapshot("project_a", 2)));
    await act(async () => {
      await hook.result.current.reload();
    });
    expect(hook.result.current.snapshot?.event_sequence).toBe(10);
  });
});

it("shows a persistent warning when browser draft storage fails", async () => {
  vi.stubGlobal("localStorage", {
    getItem: () => {
      throw new Error("Storage denied");
    },
    setItem: () => {
      throw new Error("Storage denied");
    },
  });
  mount();
  const editor = await screen.findByLabelText("创作需求");
  fireEvent.change(editor, { target: { value: "保留当前草稿" } });
  expect(
    screen
      .getAllByRole("alert")
      .some((node) => node.textContent?.includes("草稿仅保留在当前页面")),
  ).toBe(true);
  expect((editor as HTMLTextAreaElement).value).toBe("保留当前草稿");
});

it("reuses the persisted creation command after a refresh", async () => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  localStorage.setItem(
    "canvas:create-project",
    JSON.stringify({
      path: "/projects",
      body: { command_id: "original-create", title: "恢复创建" },
    }),
  );
  fetchMock.mockImplementation((url: string, options?: RequestInit) => {
    if (options?.method === "POST")
      return response({
        command_id: "original-create",
        duplicate: true,
        event_sequence: 1,
        result: { project_id: "project_a" },
      });
    if (url.endsWith("/session")) return response({ csrf_token: "token" });
    if (url.endsWith("/snapshot")) return response(snapshot());
    if (url.endsWith("/projects"))
      return response({ items: [], next_cursor: null });
    return response({ conversation: false });
  });
  mount();
  fireEvent.click(await screen.findByText("核验并重试原请求"));
  await waitFor(() =>
    expect(localStorage.getItem("canvas:create-project")).toBe(null),
  );
  const request = fetchMock.mock.calls.find(
    (call) => call[1]?.method === "POST",
  );
  expect(JSON.parse(request?.[1].body as string)).toEqual({
    command_id: "original-create",
    title: "恢复创建",
  });
});

it("keeps a pending command recoverable when its composer draft is malformed", async () => {
  localStorage.setItem(
    draftKey("project_a", "pending"),
    JSON.stringify({
      path: "/projects/project_a/messages",
      body: { command_id: "original-message" },
    }),
  );
  localStorage.setItem(
    draftKey("project_a", "composer"),
    JSON.stringify({ text: 123, attachments: [] }),
  );
  mount();
  expect(await screen.findByText("核验原请求")).toBeTruthy();
  expect(
    (screen.getByLabelText("发送需求") as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain(
    "草稿仅保留在当前页面",
  );
});

describe("Home creation", () => {
  it("resumes an interrupted image-only project without discarding edited home input", async () => {
    localStorage.setItem(
      "canvas:home",
      JSON.stringify({ text: "", projectId: "project_a" }),
    );
    localStorage.setItem(
      draftKey("project_a", "composer"),
      JSON.stringify({ text: "继续整理商品", attachments: [] }),
    );
    mount("/");
    const resume = await screen.findByRole("button", { name: "继续项目" });
    expect(
      (screen.getByLabelText("首页创作需求") as HTMLTextAreaElement).disabled,
    ).toBe(true);
    expect((resume as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(resume);
    expect(
      ((await screen.findByLabelText("创作需求")) as HTMLTextAreaElement).value,
    ).toBe("继续整理商品");
    expect(
      fetchMock.mock.calls.some((call) => call[1]?.method === "POST"),
    ).toBe(false);
  });
  it("fills a task request and keeps the empty home free of development copy", async () => {
    fetchMock.mockImplementation((url: string) =>
      url.endsWith("/projects")
        ? response({ items: [], next_cursor: null })
        : response({ csrf_token: "token" }),
    );
    mount("/");
    const begin = await screen.findByRole("button", { name: "开始创作" });
    expect(screen.queryByLabelText("首页创作需求")).toBeNull();
    expect(fetchMock.mock.calls.some((call) => call[1]?.method === "POST")).toBe(false);
    fireEvent.click(begin);
    fireEvent.click(await screen.findByText("商品文案"));
    expect(
      (screen.getByLabelText("首页创作需求") as HTMLTextAreaElement).value,
    ).toBe("商品文案");
    expect(screen.queryByText("还没有项目")).toBeNull();
    expect(screen.queryByText("开发预览")).toBe(null);
    expect(screen.queryByText("给好商品，一个好画面。")).toBe(null);
  });

  it("starts a new project after handing an unconfigured request to the workspace", async () => {
    let created = 0;
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith("/session")) return response({ csrf_token: "token" });
      if (url.endsWith("/projects") && options?.method === "POST") {
        created += 1;
        return response({
          command_id: JSON.parse(String(options.body)).command_id,
          duplicate: false,
          event_sequence: created,
          result: { project_id: created === 1 ? "project_a" : "project_b" },
        });
      }
      if (url.endsWith("/messages"))
        return response(
          {
            error: { message: "请配置文本模型", code: "model_not_configured" },
          },
          409,
        );
      if (url.endsWith("/projects"))
        return response({ items: [], next_cursor: null });
      if (url.endsWith("/snapshot"))
        return response(
          snapshot(url.includes("project_b") ? "project_b" : "project_a"),
        );
      return response({ conversation: false });
    });
    mount("/");
    fireEvent.click(await screen.findByRole("button", { name: "开始创作" }));
    fireEvent.change(await screen.findByLabelText("首页创作需求"), {
      target: { value: "第一件商品" },
    });
    fireEvent.click(screen.getByRole("button", { name: "开始" }));
    expect(
      ((await screen.findByLabelText("创作需求")) as HTMLTextAreaElement).value,
    ).toBe("第一件商品");
    fireEvent.click(screen.getByLabelText("首页"));
    fireEvent.click(await screen.findByRole("button", { name: "开始创作" }));
    fireEvent.change(await screen.findByLabelText("首页创作需求"), {
      target: { value: "第二件商品" },
    });
    fireEvent.click(screen.getByRole("button", { name: "开始" }));
    await waitFor(() => expect(created).toBe(2));
    expect(
      ((await screen.findByLabelText("创作需求")) as HTMLTextAreaElement).value,
    ).toBe("第二件商品");
    const requests = fetchMock.mock.calls.filter(
      (call) => call[0].endsWith("/projects") && call[1]?.method === "POST",
    );
    expect(requests.map((call) => JSON.parse(call[1].body).title)).toEqual([
      "第一件商品",
      "第二件商品",
    ]);
  });

  it("carries the request and original pending identity when browser storage is denied", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    });
    let messageCommand = "";
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith("/session")) return response({ csrf_token: "token" });
      if (url.endsWith("/projects") && options?.method === "POST")
        return response({
          command_id: JSON.parse(String(options.body)).command_id,
          duplicate: false,
          event_sequence: 1,
          result: { project_id: "project_a" },
        });
      if (url.endsWith("/messages")) {
        messageCommand = JSON.parse(String(options?.body)).command_id;
        return Promise.reject(new TypeError("connection lost"));
      }
      if (url.includes("/commands/"))
        return response({
          command_id: messageCommand,
          duplicate: false,
          event_sequence: 2,
          result: { execution_id: "execution_a" },
        });
      if (url.endsWith("/snapshot")) return response(snapshot());
      if (url.endsWith("/projects"))
        return response({ items: [], next_cursor: null });
      return response({ conversation: false });
    });
    mount("/");
    fireEvent.click(await screen.findByRole("button", { name: "开始创作" }));
    fireEvent.change(await screen.findByLabelText("首页创作需求"), {
      target: { value: "保留请求" },
    });
    fireEvent.click(screen.getByRole("button", { name: "开始" }));
    const editor = await screen.findByLabelText("创作需求");
    expect((editor as HTMLTextAreaElement).value).toBe("保留请求");
    expect(await screen.findByText("核验原请求")).toBeTruthy();
    fireEvent.click(screen.getByText("核验原请求"));
    await waitFor(() =>
      expect(
        (screen.getByLabelText("创作需求") as HTMLTextAreaElement).value,
      ).toBe(""),
    );
    expect(
      fetchMock.mock.calls.some((call) =>
        call[0].endsWith(`/commands/${messageCommand}`),
      ),
    ).toBe(true);
  });
});

it("resumes only a confirmed pre-SDK blocked execution with its exact revision", async () => {
  const current = snapshot();
  current.executions = [
    {
      execution_id: "execution_waiting",
      project_id: "project_a",
      kind: "conversation",
      state: "blocked",
      revision: 3,
      message_id: "message_waiting",
      input_snapshot: {},
      invocation_id: "invocation_waiting",
      reason: "model_not_configured",
    },
  ];
  fetchMock.mockImplementation((url: string, options?: RequestInit) => {
    if (url.endsWith("/resumptions"))
      return response({
        command_id: JSON.parse(String(options?.body)).command_id,
        duplicate: false,
        event_sequence: 2,
        result: { execution_id: "execution_waiting" },
      });
    if (url.endsWith("/snapshot")) return response(current);
    if (url.endsWith("/projects"))
      return response({ items: [current.project], next_cursor: null });
    if (url.endsWith("/session")) return response({ csrf_token: "token" });
    return response({ conversation: false });
  });
  mount();
  fireEvent.click(await screen.findByRole("button", { name: "继续执行" }));
  await waitFor(() =>
    expect(
      fetchMock.mock.calls.some((call) =>
        call[0].endsWith("/executions/execution_waiting/resumptions"),
      ),
    ).toBe(true),
  );
  const request = fetchMock.mock.calls.find((call) =>
    call[0].endsWith("/resumptions"),
  );
  expect(JSON.parse(request?.[1].body)).toMatchObject({ expected_revision: 3 });
  expect(typeof JSON.parse(request?.[1].body).command_id).toBe("string");
});

it.each(["invocation_outcome_unknown", "sdk_outcome_unknown_manual_reconciliation_required"])("keeps accepted invocation outcome %s unknown until reconciliation", async (reason) => {
  const current = snapshot();
  current.executions = [
    {
      execution_id: "execution_unknown",
      project_id: "project_a",
      kind: "conversation",
      state: "blocked",
      revision: 4,
      message_id: "message_unknown",
      input_snapshot: {},
      invocation_id: "invocation_unknown",
      reason,
    },
  ];
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/snapshot")) return response(current);
    if (url.endsWith("/projects"))
      return response({ items: [current.project], next_cursor: null });
    return response({ conversation: false });
  });
  mount();
  expect(await screen.findByText("上次调用的结果待核实")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "继续执行" })).toBe(null);
});

it("retains a command identity after a server error whose commit is uncertain", async () => {
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/snapshot")) return response(snapshot());
    if (url.endsWith("/projects"))
      return response({ items: [], next_cursor: null });
    if (url.endsWith("/session")) return response({ csrf_token: "token" });
    if (url.endsWith("/messages"))
      return response(
        { error: { message: "服务暂时不可用", code: "server_unavailable" } },
        503,
      );
    return response({ conversation: true });
  });
  mount();
  fireEvent.change(await screen.findByLabelText("创作需求"), {
    target: { value: "保持原请求" },
  });
  fireEvent.click(screen.getByLabelText("发送需求"));
  expect(await screen.findByText("核验原请求")).toBeTruthy();
  const saved = JSON.parse(
    localStorage.getItem(draftKey("project_a", "pending"))!,
  );
  const submitted = fetchMock.mock.calls.find((call) =>
    call[0].endsWith("/messages"),
  );
  expect(saved.body.command_id).toBe(
    JSON.parse(submitted?.[1].body).command_id,
  );
  expect((screen.getByLabelText("创作需求") as HTMLTextAreaElement).value).toBe(
    "保持原请求",
  );
});

function delegatedSnapshot(): Snapshot {
  const value = snapshot();
  value.messages = [
    {
      message_id: "message_a",
      project_id: "project_a",
      chat_sequence: 1,
      role: "user",
      text: "整理上新方案",
      attachment_version_ids: [],
      execution_id: "execution_a",
      created_at: "2026-11-11T00:00:00Z",
    },
  ];
  value.agent_tasks = [
    {
      task_id: "child_a",
      role: "text",
      project_id: "project_a",
      execution_id: "execution_a",
      title: "商品文案",
      instructions: "依据资料写商品文案",
      state: "succeeded",
      revision: 3,
      run_id: "run_a",
      output: "杯子上新文案",
      reason: null,
      created_at: "2026-11-11T00:00:00Z",
    },
  ];
  return value;
}

async function openWorkHistory() {
  const toggle = await screen.findByRole("button", { name: /查看工作记录/ });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle);
  const records = await screen.findByRole("region", { name: "工作记录明细" });
  expect(toggle.getAttribute("aria-controls")).toBe(records.id);
  return records;
}

it("opens child details without losing the main draft", async () => {
  const value = delegatedSnapshot();
  fetchMock.mockImplementation((url: string) => {
    if (url.includes("/tasks/child_a"))
      return response({
        task: value.agent_tasks![0],
        messages: [], can_followup: false, can_interrupt: false,
      });
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects"))
      return response({ items: [value.project], next_cursor: null });
    return response({ conversation: true });
  });
  const first = mount();
  const editor = await screen.findByLabelText("创作需求");
  const scroll = document.querySelector<HTMLDivElement>(".conversation-scroll")!;
  scroll.scrollTop = 87;
  fireEvent.change(editor, {
    target: { value: "下一步调整背景" },
  });
  const message = screen.getByRole("article", { name: "用户消息" });
  expect(within(message).queryByText("你")).toBeNull();
  expect(within(message).getByText("整理上新方案")).toBeTruthy();
  expect(screen.queryByRole("button", {name: /查看子任务/})).toBeNull();
  const records = await openWorkHistory();
  const trigger = within(records).getByRole("button", { name: "查看子任务 商品文案 已完成" });
  trigger.focus();
  fireEvent.click(trigger);
  const panel = await screen.findByRole("dialog", { name: "商品文案" });
  expect(panel.getAttribute("aria-modal")).toBe("false");
  expect(panel.closest(".conversation-scroll")).toBeNull();
  expect(panel.parentElement).toBe(scroll.parentElement);
  expect(panel.parentElement?.contains(editor)).toBe(false);
  expect(panel.querySelector(".task-panel-body .task-detail")).toBeTruthy();
  expect(document.body.style.overflow).toBe("");
  expect(await screen.findByLabelText("子智能体详情")).toBeTruthy();
  const instructions = await within(panel).findByText("任务说明");
  expect(instructions.closest("details")!.open).toBe(false);
  fireEvent.click(instructions);
  expect(instructions.closest("details")!.open).toBe(true);
  expect(within(panel).getByText("依据资料写商品文案")).toBeTruthy();
  expect(
    within(screen.getByLabelText("子智能体详情")).getByText("杯子上新文案"),
  ).toBeTruthy();
  fireEvent.click(trigger);
  expect(screen.getByRole("dialog", { name: "商品文案" })).toBe(panel);
  fireEvent.click(screen.getByRole("button", { name: "关闭子任务详情" }));
  expect(screen.queryByLabelText("子智能体详情")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(screen.getByLabelText("创作需求")).toBe(editor);
  expect((editor as HTMLTextAreaElement).value).toBe("下一步调整背景");
  expect(scroll.scrollTop).toBe(87);
  first.unmount();
  mount("/projects/project_a?task=child_a");
  expect(await screen.findByRole("article", {name: "最终回复"})).toBeTruthy();
  expect((screen.getByLabelText("创作需求") as HTMLTextAreaElement).value).toBe(
    "下一步调整背景",
  );
  fireEvent.click(screen.getByRole("button", { name: "关闭子任务详情" }));
  expect(document.activeElement).toBe(screen.getByLabelText("创作需求"));
});

it("shows a failed delivery ahead of completed delegated work when the parent snapshot still says running", async () => {
  const value = delegatedSnapshot();
  value.executions = [{
    execution_id: "execution_a", project_id: "project_a", kind: "conversation",
    state: "running", revision: 3, message_id: "message_a", invocation_id: "invocation_a",
    input_snapshot: {}, reason: null, run_id: null,
  }];
  value.asset_versions = [{
    ...withReference().asset_versions[0], asset_version_id: "generated_a", role: "generated",
    provenance: {execution_id: "execution_a"},
  }];
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects")) return response({ items: [value.project], next_cursor: null });
    if (url.endsWith("/tasks/child_a")) return response({task: value.agent_tasks![0], messages: [], can_followup: false, can_interrupt: false});
    return response({conversation: true});
  });
  mount();
  await screen.findByLabelText("创作需求");
  act(() => {
    const stream = Events.sources.at(-1)!;
    stream.emit("run.event", runEvent(1, {kind: "run.started"}));
    stream.emit("run.event", runEvent(2, {kind: "run.paused", interruption_ids: ["approval"]}));
    stream.emit("run.event", runEvent(3, {kind: "run.resumed"}));
    stream.emit("run.event", runEvent(4, {kind: "run.failed", error_code: "model.request.timed_out", error_message: "Timed out"}));
  });
  const outcome = await screen.findByText("作品集未能交付");
  const history = screen.getByRole("button", {name: /查看工作记录/});
  expect(outcome.compareDocumentPosition(history) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  expect(screen.getByText(/模型请求超时/)).toBeTruthy();
  expect(screen.queryByRole("button", {name: /查看子任务/})).toBeNull();
  const records = await openWorkHistory();
  fireEvent.click(within(records).getByRole("button", {name: "查看子任务 商品文案 已完成"}));
  const panel = await screen.findByRole("dialog", {name: "商品文案"});
  expect(await within(panel).findByText("杯子上新文案")).toBeTruthy();
});

it("switches task panels and restores URL history without moving the main conversation", async () => {
  const value = delegatedSnapshot();
  value.agent_tasks!.push({
    ...value.agent_tasks![0],
    task_id: "child_b",
    title: "商品卖点",
    instructions: "核对商品卖点来源",
    output: "已核对容量与材质",
  });
  fetchMock.mockImplementation((url: string) => {
    const task = value.agent_tasks!.find((item) => url.endsWith(`/tasks/${item.task_id}`));
    if (task) return response({ task, messages: [], can_followup: false, can_interrupt: false, });
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects")) return response({ items: [value.project], next_cursor: null });
    return response({ conversation: true });
  });
  const router = createMemoryRouter(
    [{ path: "/projects/:projectId", element: <App /> }],
    { initialEntries: ["/projects/project_a?view=compact"] },
  );
  render(<RouterProvider router={router} />);
  const editor = await screen.findByLabelText("创作需求");
  const scroll = document.querySelector<HTMLDivElement>(".conversation-scroll")!;
  scroll.scrollTop = 123;
  fireEvent.change(editor, { target: { value: "保留主对话草稿" } });
  const records = await openWorkHistory();
  const first = within(records).getByRole("button", { name: "查看子任务 商品文案 已完成" });
  const second = within(records).getByRole("button", { name: "查看子任务 商品卖点 已完成" });
  expect(within(records).getAllByRole("button", {name: /查看子任务/})).toEqual([first, second]);
  expect(within(records).queryByText("2 项任务")).toBeNull();
  fireEvent.click(first);
  await screen.findByText("杯子上新文案");
  const panel = screen.getByRole("dialog", { name: "商品文案" });
  expect(screen.queryByText("主智能体")).toBeNull();
  expect(screen.queryByText("子智能体")).toBeNull();
  const firstBody = panel.querySelector<HTMLDivElement>(".task-panel-body")!;
  firstBody.scrollTop = 350;
  fireEvent.click(first);
  expect(router.state.location.search).toBe("?view=compact&task=child_a");
  fireEvent.click(second);
  expect(await screen.findByRole("dialog", { name: "商品卖点" })).toBe(panel);
  const secondBody = panel.querySelector<HTMLDivElement>(".task-panel-body")!;
  expect(secondBody).not.toBe(firstBody);
  expect(secondBody.scrollTop).toBe(0);
  await screen.findByText("已核对容量与材质");
  expect(within(panel).queryByText("杯子上新文案")).toBeNull();
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(router.state.location.search).toBe("?view=compact&task=child_b");
  secondBody.scrollTop = 220;
  editor.focus();
  value.agent_tasks![1].state = "failed";
  value.event_sequence = 2;
  act(() => publishChanges(value));
  await within(panel.querySelector("header")!).findByText("失败");
  expect(panel.querySelector(".task-panel-body")).toBe(secondBody);
  expect(secondBody.scrollTop).toBe(220);
  expect(document.activeElement).toBe(editor);
  await act(async () => router.navigate(-1));
  await screen.findByRole("dialog", { name: "商品文案" });
  await act(async () => router.navigate(-1));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(router.state.location.search).toBe("?view=compact");
  expect(document.activeElement).toBe(second);
  expect(screen.getByLabelText("创作需求")).toBe(editor);
  expect((editor as HTMLTextAreaElement).value).toBe("保留主对话草稿");
  expect(scroll.scrollTop).toBe(123);
});

it("dismisses task details with Escape while preserving text entry and higher dialogs", async () => {
  const value = delegatedSnapshot();
  fetchMock.mockImplementation((url: string) => {
    if (url.includes("/tasks/child_a")) return response({ task: value.agent_tasks![0], messages: [], can_followup: false, can_interrupt: false, });
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects")) return response({ items: [value.project], next_cursor: null });
    return response({ conversation: true });
  });
  mount();
  const editor = await screen.findByLabelText("创作需求");
  await openWorkHistory();
  const trigger = screen.getByRole("button", { name: "查看子任务 商品文案 已完成" });
  fireEvent.click(trigger);
  const panel = await screen.findByRole("dialog", { name: "商品文案" });
  const close = within(panel).getByRole("button", { name: "关闭子任务详情" });
  editor.focus();
  fireEvent.change(editor, { target: { value: "浮层打开时仍可输入" } });
  fireEvent.keyDown(editor, { key: "Escape" });
  close.focus();
  fireEvent.keyDown(close, { key: "Escape", isComposing: true });
  fireEvent.keyDown(close, { key: "Escape", keyCode: 229 });
  const modal = document.createElement("dialog");
  modal.open = true;
  document.body.append(modal);
  fireEvent.keyDown(close, { key: "Escape" });
  modal.remove();
  expect(screen.getByRole("dialog", { name: "商品文案" })).toBe(panel);
  fireEvent.keyDown(close, { key: "Escape" });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect((editor as HTMLTextAreaElement).value).toBe("浮层打开时仍可输入");
});

it("reviews a completed child result in a read only conversation without changing the main composer", async () => {
  const value = delegatedSnapshot();
  fetchMock.mockImplementation((url: string) => {
    if (url.includes("/tasks/child_a")) return response({ task: value.agent_tasks![0], messages: [], can_followup: false, can_interrupt: false, });
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects"))
      return response({ items: [value.project], next_cursor: null });
    return response({ conversation: true });
  });
  mount();
  const workspace = await screen.findByRole("main", { name: "项目主会话" });
  expect(within(workspace).queryByRole("button", { name: "查看" })).toBeNull();
  expect(within(workspace).queryByRole("button", { name: /复制 商品文案/ })).toBeNull();
  await openWorkHistory();
  fireEvent.click(screen.getByRole("button", { name: "查看子任务 商品文案 已完成" }));
  expect(await within(workspace).findByText("杯子上新文案")).toBeTruthy();
  expect(screen.queryByLabelText("工作区视图")).toBeNull();
  const panel = screen.getByRole("dialog", {name: "商品文案"});
  expect(within(panel).queryByRole("textbox")).toBeNull();
  expect(within(panel).queryByRole("button", {name: /引用到主对话|停止任务|追加要求/})).toBeNull();
  const history = within(workspace).getByRole("button", {name: /查看工作记录/});
  fireEvent.click(history);
  expect(history.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(within(panel).getByRole("button", {name: "关闭子任务详情"}));
  expect(screen.queryByRole("dialog", {name: "商品文案"})).toBeNull();
  expect(document.activeElement).toBe(history);
  expect((screen.getByLabelText("创作需求") as HTMLTextAreaElement).value).toBe("");
  expect(fetchMock.mock.calls.some((call) => call[1]?.method === "POST")).toBe(
    false,
  );
});

it("adds completed background work to collapsed history without interrupting the main draft", async () => {
  let value = snapshot();
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects"))
      return response({ items: [value.project], next_cursor: null });
    return response({ conversation: true });
  });
  mount();
  const composer = await screen.findByLabelText("创作需求");
  fireEvent.change(composer, { target: { value: "我正在补充需求" } });
  composer.focus();
  const workspace = screen.getByRole("main", { name: "项目主会话" });
  expect(within(workspace).queryByText("杯子上新文案")).toBeNull();
  value = { ...delegatedSnapshot(), event_sequence: 2 };
  act(() =>
    publishChanges(value),
  );
  await within(workspace).findByRole("button", { name: /查看工作记录/ });
  expect(within(workspace).queryByRole("button", {name: /查看子任务/})).toBeNull();
  expect((composer as HTMLTextAreaElement).value).toBe("我正在补充需求");
  expect(document.activeElement).toBe(composer);
  const records = await openWorkHistory();
  expect(within(records).getByRole("button", { name: "查看子任务 商品文案 已完成" })).toBeTruthy();
  expect(within(workspace).queryByText("杯子上新文案")).toBeNull();
});

it("keeps the composer and inline deliverables in the same conversation", async () => {
  mount();
  const conversation = await screen.findByRole("main", { name: "项目主会话" });
  expect(within(conversation).getByLabelText("创作需求")).toBeTruthy();
  expect(screen.queryByRole("main", { name: "结果工作区" })).toBeNull();
});

function withReference(): Snapshot {
  const value = snapshot();
  value.asset_versions = [
    {
      asset_version_id: "version_a",
      asset_id: "asset_a",
      project_id: "project_a",
      parent_version_id: "original_a",
      content_hash: "a".repeat(64),
      mime: "image/png",
      width: 200,
      height: 100,
      role: "normalized_reference",
      availability: "ready",
      provenance: {},
    },
  ];
  return value;
}

it.each(["queued", "running", "failed", "succeeded"] as const)(
  "keeps sent references read-only without image deliverables when the run is %s",
  async (state) => {
    const value = delegatedSnapshot();
    value.agent_tasks = [];
    value.asset_versions = withReference().asset_versions;
    value.messages[0].attachment_version_ids = ["version_a"];
    value.executions = [{
      execution_id: "execution_a", project_id: "project_a", kind: "conversation",
      state, revision: 1, message_id: "message_a", invocation_id: "invocation_a",
      input_snapshot: {}, reason: null,
    }];
    fetchMock.mockImplementation((url: string) => {
      if (url.endsWith("/snapshot")) return response(value);
      if (url.endsWith("/projects")) return response({ items: [value.project], next_cursor: null });
      return response({ conversation: true });
    });
    mount();
    if (state === "failed") {
      await screen.findByText("本轮执行失败");
      expect(screen.queryByText("作品集未能交付")).toBeNull();
    }
    fireEvent.click(await screen.findByRole("link", { name: "查看消息引用的商品图" }));
    const preview = await screen.findByRole("dialog", { name: "参考图" });
    expect(within(preview).getByAltText("上传的参考图")).toBeTruthy();
    expect(screen.queryByText("V1")).toBeNull();
    expect(screen.queryByAltText("编辑中的商品图")).toBeNull();
    expect(screen.queryByRole("button", { name: /打包下载|批注|选用|对比/ })).toBeNull();
    fireEvent.click(within(preview).getByRole("button", { name: "引用到对话" }));
    expect(await screen.findByAltText("待发送附件")).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: "参考图" })).toBeNull();
    expect(fetchMock.mock.calls.some((call) => call[1]?.method === "POST")).toBe(false);
  },
);

it("numbers only generated works, deduplicates references in comparison, and keeps reused work in its original turn", async () => {
  const value = delegatedSnapshot();
  value.agent_tasks = [];
  const reference = withReference().asset_versions[0];
  value.asset_versions = [
    { ...reference, asset_version_id: "original_a", parent_version_id: null, role: "reference" },
    reference,
    { ...reference, asset_version_id: "output_a", role: "generated", parent_version_id: "version_a",
      provenance: { execution_id: "execution_a" } },
    { ...reference, asset_version_id: "output_b", role: "generated", parent_version_id: "output_a",
      provenance: { execution_id: "execution_b" } },
  ];
  value.messages[0].attachment_version_ids = ["version_a"];
  value.messages.push({ ...value.messages[0], message_id: "message_b", chat_sequence: 2,
    execution_id: "execution_b", text: "继续修改", attachment_version_ids: ["output_a"] });
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects")) return response({ items: [value.project], next_cursor: null });
    return response({ conversation: true });
  });
  mount("/projects/project_a/assets/asset_a/versions/output_a");
  expect(await screen.findByText("V1")).toBeTruthy();
  expect(screen.getByText("V2")).toBeTruthy();
  expect(screen.queryByText("V3")).toBeNull();
  const turns = screen.getAllByRole("region", { name: "对话轮次" });
  expect(within(turns[0]).getAllByAltText("编辑中的商品图")).toHaveLength(1);
  expect(within(turns[1]).getAllByAltText("编辑中的商品图")).toHaveLength(1);
  expect(within(turns[1]).queryByText("V1")).toBeNull();
  fireEvent.click(within(turns[0]).getByRole("button", { name: "对比" }));
  const options = within(screen.getByLabelText("比较图片")).getAllByRole("option");
  expect(options.map((option) => option.textContent)).toEqual(["参考图 · 200 × 100", "V2 · 200 × 100"]);
});

it.each(["picker", "drop", "paste"])(
  "uploads a chat attachment through %s and sends its exact version",
  async (entry) => {
    let value = snapshot();
    let sent: Record<string, unknown> | undefined;
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith("/session")) return response({ csrf_token: "token" });
      if (url.endsWith("/projects"))
        return response({ items: [value.project], next_cursor: null });
      if (url.endsWith("/snapshot")) return response(value);
      if (url.endsWith("/uploads")) {
        const form = options?.body as FormData;
        expect(form.get("role")).toBe("reference");
        expect((form.get("file") as File).name).toBe("cup.png");
        expect(
          (options?.headers as Record<string, string>)["X-Canvas-CSRF"],
        ).toBe("token");
        value = withReference();
        return response({
          command_id: form.get("command_id"),
          duplicate: false,
          event_sequence: 2,
          result: { asset_version: value.asset_versions[0] },
        });
      }
      if (url.endsWith("/messages")) {
        sent = JSON.parse(options?.body as string);
        return response({
          command_id: sent!.command_id,
          duplicate: false,
          event_sequence: 3,
          result: {},
        });
      }
      return response({ conversation: true });
    });
    mount();
    const composer = await screen.findByLabelText("创作需求");
    const workspace = screen.getByRole("main", { name: "项目主会话" });
    expect(within(workspace).queryByAltText("编辑中的商品图")).toBeNull();
    const file = new File(["image"], "cup.png", { type: "image/png" });
    if (entry === "picker") {
      const picker = screen.getByLabelText("选择商品图片");
      const open = vi.spyOn(picker, "click");
      fireEvent.click(screen.getByRole("button", { name: "添加商品图片" }));
      expect(open).toHaveBeenCalledOnce();
      fireEvent.change(picker, { target: { files: [file] } });
    } else if (entry === "drop") {
      fireEvent.drop(composer, { dataTransfer: { files: [file] } });
    } else {
      fireEvent.paste(composer, { clipboardData: { files: [file] } });
    }
    expect(await screen.findByAltText("待发送附件")).toBeTruthy();
    expect(within(workspace).queryByAltText("编辑中的商品图")).toBeNull();
    expect(screen.queryByText("V1")).toBeNull();
    expect(screen.queryByRole("button", { name: "批注" })).toBeNull();
    expect(screen.queryByRole("button", { name: /打包/ })).toBeNull();
    expect(
      within(workspace).queryByRole("button", { name: /上传|添加图片/ }),
    ).toBeNull();
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "发送需求" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: "发送需求" }));
    await waitFor(() =>
      expect(sent?.attachment_version_ids).toEqual(["version_a"]),
    );
    expect(
      fetchMock.mock.calls.filter((call) =>
        String(call[0]).endsWith("/uploads"),
      ),
    ).toHaveLength(1);
  },
);

it("keeps image review open when a background result arrives and shows results on return", async () => {
  let value = withReference();
  fetchMock.mockImplementation((url: string) => {
    if (url.includes("/tasks/child_a")) return response({ task: value.agent_tasks![0], messages: [], can_followup: false, can_interrupt: false, });
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects"))
      return response({ items: [value.project], next_cursor: null });
    return response({ conversation: true });
  });
  mount("/projects/project_a/assets/asset_a/versions/version_a");
  expect(await screen.findByAltText("上传的参考图")).toBeTruthy();
  value = {
    ...delegatedSnapshot(),
    asset_versions: value.asset_versions,
    event_sequence: 2,
  };
  act(() =>
    publishChanges(value),
  );
  await screen.findByText("整理上新方案");
  expect(screen.getByAltText("上传的参考图")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "批注" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "关闭参考图预览" }));
  const workspace = await screen.findByRole("main", { name: "项目主会话" });
  expect(within(workspace).queryByRole("button", { name: "查看" })).toBeNull();
  expect(within(workspace).queryByRole("button", { name: /复制 商品文案/ })).toBeNull();
  await openWorkHistory();
  fireEvent.click(screen.getByRole("button", { name: "查看子任务 商品文案 已完成" }));
  expect(await within(workspace).findByText("杯子上新文案")).toBeTruthy();
});

it("shows chat upload errors beside the composer and preserves its draft", async () => {
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/session")) return response({ csrf_token: "token" });
    if (url.endsWith("/projects"))
      return response({ items: [snapshot().project], next_cursor: null });
    if (url.endsWith("/snapshot")) return response(snapshot());
    if (url.endsWith("/uploads"))
      return response(
        { error: { code: "invalid_image", message: "图片无法读取" } },
        422,
      );
    return response({ conversation: true });
  });
  mount();
  const composer = await screen.findByLabelText("创作需求");
  fireEvent.change(composer, { target: { value: "这段需求需要保留" } });
  fireEvent.drop(composer, {
    dataTransfer: {
      files: [new File(["bad"], "cup.png", { type: "image/png" })],
    },
  });
  const form = composer.closest("form")!;
  expect(await within(form).findByRole("status")).toHaveProperty(
    "textContent",
    "cup.png 上传失败。图片无法读取",
  );
  expect((composer as HTMLTextAreaElement).value).toBe("这段需求需要保留");
  expect(screen.queryByAltText("待发送附件")).toBeNull();
});


it("stops a running main execution, preserves the next draft, and re-enables sending after settlement", async () => {
  const value = delegatedSnapshot();
  value.agent_tasks = [];
  value.executions = [{
    execution_id: "execution_a", project_id: "project_a", kind: "conversation",
    state: "running", revision: 1, message_id: "message_a", invocation_id: "invocation_a",
    input_snapshot: {}, reason: null,
  }];
  fetchMock.mockImplementation((url: string, options?: RequestInit) => {
    if (url.endsWith("/session")) return response({ csrf_token: "token" });
    if (url.endsWith("/cancellations")) {
      value.executions[0].state = "cancelling";
      return response({ command_id: JSON.parse(String(options?.body)).command_id, duplicate: false, event_sequence: 2, result: {} });
    }
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects")) return response({ items: [value.project], next_cursor: null });
    return response({ conversation: true });
  });
  mount();
  const stop = await screen.findByRole("button", { name: "停止生成" });
  expect(stop.querySelector('svg[fill="currentColor"] path')).toBeTruthy();
  const style = document.createElement("style");
  style.textContent = stylesheet.match(/\.send\.stop\s*\{[^}]+\}/)?.[0] ?? "";
  expect(style.textContent).toContain("background: #0f172a");
  document.head.append(style);
  expect(getComputedStyle(stop).backgroundColor).toBe("rgb(15, 23, 42)");
  expect(getComputedStyle(stop).color).toBe("rgb(255, 255, 255)");
  style.remove();
  const editor = screen.getByLabelText("创作需求");
  fireEvent.change(editor, { target: { value: "接下来改成白色背景" } });
  fireEvent.keyDown(editor, { key: "Enter" });
  expect(fetchMock.mock.calls.some((call) => call[1]?.method === "POST")).toBe(false);
  fireEvent.click(stop);
  await waitFor(() => expect((screen.getByRole("button", { name: "正在停止" }) as HTMLButtonElement).disabled).toBe(true));
  const requests = fetchMock.mock.calls.filter((call) => call[1]?.method === "POST");
  expect(requests).toHaveLength(1);
  expect(requests[0][0]).toBe("/api/v1/projects/project_a/executions/execution_a/cancellations");
  expect((editor as HTMLTextAreaElement).value).toBe("接下来改成白色背景");
  value.executions[0].state = "cancelled";
  value.executions[0].reason = "user_cancelled";
  value.event_sequence = 3;
  act(() => publishChanges(value));
  expect(await screen.findByText("已停止")).toBeTruthy();
  expect((screen.getByRole("button", { name: "发送需求" }) as HTMLButtonElement).disabled).toBe(false);
  expect(screen.queryByText("user_cancelled")).toBeNull();
});

it("keeps uploaded references only in the draft or sent message, without a separate tray", async () => {
  const value = withReference();
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects")) return response({ items: [value.project], next_cursor: null });
    return response({ conversation: true });
  });
  mount();
  await screen.findByLabelText("创作需求");
  expect(screen.queryByRole("region", { name: "已上传的参考图" })).toBeNull();
  expect(screen.queryByRole("link", { name: "预览参考图 1" })).toBeNull();
});

it("streams SDK messages in the main conversation and keeps the current draft focused", async () => {
  const value = delegatedSnapshot();
  value.agent_tasks = [];
  value.messages = value.messages.filter((message) => message.role === "user");
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects")) return response({items: [value.project], next_cursor: null});
    return response({conversation: true});
  });
  const view = mount();
  const editor = await screen.findByLabelText("创作需求") as HTMLTextAreaElement;
  fireEvent.change(editor, {target: {value: "下一轮草稿"}});
  editor.focus();
  const reads = fetchMock.mock.calls.length;
  const source = Events.sources.at(-1)!;
  act(() => {
    source.emit("run.event", runEvent(1, {kind: "message.started", message_id: "response_a", role: "assistant"}));
    source.emit("run.event", runEvent(2, {kind: "message.text.delta", message_id: "response_a", delta: "正在核对资料"}));
  });
  expect(screen.getByText("正在核对资料")).toBeTruthy();
  expect(editor.value).toBe("下一轮草稿");
  expect(document.activeElement).toBe(editor);
  expect(fetchMock).toHaveBeenCalledTimes(reads);
  act(() => {
    source.emit("run.event", runEvent(2, {kind: "message.text.delta", message_id: "response_a", delta: "正在核对资料"}));
    source.emit("run.event", runEvent(3, {kind: "message.completed", message: {role: "assistant", message_id: "response_a", content: "资料已核对"}}));
  });
  expect(screen.getByText("资料已核对")).toBeTruthy();
  expect(screen.queryByText("正在核对资料")).toBeNull();
  act(() => { source.onerror?.(); source.onopen?.(); });
  expect(fetchMock).toHaveBeenCalledTimes(reads);
  view.unmount();
  expect(source.close).toHaveBeenCalledOnce();
});

it("does not mark the main conversation unread when only a child streams", async () => {
  const value = delegatedSnapshot();
  value.agent_tasks![0].state = "running";
  value.agent_tasks![0].output = null;
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects")) return response({items: [value.project], next_cursor: null});
    return response({conversation: true});
  });
  mount();
  await screen.findByLabelText("创作需求");
  const scroll = document.querySelector<HTMLDivElement>(".conversation-scroll")!;
  Object.defineProperty(scroll, "scrollHeight", {value: 1000});
  Object.defineProperty(scroll, "clientHeight", {value: 300});
  scroll.scrollTop = 100;
  fireEvent.scroll(scroll);
  act(() => Events.sources.at(-1)?.emit("run.event", runEvent(1, {kind: "message.text.delta", message_id: "child_message", delta: "子任务正在输出"}, "child_a")));
  expect(scroll.scrollTop).toBe(100);
  expect(screen.queryByRole("button", {name: "新消息"})).toBeNull();
  act(() => Events.sources.at(-1)?.emit("run.event", runEvent(1, {kind: "message.text.delta", message_id: "main_message", delta: "主会话更新"})));
  expect(screen.getByRole("button", {name: "新消息"})).toBeTruthy();
});

it("suspends the selected child window for a reference preview and restores its read position and composer draft", async () => {
  const value = {...delegatedSnapshot(), asset_versions: withReference().asset_versions};
  value.messages[0].attachment_version_ids = ["version_a"];
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/tasks/child_a")) return response({task: value.agent_tasks![0], messages: [], can_followup: false, can_interrupt: false});
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/projects")) return response({items: [value.project], next_cursor: null});
    return response({conversation: true});
  });
  const router = createMemoryRouter([{path: "/projects/:projectId", element: <App />}, {path: "/projects/:projectId/assets/:assetId/versions/:versionId", element: <App />}], {initialEntries: ["/projects/project_a?task=child_a"]});
  render(<RouterProvider router={router} />);
  const panel = await screen.findByRole("dialog", {name: "商品文案"});
  await screen.findByText("杯子上新文案");
  const body = panel.querySelector<HTMLDivElement>(".task-panel-body")!;
  body.scrollTop = 85;
  const composer = screen.getByLabelText("创作需求");
  fireEvent.change(composer, {target: {value: "保留主会话草稿"}});
  fireEvent.click(screen.getByRole("link", {name: "查看消息引用的商品图"}));
  expect(router.state.location.search).toBe("?task=child_a");
  expect(await screen.findByAltText("上传的参考图")).toBeTruthy();
  expect(screen.queryByRole("dialog", {name: "商品文案"})).toBeNull();
  expect(document.querySelector("#task-panel")).toBe(panel);
  fireEvent.click(screen.getByRole("button", {name: "关闭参考图预览"}));
  expect(await screen.findByRole("dialog", {name: "商品文案"})).toBe(panel);
  expect(panel.querySelector(".task-panel-body")).toBe(body);
  expect(body.scrollTop).toBe(85);
  expect((screen.getByLabelText("创作需求") as HTMLTextAreaElement).value).toBe("保留主会话草稿");
});

it("lets a composer reference attachment be promoted to a locked product image and surfaces unsaved draft status when closed", async () => {
  let value = snapshot();
  fetchMock.mockImplementation((url: string, options?: RequestInit) => {
    if (url.endsWith("/session")) return response({ csrf_token: "token" });
    if (url.endsWith("/projects")) return response({ items: [value.project], next_cursor: null });
    if (url.endsWith("/snapshot")) return response(value);
    if (url.endsWith("/uploads")) {
      const uploaded = withReference().asset_versions[0];
      value = { ...value, asset_versions: [uploaded], event_sequence: 2 };
      return response({
        command_id: (options?.body as FormData).get("command_id"),
        duplicate: false,
        event_sequence: 2,
        result: { asset_version: uploaded },
      });
    }
    return response({ conversation: true });
  });

  mount();
  const composer = await screen.findByLabelText("创作需求");
  fireEvent.drop(composer, {
    dataTransfer: { files: [new File(["image"], "cup.png", { type: "image/png" })] },
  });

  const promote = await screen.findByRole("button", { name: "设为商品原图" });
  fireEvent.click(promote);
  expect(await screen.findByRole("heading", { name: "项目创作设定" })).toBeTruthy();
  expect(screen.getByAltText("商品原图 1")).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "关闭项目创作设定" }));
  expect(screen.getByText("有未保存修改")).toBeTruthy();
  expect(screen.getByRole("button", { name: "保存设定" })).toBeTruthy();
});
