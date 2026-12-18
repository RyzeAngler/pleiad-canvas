import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import type { AgentTask, AssetVersion, Snapshot } from "@/lib/api/types";
import { ConversationTurn } from "@/app/workspace/ConversationTurn";

vi.mock("@/lib/stream/useActivityTimeline", () => ({
  useActivityTimeline: () => ({
    runs: [],
    loading: false,
    hasMore: false,
    error: "",
    loadMore: vi.fn(),
    retry: vi.fn(),
  }),
}));

vi.mock("@/components/AgentTimeline", () => ({
  AgentTimeline: ({ children }: { children?: ReactNode }) => <>{children}</>,
}));

vi.mock("@/features/conversation/components/ExecutionStatus", () => ({
  ExecutionStatus: () => null,
}));

vi.mock("@/features/agent-tasks/components/AgentTasks", () => ({
  AgentTaskEntry: () => null,
}));

vi.mock("@/features/assets/components/AssetGallery", () => ({
  AssetGallery: () => null,
}));

vi.mock("@/features/conversation/components/TurnExport", () => ({
  TurnExport: ({ versions, tasks }: { versions: AssetVersion[]; tasks: AgentTask[] }) => (
    <section
      aria-label="turn export"
      data-task-count={tasks.length}
      data-version-count={versions.length}
    />
  ),
}));

afterEach(cleanup);

const message = {
  message_id: "message_a",
  execution_id: "execution_a",
  role: "user",
  text: "请制作本轮内容",
  attachment_version_ids: [],
  referenced_task_ids: [],
  annotation_references: [],
};

function task(overrides: Partial<AgentTask> = {}): AgentTask {
  return {
    role: "text",
    task_id: "task_a",
    project_id: "project_a",
    execution_id: "execution_a",
    title: "撰写发布文案",
    instructions: "交付可直接发布的正文",
    state: "succeeded",
    revision: 1,
    output: "山野植萃，轻润一整个秋冬。",
    ...overrides,
  };
}

function generatedArtwork(): AssetVersion {
  return {
    asset_version_id: "generated_a",
    asset_id: "asset_a",
    project_id: "project_a",
    parent_version_id: null,
    content_hash: "a".repeat(64),
    mime: "image/png",
    width: 1024,
    height: 1024,
    role: "generated",
    availability: "ready",
    provenance: { execution_id: "execution_a" },
  };
}

function renderTurn({
  state = "cancelled",
  tasks = [],
  versions = [],
}: {
  state?: Snapshot["executions"][number]["state"];
  tasks?: AgentTask[];
  versions?: AssetVersion[];
} = {}) {
  const snapshot = {
    project: { project_id: "project_a" },
    messages: [message],
    executions: [{
      execution_id: "execution_a",
      project_id: "project_a",
      message_id: "message_a",
      state,
      revision: 1,
      run_id: null,
      reason: state === "cancelled" ? "user_cancelled" : null,
    }],
    agent_tasks: tasks,
    asset_versions: versions,
    a2ui_surfaces: [],
    deliveries: [],
  } as unknown as Snapshot;

  render(
    <MemoryRouter>
      <ConversationTurn
        message={snapshot.messages[0]}
        snapshot={snapshot}
        taskId={null}
        locked={false}
        execute={vi.fn(async () => true)}
        reload={vi.fn(async () => undefined)}
        onTask={vi.fn()}
        onReferenceImage={vi.fn()}
      />
    </MemoryRouter>,
  );
}

it("hides TurnExport for a cancelled turn containing only vision, internal review, and empty outputs", () => {
  renderTurn({
    tasks: [
      task({ task_id: "vision", role: "vision", title: "审稿" }),
      task({ task_id: "review", title: "成品文案审核" }),
      task({ task_id: "empty", output: "   " }),
    ],
  });

  expect(screen.queryByRole("region", { name: "turn export" })).toBeNull();
});

it.each([
  ["generated artwork", { versions: [generatedArtwork()] }, "1", "0"],
  ["valid text deliverable", { state: "succeeded" as const, tasks: [task()] }, "0", "1"],
])("renders TurnExport for a finished turn with %s", (_label, options, versionCount, taskCount) => {
  renderTurn(options);
  const exportRegion = screen.getByRole("region", { name: "turn export" });
  expect(exportRegion.dataset.versionCount).toBe(versionCount);
  expect(exportRegion.dataset.taskCount).toBe(taskCount);
});
