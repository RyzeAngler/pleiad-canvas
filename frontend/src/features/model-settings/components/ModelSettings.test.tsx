import { FakeEventSource } from "@/lib/stream/testing/fake-event-source";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { ModelSettings } from "@/features/model-settings/components/ModelSettings";
import {
  modelReturnPath,
  type ModelConfiguration,
  type ModelRole,
  type ModelSlot,
  type ModelSnapshot,
} from "@/features/model-settings/api";
import { formFor } from "@/features/model-settings/model/form";

function configuration(
  role: ModelRole,
  id = `${role}-saved`,
): ModelConfiguration {
  return {
    configuration_id: id,
    configuration_number: 1,
    role,
    api_type: role === "text" ? "openai_chat_completions" : "openai_images",
    base_url: `https://${role}.example/v1`,
    model_name: `${role}-model`,
    timeout_seconds: 120,
    text_options: role === "text" ? { max_output_tokens: 2048 } : null,
    image_options:
      role === "image" ? { size: "1024x1024", quality: "auto" } : null,
    api_key_set: true,
    binding_fingerprint: `${role}-binding`,
    created_at: "2026-11-16T00:00:00Z",
  };
}

function testMetadata(role: ModelRole) {
  return {role, binding_fingerprint: `${role}-binding`, adapter_version: 1, max_provider_calls: 2, can_retry_preview: false, created_at: "2026-11-16T00:00:00Z"};
}

function emptySlot(role: ModelRole): ModelSlot {
  return { role, revision: 1, draft: null, active: null, tests: [] };
}

const apiTypes = {
  items: [
    { api_type: "volcengine_chat", label: "火山方舟 · 豆包", roles: ["text", "vision"], parameters: ["max_output_tokens"], operations: ["chat/completions"] },
    { api_type: "volcengine_images", label: "火山方舟 · Seedream", roles: ["image"], parameters: ["size"], operations: ["images/generations"] },
    {
      api_type: "openai_chat_completions",
      label: "OpenAI 兼容",
      roles: ["text", "vision"],
      parameters: ["max_output_tokens"],
      operations: ["chat/completions"],
    },
    {
      api_type: "openai_images",
      label: "OpenAI 兼容",
      roles: ["image"],
      parameters: ["size", "quality"],
      operations: ["images/generations", "images/edits"],
    },
  ],
  fixture_url: "/api/v1/admin/model-test-fixture",
};
const fetchMock = vi.fn();
let snapshot: ModelSnapshot;

function response(value: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(value), { status }));
}

function receipt(commandId: string, result: unknown) {
  return {
    command_id: commandId,
    duplicate: false,
    configuration_sequence: snapshot.configuration_sequence,
    result,
  };
}

function currentSlot(role: ModelRole) {
  const slot = snapshot.roles.find((entry) => entry.role === role);
  if (slot === undefined) throw new Error("Missing fixture role");
  return slot;
}

