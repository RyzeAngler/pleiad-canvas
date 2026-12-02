import { readFileSync } from "node:fs";
import { StrictMode } from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../app/App";
import { FakeEventSource as Events } from "../../../shared/stream/testing/fake-event-source";

function jsonResponse(value: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(value), {
      status,
      headers: { "content-type": "application/json" },
    }),
  );
}

const GUEST_CREDITS = {
  unlimited: false,
  total: 100,
  used: 20,
  remaining: 80,
  cost_turn: 10,
  cost_image: 20,
};

const GUEST_USER = {
  username: "guest",
  display_name: "体验账号",
  role: "guest",
  role_title: "访客账号",
  permissions: {
    can_create: true,
    can_edit: true,
    can_export: true,
    can_view_models: true,
    can_manage_models: false,
  },
  credits: GUEST_CREDITS,
};

const ADMIN_USER = {
  username: "admin",
  display_name: "管理员",
  role: "admin",
  role_title: "管理员",
  permissions: {
    can_create: true,
    can_edit: true,
    can_export: true,
    can_view_models: true,
    can_manage_models: true,
  },
  credits: {
    unlimited: true,
    total: null,
    used: 0,
    remaining: null,
    cost_turn: 10,
    cost_image: 20,
  },
};

const SAMPLE_PROJECT = {
  project_id: "proj_canvas",
  main_session_id: "sess_canvas",
  title: "琥珀修护精华液上新",
  revision: 1,
  chat_sequence: 1,
  archived_at: null,
  created_at: "2026-11-26T10:00:00Z",
};

