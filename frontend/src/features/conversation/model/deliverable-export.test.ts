import { expect, it } from "vitest";
import type { AgentTask } from "@/lib/api/types";
import { exportableTasks } from "@/features/conversation/model/deliverable-export";

function task(overrides: Partial<AgentTask> = {}): AgentTask {
  return {
    role: "text",
    task_id: "task",
    project_id: "project",
    execution_id: "execution",
    title: "撰写发布文案",
    instructions: "交付可直接发布的正文",
    state: "succeeded",
    revision: 1,
    output: "山野植萃，轻润一整个秋冬。",
    ...overrides,
  };
}

it("keeps only successful user-facing text deliverables", () => {
  const copy = task({ task_id: "copy" });
  expect(
    exportableTasks([
      copy,
      task({ task_id: "vision", role: "vision", title: "读取商品实拍" }),
      task({ task_id: "review", title: "成品文案审核", instructions: "检查最终交付是否合规" }),
      task({ task_id: "empty", output: "   " }),
      task({ task_id: "failed", state: "failed", output: "未完成" }),
    ]),
  ).toEqual([copy]);
});

it("does not mutate the source task list", () => {
  const source = [task({ task_id: "copy" }), task({ task_id: "vision", role: "vision" })] as const;
  expect(exportableTasks(source).map((entry) => entry.task_id)).toEqual(["copy"]);
  expect(source).toHaveLength(2);
});