beforeEach(() => {
  FakeEventSource.sources = [];
  vi.stubGlobal("EventSource", FakeEventSource);
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
  });
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value() {
      this.setAttribute("open", "");
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value() {
      this.removeAttribute("open");
    },
  });
  snapshot = {
    configuration_sequence: 0,
    roles: [emptySlot("text"), emptySlot("image"), emptySlot("vision")],
  };
  fetchMock.mockReset();
  fetchMock.mockImplementation((url: string) => {
    if (url.endsWith("/admin/models")) return response(snapshot);
    if (url.endsWith("/admin/model-api-types")) return response(apiTypes);
    if (url.endsWith("/session")) return response({ csrf_token: "token" });
    throw new Error(`Unexpected request ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(path = "/admin/models", initialEntries = [path], readOnly = false) {
  const router = createMemoryRouter(
    [
      { path: "/admin/models", element: <ModelSettings readOnly={readOnly} /> },
      { path: "/", element: <p>首页内容</p> },
      { path: "/projects/:projectId", element: <p>项目内容</p> },
    ],
    { initialEntries },
  );
  return {
    ...render(
      <StrictMode>
        <RouterProvider router={router} />
      </StrictMode>,
    ),
    router,
  };
}

async function fillTextModel() {
  fireEvent.change(await screen.findByLabelText("文本模型服务地址"), {
    target: { value: "https://text.example/v1" },
  });
  fireEvent.change(screen.getByLabelText("文本模型模型名称"), {
    target: { value: "text-model" },
  });
  fireEvent.change(screen.getByLabelText("文本模型 API Key"), {
    target: { value: "secret-write-only" },
  });
}

function postCalls(suffix: string) {
  return fetchMock.mock.calls.filter(
    ([url, options]) => url.endsWith(suffix) && options?.method === "POST",
  );
}

describe("Model settings", () => {
  it("disables pristine activation and uses return versus cancel semantics", async () => {
    mount();
    const save = await screen.findByRole("button", { name: "保存并启用" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "返回" })).toBeTruthy();

    fireEvent.change(screen.getByLabelText("文本模型模型名称"), {
      target: { value: "unsaved-model" },
    });
    expect((save as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByRole("button", { name: "取消" })).toBeTruthy();
  });

  it("renders two independent real configurations and never restores an API key", async () => {
    const saved = configuration("text");
    snapshot.roles[0] = { ...emptySlot("text"), draft: saved, active: saved };
    const first = mount();
    expect(
      ((await screen.findByLabelText("文本模型模型名称")) as HTMLInputElement)
        .value,
    ).toBe("text-model");
    expect(screen.getByText("密钥已保存")).toBeTruthy();
    const textSection = screen.getByRole("region", { name: "文本模型" });
    fireEvent.click(within(textSection).getByText("替换"));
    fireEvent.change(screen.getByLabelText("文本模型 API Key"), {
      target: { value: "secret-never-persisted" },
    });
    await waitFor(() =>
      expect(localStorage.getItem("canvas:model-settings")).not.toContain(
        "secret-never-persisted",
      ),
    );
    first.unmount();
    mount();
    const key = await screen.findByLabelText("文本模型 API Key");
    expect((key as HTMLInputElement).value).toBe("");
    expect((key as HTMLInputElement).placeholder).toBe("请重新输入密钥");
    expect(
      (screen.getByLabelText("图片模型模型名称") as HTMLInputElement).value,
    ).toBe("");
  });

  it("authorizes explicit test scope and reuses one saved configuration across separate tests", async () => {
    const savedCalls: Record<string, unknown>[] = [];
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith("/admin/models")) return response(snapshot);
      if (url.endsWith("/admin/model-api-types")) return response(apiTypes);
      if (url.endsWith("/session")) return response({ csrf_token: "token" });
      const body = JSON.parse(String(options?.body));
      if (url.endsWith("/text/drafts")) {
        savedCalls.push(body);
        snapshot.configuration_sequence += 1;
        snapshot.roles[0] = {
          ...emptySlot("text"),
          revision: 2,
          draft: configuration("text"),
        };
        return response(receipt(body.command_id, snapshot.roles[0]));
      }
      if (url.endsWith("/text/tests")) {
        const slot = currentSlot("text");
        slot.tests.unshift({
          ...testMetadata("text"),
          test_id: `test-${slot.tests.length}`,
          configuration_id: body.configuration_id,
          state: "passed",
          checks: body.checks.map((name: string) => ({
            name,
            state: "passed",
          })),
          provider_calls: body.max_provider_calls,
          preview_ids: [],
          error: null,
        });
        snapshot.configuration_sequence += 1;
        return response(
          receipt(body.command_id, {
            test_id: slot.tests.at(0)?.test_id,
            configuration_id: body.configuration_id,
            state: "queued",
          }),
        );
      }
      throw new Error(`Unexpected request ${url}`);
    });
    mount();
    await fillTextModel();
    fireEvent.change(screen.getByLabelText("文本模型单次响应输出上限"), { target: { value: "4096" } });
    fireEvent.change(screen.getByLabelText("文本模型单次请求超时"), { target: { value: "180" } });
    fireEvent.click(screen.getByRole("button", { name: "保存并启用" }));
    await waitFor(() =>
      expect(screen.getAllByText("请先测试对话、工具调用").length)
        .toBeGreaterThan(0),
    );
    fireEvent.click(screen.getByRole("button", { name: "测试对话" }));
    const dialog = screen.getByRole("dialog", { name: "测试对话" });
    expect(
      within(dialog).getByText("本次最多调用 2 次，会产生调用费用。"),
    ).toBeTruthy();
    expect(postCalls("/text/tests")).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "开始测试" }));
    await waitFor(() => expect(postCalls("/text/tests")).toHaveLength(1));
    await waitFor(() => expect(screen.getAllByText("通过")).toHaveLength(2));
    expect(within(screen.getByRole("region", { name: "文本模型" })).queryByRole("button", { name: "测试看图" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "视觉模型" })).getByRole("button", { name: "测试看图" })).toBeTruthy();
    expect(screen.queryByText("请先测试对话、工具调用")).toBe(null);
    expect(savedCalls).toHaveLength(1);
    expect(savedCalls[0].text_options).toEqual({ max_output_tokens: 4096 });
    expect(savedCalls[0].timeout_seconds).toBe(180);
    expect(savedCalls[0].credential_change).toEqual({
      operation: "replace",
      api_key: "secret-write-only",
    });
    const tests = postCalls("/text/tests").map((call) =>
      JSON.parse(call[1].body),
    );
    expect(tests.map((test) => test.configuration_id)).toEqual([
      "text-saved",
    ]);
    expect(tests[0].checks).toEqual(["conversation", "tool_calling"]);
    expect(tests[0].max_provider_calls).toBe(2);
  });

  it("activates only the changed tested role in one command", async () => {
    const draft = configuration("image", "image-new");
    snapshot.roles[1] = {
      ...emptySlot("image"),
      revision: 4,
      draft,
      active: configuration("image", "image-old"),
      tests: [
        {
          ...testMetadata("image"),
          test_id: "image-verified",
          configuration_id: draft.configuration_id,
          state: "passed",
          checks: [
            { name: "image_generate", state: "passed" },
            { name: "reference_edit", state: "passed" },
          ],
          provider_calls: 2,
          preview_ids: [],
          error: null,
        },
      ],
    };
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith("/admin/models")) return response(snapshot);
      if (url.endsWith("/admin/model-api-types")) return response(apiTypes);
      if (url.endsWith("/session")) return response({ csrf_token: "token" });
      if (url.endsWith("/model-activations")) {
        const body = JSON.parse(String(options?.body));
        snapshot.roles[1].active = draft;
        snapshot.configuration_sequence += 1;
        return response(receipt(body.command_id, {}));
      }
      throw new Error(`Unexpected request ${url}`);
    });
    mount();
    fireEvent.click(await screen.findByRole("button", { name: "保存并启用" }));
    await screen.findByText("已保存");
    const calls = postCalls("/model-activations");
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0][1].body).roles).toEqual([
      {
        role: "image",
        expected_revision: 4,
        configuration_id: "image-new",
        test_ids: ["image-verified"],
      },
    ]);
    expect(postCalls("/text/drafts")).toHaveLength(0);
  });

  it.each(["transport loss", "HTTP 500"])(
    "queries the original receipt after %s without submitting a second paid test",
    async (failure) => {
      const config = configuration("image");
      snapshot.roles[1] = { ...emptySlot("image"), draft: config };
      let originalCommand = "";
      fetchMock.mockImplementation((url: string, options?: RequestInit) => {
        if (url.endsWith("/admin/models")) return response(snapshot);
        if (url.endsWith("/admin/model-api-types")) return response(apiTypes);
        if (url.endsWith("/session")) return response({ csrf_token: "token" });
        if (url.endsWith("/image/tests")) {
          originalCommand = JSON.parse(String(options?.body)).command_id;
          if (failure === "HTTP 500")
            return response(
              { error: { code: "internal_error", message: "服务处理异常。" } },
              500,
            );
          return Promise.reject(new TypeError("Connection lost"));
        }
        if (url.endsWith(`/model-commands/${originalCommand}`))
          return response(
            receipt(originalCommand, { test_id: "original-test" }),
          );
        throw new Error(`Unexpected request ${url}`);
      });
      const first = mount();
      fireEvent.click(await screen.findByRole("button", { name: "试生成" }));
      fireEvent.click(
        within(screen.getByRole("dialog", { name: "试生成" })).getByRole(
          "button",
          { name: "开始测试" },
        ),
      );
      await screen.findByText("提交结果待确认");
      expect(localStorage.getItem("canvas:model-settings:pending")).toContain(
        originalCommand,
      );
      expect(
        (screen.getByRole("button", { name: "试生成" }) as HTMLButtonElement)
          .disabled,
      ).toBe(true);
      first.unmount();
      mount();
      fireEvent.click(
        await screen.findByRole("button", { name: "核验原请求" }),
      );
      await screen.findByText("已核验原请求");
      expect(postCalls("/image/tests")).toHaveLength(1);
      expect(localStorage.getItem("canvas:model-settings:pending")).toBe(null);
    },
  );

  it("retains the original revision and unsaved form when another window changes configuration", async () => {
    snapshot.roles[0] = {
      ...emptySlot("text"),
      revision: 3,
      draft: configuration("text", "old-draft"),
    };
    let submitted: Record<string, unknown> | undefined;
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith("/admin/models")) return response(snapshot);
      if (url.endsWith("/admin/model-api-types")) return response(apiTypes);
      if (url.endsWith("/session")) return response({ csrf_token: "token" });
      if (url.endsWith("/text/drafts")) {
        submitted = JSON.parse(String(options?.body));
        return response(
          {
            error: {
              code: "revision_conflict",
              message: "配置已更新，请核对后再保存。",
            },
          },
          409,
        );
      }
      throw new Error(`Unexpected request ${url}`);
    });
    mount();
    fireEvent.change(await screen.findByLabelText("文本模型模型名称"), {
      target: { value: "my-unsaved-model" },
    });
    snapshot = {
      configuration_sequence: 5,
      roles: [
        {
          ...emptySlot("text"),
          revision: 8,
          draft: configuration("text", "other-window"),
        },
        emptySlot("image"),
        emptySlot("vision"),
      ],
    };
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    fireEvent.click(screen.getByRole("button", { name: "保存并启用" }));
    await screen.findByText("配置已更新，请核对后再保存。");
    expect(submitted?.expected_revision).toBe(3);
    expect(submitted?.base_configuration_id).toBe("old-draft");
    expect(
      (screen.getByLabelText("文本模型模型名称") as HTMLInputElement).value,
    ).toBe("my-unsaved-model");
    expect(postCalls("/model-activations")).toHaveLength(0);
  });

  it("does not activate an untested draft", async () => {
    snapshot.roles[0] = { ...emptySlot("text"), draft: configuration("text") };
    mount();
    const save = await screen.findByRole("button", { name: "保存并启用" });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    expect(postCalls("/model-activations")).toHaveLength(0);
  });

  it("shows the newest explicit test failure while retaining its earlier evidence", async () => {
    snapshot.roles[0] = {
      ...emptySlot("text"),
      draft: configuration("text"),
      tests: [
        {
          ...testMetadata("text"),
          test_id: "latest",
          configuration_id: "text-saved",
          state: "failed",
          checks: [
            { name: "conversation", state: "not_tested" },
            { name: "tool_calling", state: "not_tested" },
          ],
          provider_calls: 1,
          preview_ids: [],
          error: { code: "quota", message: "额度不足" },
        },
        {
          ...testMetadata("text"),
          test_id: "earlier",
          configuration_id: "text-saved",
          state: "passed",
          checks: [
            { name: "conversation", state: "passed" },
            { name: "tool_calling", state: "passed" },
          ],
          provider_calls: 2,
          preview_ids: [],
          error: null,
        },
      ],
    };
    mount();
    const card = await screen.findByRole("region", { name: "文本模型" });
    expect(within(card).getAllByText("未通过")).toHaveLength(2);
    expect(within(card).queryByText("通过")).toBe(null);
    fireEvent.click(within(card).getByText("查看测试错误"));
    expect(within(card).getByText("额度不足")).toBeTruthy();
    expect(postCalls("/text/tests")).toHaveLength(0);
  });

  it("validates a credential-bearing service URL before any management command", async () => {
    mount();
    await fillTextModel();
    fireEvent.change(screen.getByLabelText("文本模型服务地址"), {
      target: { value: "https://name:password@example.com/v1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "测试对话" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "测试对话" })).getByRole(
        "button",
        { name: "开始测试" },
      ),
    );
    await waitFor(() =>
      expect(
        screen.getAllByText("请填写有效的服务根地址").length,
      ).toBeGreaterThan(0),
    );
    expect(postCalls("/text/drafts")).toHaveLength(0);
    expect(postCalls("/text/tests")).toHaveLength(0);
  });

  it("guards browser back and can retain the unsaved form", async () => {
    const app = mount("/admin/models", [
      "/projects/project_one",
      "/admin/models",
    ]);
    fireEvent.change(await screen.findByLabelText("文本模型模型名称"), {
      target: { value: "unsaved" },
    });
    await act(async () => {
      await app.router.navigate(-1);
    });
    const guard = await screen.findByRole("dialog", { name: "保存模型设置？" });
    expect(app.router.state.location.pathname).toBe("/admin/models");
    fireEvent.click(within(guard).getByRole("button", { name: "继续编辑" }));
    expect(
      (screen.getByLabelText("文本模型模型名称") as HTMLInputElement).value,
    ).toBe("unsaved");
    await act(async () => {
      await app.router.navigate(-1);
    });
    fireEvent.click(
      within(
        await screen.findByRole("dialog", { name: "保存模型设置？" }),
      ).getByRole("button", { name: "放弃修改" }),
    );
    await screen.findByText("项目内容");
    expect(localStorage.getItem("canvas:model-settings")).toBe(null);
  });

  it("saves a draft before leaving without enabling or testing either role", async () => {
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith("/admin/models")) return response(snapshot);
      if (url.endsWith("/admin/model-api-types")) return response(apiTypes);
      if (url.endsWith("/session")) return response({ csrf_token: "token" });
      if (url.endsWith("/text/drafts")) {
        const body = JSON.parse(String(options?.body));
        snapshot.roles[0] = {
          ...emptySlot("text"),
          revision: 2,
          draft: configuration("text"),
        };
        snapshot.configuration_sequence = 1;
        return response(receipt(body.command_id, snapshot.roles[0]));
      }
      throw new Error(`Unexpected request ${url}`);
    });
    mount("/admin/models?returnTo=/projects/project_one");
    await fillTextModel();
    fireEvent.click(screen.getByRole("button", { name: "返回项目" }));
    const guard = await screen.findByRole("dialog", { name: "保存模型设置？" });
    fireEvent.click(within(guard).getByRole("button", { name: "保存并离开" }));
    await screen.findByText("项目内容");
    expect(postCalls("/text/drafts")).toHaveLength(1);
    expect(postCalls("/text/tests")).toHaveLength(0);
    expect(postCalls("/model-activations")).toHaveLength(0);
    expect(snapshot.roles[0].active).toBe(null);
    expect(localStorage.getItem("canvas:model-settings")).not.toContain(
      "secret-write-only",
    );
  });

  it("clears only the draft credential and leaves the active configuration intact", async () => {
    const active = configuration("text");
    snapshot.roles[0] = { ...emptySlot("text"), draft: active, active };
    let change: unknown;
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith("/admin/models")) return response(snapshot);
      if (url.endsWith("/admin/model-api-types")) return response(apiTypes);
      if (url.endsWith("/session")) return response({ csrf_token: "token" });
      if (url.endsWith("/text/drafts")) {
        const body = JSON.parse(String(options?.body));
        change = body.credential_change;
        snapshot.roles[0] = {
          ...snapshot.roles[0],
          revision: 2,
          draft: { ...configuration("text", "no-key"), api_key_set: false },
        };
        snapshot.configuration_sequence = 1;
        return response(receipt(body.command_id, snapshot.roles[0]));
      }
      throw new Error(`Unexpected request ${url}`);
    });
    mount();
    const textSection = await screen.findByRole("region", { name: "文本模型" });
    fireEvent.click(within(textSection).getByText("删除"));
    fireEvent.click(screen.getByRole("button", { name: "保存并启用" }));
    await waitFor(() => expect(change).toEqual({ operation: "clear" }));
    expect(snapshot.roles[0].active?.configuration_id).toBe("text-saved");
    expect(snapshot.roles[0].active?.api_key_set).toBe(true);
    expect(postCalls("/model-activations")).toHaveLength(0);
  });

  it("retries only the original result download when the provider image is ready", async () => {
    snapshot.roles[1] = {
      ...emptySlot("image"),
      draft: configuration("image"),
      tests: [
        {
          ...testMetadata("image"),
          test_id: "image-original",
          configuration_id: "image-saved",
          state: "unknown",
          checks: [{ name: "image_generate", state: "not_tested" }],
          provider_calls: 1,
          preview_ids: [],
          can_retry_preview: true,
          error: { code: "download_failed", message: "图片读取失败" },
        },
      ],
    };
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith("/admin/models")) return response(snapshot);
      if (url.endsWith("/admin/model-api-types")) return response(apiTypes);
      if (url.endsWith("/session")) return response({ csrf_token: "token" });
      if (url.endsWith("/image-original/preview-retrievals")) {
        const body = JSON.parse(String(options?.body));
        snapshot.roles[1].tests[0].state = "passed";
        snapshot.roles[1].tests[0].checks[0].state = "passed";
        snapshot.roles[1].tests[0].error = null;
        snapshot.roles[1].tests[0].can_retry_preview = false;
        snapshot.configuration_sequence = 1;
        return response(
          receipt(body.command_id, { test_id: "image-original" }),
        );
      }
      throw new Error(`Unexpected request ${url}`);
    });
    mount();
    fireEvent.click(await screen.findByText("测试结果待核实"));
    fireEvent.click(screen.getByRole("button", { name: "重新读取图片" }));
    await screen.findByText("通过");
    expect(postCalls("/image-original/preview-retrievals")).toHaveLength(1);
    expect(postCalls("/image/tests")).toHaveLength(0);
    expect(snapshot.roles[1].tests[0].provider_calls).toBe(1);
  });

  it("deactivates an enabled role through its own command", async () => {
    const active = configuration("image");
    snapshot.roles[1] = { ...emptySlot("image"), active, draft: active };
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      if (url.endsWith("/admin/models")) return response(snapshot);
      if (url.endsWith("/admin/model-api-types")) return response(apiTypes);
      if (url.endsWith("/session")) return response({ csrf_token: "token" });
      if (url.endsWith("/image/deactivations")) {
        const body = JSON.parse(String(options?.body));
        snapshot.roles[1].active = null;
        snapshot.roles[1].revision += 1;
        snapshot.configuration_sequence += 1;
        return response(receipt(body.command_id, snapshot.roles[1]));
      }
      throw new Error(`Unexpected request ${url}`);
    });
    mount();
    const card = await screen.findByRole("region", { name: "图片模型" });
    fireEvent.click(within(card).getByText("更多参数"));
    fireEvent.click(within(card).getByRole("button", { name: "停用图片模型" }));
    await screen.findByText("已停用");
    expect(postCalls("/image/deactivations")).toHaveLength(1);
    expect(
      JSON.parse(postCalls("/image/deactivations")[0][1].body).expected_revision,
    ).toBe(1);
    expect(postCalls("/model-activations")).toHaveLength(0);
  });

  it("ignores stale admin-local state in read-only mode without recovery or writes", async () => {
    const text = {
      ...configuration("text"),
      base_url: "https://t***t.p*****e.com/•••",
      api_key_set: false,
    };
    const vision = {
      ...configuration("vision"),
      api_type: "openai_chat_completions" as const,
      base_url: "https://v****n.p*****e.com/•••",
    };
    const image = {
      ...configuration("image"),
      base_url: "https://i***e.p*****e.com/•••",
    };
    snapshot.roles = [
      {
        ...emptySlot("text"),
        active: text,
        draft: text,
        tests: [
          {
            ...testMetadata("text"),
            test_id: "text-passed",
            configuration_id: "text-saved",
            state: "passed",
            checks: [
              { name: "conversation", state: "passed" },
              { name: "tool_calling", state: "passed" },
            ],
            provider_calls: 2,
            preview_ids: [],
            error: null,
          },
        ],
      },
      {
        ...emptySlot("vision"),
        active: vision,
        draft: vision,
        tests: [
          {
            ...testMetadata("vision"),
            test_id: "vision-failed",
            configuration_id: "vision-saved",
            state: "failed",
            checks: [{ name: "image_input", state: "not_tested" }],
            provider_calls: 1,
            preview_ids: [],
            error: { code: "provider_error", message: "连接检查未通过" },
          },
        ],
      },
      {
        ...emptySlot("image"),
        active: image,
        draft: image,
        tests: [
          {
            ...testMetadata("image"),
            test_id: "image-unknown",
            configuration_id: "image-saved",
            state: "unknown",
            checks: [{ name: "image_generate", state: "not_tested" }],
            provider_calls: 1,
            preview_ids: [],
            can_retry_preview: true,
            error: { code: "download_failed", message: "图片读取失败" },
          },
        ],
      },
    ];
    const staleDraft = JSON.stringify({
      text: {
        ...formFor(text),
        key: undefined,
        modelName: "stale-admin-model",
        dirty: true,
      },
      vision: { ...formFor(vision), key: undefined },
      image: { ...formFor(image), key: undefined },
    });
    const stalePending = JSON.stringify({
      command_id: "stale-admin-command",
      path: "/admin/models/text/drafts",
    });
    localStorage.setItem("canvas:model-settings", staleDraft);
    localStorage.setItem("canvas:model-settings:pending", stalePending);

    const view = mount("/admin/models", ["/admin/models"], true);
    const notice = await screen.findByText(
      /当前账号对模型设置仅拥有只读权限/,
    );
    expect(notice.textContent).toMatch(/服务地址.*(?:脱敏|遮罩)/);
    expect((screen.getByLabelText("文本模型服务地址") as HTMLInputElement).value).toBe(
      "https://t***t.p*****e.com/•••",
    );
    expect((screen.getByLabelText("文本模型模型名称") as HTMLInputElement).value).toBe(
      "text-model",
    );
    expect(screen.queryByText("提交结果待确认")).toBeNull();
    expect(screen.queryByRole("button", { name: "核验原请求" })).toBeNull();
    expect(screen.getByRole("region", { name: "文本模型" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "视觉模型" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "图片模型" })).toBeTruthy();
    expect(screen.getAllByText("通过").length).toBeGreaterThan(0);
    expect(screen.getAllByText("未通过").length).toBeGreaterThan(0);

    const main = screen.getByRole("main");
    const fields = Array.from(main.querySelectorAll("input, select, textarea"));
    expect(fields.length).toBeGreaterThan(0);
    expect(
      fields.every(
        (field) =>
          field.matches(":disabled") || (field as HTMLInputElement).readOnly,
      ),
    ).toBe(true);

    for (const summary of screen.getAllByText("更多参数")) fireEvent.click(summary);
    for (const name of [
      "测试对话",
      "测试看图",
      "试生成",
      "试编辑",
      "停用文本模型",
      "停用视觉模型",
      "停用图片模型",
      "保存并启用",
      "重新读取图片",
      "重试获取预览",
      "替换",
      "删除",
    ]) {
      const controls = screen.queryAllByRole("button", { name });
      expect(
        controls.every((control) => (control as HTMLButtonElement).disabled),
      ).toBe(true);
    }
    expect(postCalls("/text/tests")).toHaveLength(0);
    expect(postCalls("/model-activations")).toHaveLength(0);
    expect(
      fetchMock.mock.calls.some(([url]) =>
        url.endsWith("/model-commands/stale-admin-command"),
      ),
    ).toBe(false);
    expect(
      fetchMock.mock.calls.filter(([, options]) => options?.method === "POST"),
    ).toHaveLength(0);
    expect(localStorage.getItem("canvas:model-settings")).toBe(staleDraft);
    expect(localStorage.getItem("canvas:model-settings:pending")).toBe(
      stalePending,
    );

    expect(screen.queryByRole("button", { name: "返回" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "返回首页" }));
    await waitFor(() => expect(view.router.state.location.pathname).toBe("/"));
    expect(screen.queryByRole("dialog", { name: "保存模型设置？" })).toBeNull();
  });
});

describe("Model settings return navigation", () => {
  it.each([
    "https://evil.example",
    "//evil.example",
    "/admin/models",
    "/projects/id/../../admin",
  ])("rejects unsafe return target %s", (target) => {
    expect(modelReturnPath(target)).toBe("/");
  });

  it("preserves the project image route and query", () => {
    expect(
      modelReturnPath(
        "/projects/project_one/assets/image_one/versions/version_one?tool=mark",
      ),
    ).toBe(
      "/projects/project_one/assets/image_one/versions/version_one?tool=mark",
    );
  });
});


it("fills native Ark defaults and restores protocol without unsupported quality controls", async () => {
  const view = mount();
  fireEvent.change(await screen.findByLabelText("图片模型接口类型"), { target: { value: "volcengine_images" } });
  expect((screen.getByLabelText("图片模型服务地址") as HTMLInputElement).value).toBe("https://ark.cn-beijing.volces.com/api/v3");
  expect((screen.getByLabelText("图片模型模型名称") as HTMLInputElement).value).toBe("doubao-seedream-5-0-flash-260915");
  expect((screen.getByLabelText("生成尺寸") as HTMLSelectElement).value).toBe("1536x1536");
  expect(screen.queryByLabelText("图片质量")).toBe(null);
  view.unmount();
  mount();
  expect((await screen.findByLabelText("图片模型接口类型") as HTMLSelectElement).value).toBe("volcengine_images");
});

it("applies model SSE updates without polling or overwriting an editable draft", async () => {
  snapshot.roles[0] = {...emptySlot("text"), draft: configuration("text")};
  const view = mount();
  const input = await screen.findByLabelText("文本模型模型名称") as HTMLInputElement;
  fireEvent.change(input, {target: {value: "尚未保存的模型"}});
  input.focus();
  const source = FakeEventSource.sources.at(-1)!;
  const reads = fetchMock.mock.calls.length;
  act(() => source.emit("model-settings.changed", {
    configuration_sequence: 10,
    roles: [
      {...emptySlot("text"), revision: 2, draft: {...configuration("text"), model_name: "其他页面的模型"}},
      {...emptySlot("image"), revision: 2, draft: {...configuration("image"), model_name: "新图片模型"}},
      emptySlot("vision"),
    ],
  }));
  expect(input.value).toBe("尚未保存的模型");
  expect(document.activeElement).toBe(input);
  expect((screen.getByLabelText("图片模型模型名称") as HTMLInputElement).value).toBe("新图片模型");
  expect(fetchMock).toHaveBeenCalledTimes(reads);
  expect(FakeEventSource.sources).toHaveLength(1);
  view.unmount();
  expect(source.close).toHaveBeenCalledOnce();
});

it("replaces an expired model stream cursor after resync", async () => {
  const view = mount();
  await screen.findByLabelText("文本模型模型名称");
  const first = FakeEventSource.sources.at(-1)!;
  expect(first.url).toBe("/api/v1/model-settings/events?after_sequence=0");
  snapshot = {...snapshot, configuration_sequence: 17};
  act(() => first.emit("resync", {}));
  await waitFor(() => expect(FakeEventSource.sources).toHaveLength(2));
  const resumed = FakeEventSource.sources.at(-1)!;
  expect(first.close).toHaveBeenCalledOnce();
  expect(resumed.url).toBe("/api/v1/model-settings/events?after_sequence=17");
  act(() => resumed.emit("model-settings.changed", {
    ...snapshot, configuration_sequence: 18,
    roles: [{...emptySlot("text"), draft: {...configuration("text"), model_name: "重连后的模型"}}, emptySlot("image"), emptySlot("vision")],
  }));
  expect((screen.getByLabelText("文本模型模型名称") as HTMLInputElement).value).toBe("重连后的模型");
  view.unmount();
  expect(resumed.close).toHaveBeenCalledOnce();
});

it("does not poll while a model verification is running", async () => {
  snapshot.roles[0] = {
    ...emptySlot("text"), draft: configuration("text"),
    tests: [{...testMetadata("text"), test_id: "running-test", configuration_id: "text-saved", state: "running", checks: [], provider_calls: 1, preview_ids: [], error: null}],
  };
  vi.useFakeTimers();
  try {
    await act(async () => { mount(); });
    expect(screen.getByLabelText("文本模型模型名称")).toBeTruthy();
    const reads = fetchMock.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(fetchMock).toHaveBeenCalledTimes(reads);
    expect(FakeEventSource.sources.at(-1)?.url).toBe("/api/v1/model-settings/events?after_sequence=0");
  } finally { vi.useRealTimers(); }
});