const API_TYPES = {
  items: [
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

function modelConfiguration(
  role: "text" | "vision" | "image",
  baseUrl: string,
) {
  return {
    configuration_id: `${role}-saved`,
    configuration_number: 1,
    role,
    api_type: role === "image" ? "openai_images" : "openai_chat_completions",
    base_url: baseUrl,
    model_name: `${role}-model`,
    timeout_seconds: 120,
    text_options: role === "image" ? null : { max_output_tokens: 2048 },
    image_options: role === "image" ? { size: "1024x1024", quality: "auto" } : null,
    api_key_set: true,
    binding_fingerprint: `${role}-binding`,
    created_at: "2026-11-26T10:00:00Z",
  };
}

function modelTest(
  role: "text" | "vision" | "image",
  state: "passed" | "failed",
  checks: Array<{ name: string; state: "passed" | "not_tested" }>,
) {
  return {
    role,
    test_id: `${role}-${state}`,
    configuration_id: `${role}-saved`,
    binding_fingerprint: `${role}-binding`,
    adapter_version: 1,
    max_provider_calls: 2,
    state,
    checks,
    provider_calls: 1,
    preview_ids: [],
    can_retry_preview: false,
    error: state === "failed" ? { code: "provider_error", message: "连接检查未通过" } : null,
    created_at: "2026-11-26T10:00:00Z",
  };
}

function modelSnapshot(masked: boolean) {
  const baseUrls = masked
    ? {
        text: "https://t***t.p*****e.com/•••",
        vision: "https://v****n.p*****e.com/•••",
        image: "https://i***e.p*****e.com/•••",
      }
    : {
        text: "https://text.private.example/v1",
        vision: "https://vision.private.example/v1",
        image: "https://image.private.example/v1",
      };
  const text = modelConfiguration("text", baseUrls.text);
  const vision = modelConfiguration("vision", baseUrls.vision);
  const image = modelConfiguration("image", baseUrls.image);
  return {
    configuration_sequence: 3,
    roles: [
      {
        role: "text",
        revision: 2,
        active: text,
        draft: text,
        tests: [
          modelTest("text", "passed", [
            { name: "conversation", state: "passed" },
            { name: "tool_calling", state: "passed" },
          ]),
        ],
      },
      {
        role: "vision",
        revision: 2,
        active: vision,
        draft: vision,
        tests: [modelTest("vision", "failed", [{ name: "image_input", state: "not_tested" }])],
      },
      {
        role: "image",
        revision: 2,
        active: image,
        draft: image,
        tests: [
          modelTest("image", "passed", [
            { name: "image_generate", state: "passed" },
            { name: "reference_edit", state: "passed" },
          ]),
        ],
      },
    ],
  };
}

function mountApp(initialPath = "/") {
  const router = createMemoryRouter(
    [
      { path: "/", element: <App /> },
      { path: "/intro", element: <App /> },
      { path: "/projects/:projectId", element: <App /> },
      { path: "/admin/models", element: <App /> },
    ],
    { initialEntries: [initialPath] },
  );
  return render(
    <StrictMode>
      <RouterProvider router={router} />
    </StrictMode>,
  );
}

function sessionPayload(user: typeof GUEST_USER | typeof ADMIN_USER | null) {
  return {
    csrf_token: "csrf-token",
    auth_enabled: true,
    authenticated: user !== null,
    user,
  };
}

function unavailableMutation(name: string) {
  const button = screen.queryByRole("button", { name });
  if (button !== null) expect((button as HTMLButtonElement).disabled).toBe(true);
}

function legacyCopy() {
  return [
    ["面", "试"].join(""),
    ["面", "试", "官"].join(""),
    ["面", "试", "访", "客"].join(""),
    ["展", "示", "库"].join(""),
    ["访", "客", "只", "读", "模", "式"].join(""),
  ];
}

describe("Landing page and account roles", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    Events.sources = [];
    fetchMock.mockReset();
    vi.stubGlobal("EventSource", Events);
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders the landing page with the interactive preview and no protected reads", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (String(url).endsWith("/session")) return jsonResponse(sessionPayload(null));
      return jsonResponse({ error: { code: "unauthenticated", message: "请先登录" } }, 401);
    });

    mountApp();
    await screen.findByText("视觉与文案一步成稿");
    expect(screen.getByText("琥珀修护精华液 · 共 4 项交付产物")).toBeTruthy();
    expect(screen.getByText("访客体验账号")).toBeTruthy();
    expect(screen.getByText("GUEST")).toBeTruthy();
    expect(screen.getByText("工作区管理员")).toBeTruthy();
    expect(screen.getByText("ADMIN")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "审稿闭环" }));
    expect(screen.getByText("独立视觉审稿子 Agent · 自动返修轨迹")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "图层排版" }));
    fireEvent.click(screen.getByRole("radio", { name: /暖金高定海报/ }));
    expect(screen.getByText("琥珀光感 · 夜间修护")).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith("/projects"))).toBe(false);
  });

  it("signs in a guest to the full launchpad and refreshes the finite credit balance", async () => {
    let currentUser: typeof GUEST_USER | null = null;
    let credits = GUEST_CREDITS;
    let creditReads = 0;
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      const target = String(url);
      if (target.endsWith("/session")) return jsonResponse(sessionPayload(currentUser));
      if (target.endsWith("/auth/login")) {
        currentUser = GUEST_USER;
        return jsonResponse({ authenticated: true, user: currentUser });
      }
      if (target.endsWith("/credits")) {
        creditReads += 1;
        return jsonResponse(credits);
      }
      if (target.endsWith("/projects")) {
        return jsonResponse({ items: [SAMPLE_PROJECT], next_cursor: null });
      }
      if (target.endsWith("/auth/logout")) return jsonResponse({ authenticated: false });
      throw new Error(`Unexpected request ${target} ${options?.method ?? "GET"}`);
    });

    mountApp();
    await screen.findByText("告别反复返工");
    fireEvent.click(screen.getByRole("button", { name: "登录工作台" }));
    const dialog = screen.getByRole("dialog", { name: "登录 Pleiad Canvas" });
    fireEvent.change(screen.getByPlaceholderText("请输入账号"), { target: { value: "guest" } });
    fireEvent.change(screen.getByPlaceholderText("请输入密码"), {
      target: { value: "pleiad-guest" },
    });
    fireEvent.submit(dialog.querySelector("form")!);

    await screen.findByLabelText("统一创作舱");
    expect(screen.getByRole("button", { name: "开始创作" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "模型设置" })).toBeTruthy();
    expect(screen.getAllByText("剩余 80 / 100 积分").length).toBeGreaterThan(0);

    credits = { ...GUEST_CREDITS, used: 40, remaining: 60 };
    const readsBeforeMenu = creditReads;
    fireEvent.click(screen.getByRole("button", { name: "当前账号菜单" }));
    await waitFor(() => expect(creditReads).toBeGreaterThan(readsBeforeMenu));
    expect(screen.getAllByText("剩余 60 / 100 积分").length).toBeGreaterThan(0);
    expect(screen.getByText(/每轮对话 10 积分 · 每张生图 20 积分/)).toBeTruthy();
  });

  it("shows masked read-only model settings to a guest without mutation controls", async () => {
    const snapshot = modelSnapshot(true);
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      const target = String(url);
      if (target.endsWith("/session")) return jsonResponse(sessionPayload(GUEST_USER));
      if (target.endsWith("/projects")) return jsonResponse({ items: [], next_cursor: null });
      if (target.endsWith("/credits")) return jsonResponse(GUEST_CREDITS);
      if (target.endsWith("/admin/models")) return jsonResponse(snapshot);
      if (target.endsWith("/admin/model-api-types")) return jsonResponse(API_TYPES);
      throw new Error(`Unexpected request ${target} ${options?.method ?? "GET"}`);
    });

    mountApp("/admin/models");
    const notice = await screen.findByText(
      /当前账号对模型设置仅拥有只读权限/,
    );
    expect(notice.textContent).toMatch(/服务地址.*(?:脱敏|遮罩)/);
    for (const role of ["文本模型", "视觉模型", "图片模型"]) {
      expect(screen.getByRole("region", { name: role })).toBeTruthy();
    }
    expect((screen.getByLabelText("文本模型服务地址") as HTMLInputElement).value).toBe(
      "https://t***t.p*****e.com/•••",
    );
    expect(screen.getAllByText("通过").length).toBeGreaterThan(0);
    expect(screen.getAllByText("未通过").length).toBeGreaterThan(0);

    const settings = screen.getByRole("main");
    const fields = Array.from(settings.querySelectorAll("input, select, textarea"));
    expect(fields.length).toBeGreaterThan(0);
    expect(
      fields.every(
        (field) =>
          field.matches(":disabled") || (field as HTMLInputElement).readOnly,
      ),
    ).toBe(true);

    for (const summary of screen.getAllByText("更多参数")) fireEvent.click(summary);
    for (const action of [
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
    ]) {
      unavailableMutation(action);
    }
    expect(
      fetchMock.mock.calls.filter(([, options]) => options?.method === "POST"),
    ).toHaveLength(0);
  });

  it("keeps admin model settings editable and reports unlimited model credits", async () => {
    const snapshot = modelSnapshot(false);
    fetchMock.mockImplementation((url: string, options?: RequestInit) => {
      const target = String(url);
      if (target.endsWith("/session")) return jsonResponse(sessionPayload(ADMIN_USER));
      if (target.endsWith("/projects")) return jsonResponse({ items: [], next_cursor: null });
      if (target.endsWith("/credits")) return jsonResponse(ADMIN_USER.credits);
      if (target.endsWith("/admin/models")) return jsonResponse(snapshot);
      if (target.endsWith("/admin/model-api-types")) return jsonResponse(API_TYPES);
      throw new Error(`Unexpected request ${target} ${options?.method ?? "GET"}`);
    });

    mountApp();
    await screen.findByLabelText("统一创作舱");
    fireEvent.click(screen.getByRole("button", { name: "当前账号菜单" }));
    expect(await screen.findByText(/模型积分 · 无限制/)).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "模型设置" }));

    const baseUrl = (await screen.findByLabelText("文本模型服务地址")) as HTMLInputElement;
    expect(baseUrl.value).toBe("https://text.private.example/v1");
    expect(baseUrl.disabled).toBe(false);
    expect(baseUrl.readOnly).toBe(false);
    expect(screen.queryByText(/只读/)).toBeNull();
    expect(screen.getByRole("button", { name: "测试对话" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "保存并启用" })).toBeTruthy();
  });

  it("warns an exhausted guest without removing browsing editing or export access", async () => {
    const exhausted = { ...GUEST_CREDITS, used: 100, remaining: 0 };
    const user = { ...GUEST_USER, credits: exhausted };
    fetchMock.mockImplementation((url: string) => {
      const target = String(url);
      if (target.endsWith("/session")) return jsonResponse(sessionPayload(user));
      if (target.endsWith("/projects")) {
        return jsonResponse({ items: [SAMPLE_PROJECT], next_cursor: null });
      }
      if (target.endsWith("/credits")) return jsonResponse(exhausted);
      throw new Error(`Unexpected request ${target}`);
    });

    mountApp();
    await screen.findByLabelText("统一创作舱");
    const notice = await screen.findByText(/当前模型积分不足/);
    expect(notice.textContent).toContain("无法继续发起模型创作");
    expect(notice.textContent).toContain("仍可自由浏览项目、编辑图文并导出 ZIP");
    expect(screen.getByRole("link", { name: "模型设置" })).toBeTruthy();
    expect(screen.getAllByText("琥珀修护精华液上新").length).toBeGreaterThan(0);
  });

  it("keeps legacy role copy out of frontend source and rendered role surfaces", async () => {
    fetchMock.mockImplementation((url: string) => {
      if (String(url).endsWith("/session")) return jsonResponse(sessionPayload(null));
      throw new Error(`Unexpected request ${String(url)}`);
    });

    mountApp();
    await screen.findByText("视觉与文案一步成稿");
    const rendered = document.body.textContent ?? "";
    const sourceFiles = [
      "src/app/App.tsx",
      "src/pages/HomePage.tsx",
      "src/pages/ProjectPage.tsx",
      "src/features/auth/components/AccountMenu.tsx",
      "src/features/landing/components/LandingPage.tsx",
      "src/features/model-settings/components/ModelSettings.tsx",
      "src/features/model-settings/components/ModelRoleCard.tsx",
    ];
    const source = sourceFiles.map((path) => readFileSync(path, "utf8")).join("\n");
    for (const term of legacyCopy()) {
      expect(rendered).not.toContain(term);
      expect(source).not.toContain(term);
    }

    const roles = screen.getByText("02 / ROLE ISOLATION").closest("section");
    expect(roles).not.toBeNull();
    expect(within(roles!).getByText("访客体验账号")).toBeTruthy();
    expect(within(roles!).getByText("工作区管理员")).toBeTruthy();
  });
});
