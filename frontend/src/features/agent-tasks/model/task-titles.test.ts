import { expect, it } from "vitest";
import type { AgentTask } from "@/lib/api/types";
import { withAssignmentTitles } from "@/features/agent-tasks/model/task-titles";

it("names legacy continuations from their own assignment across turns without renaming the member or explicit new titles", () => {
  const original: AgentTask = {
    project_id: "project", execution_id: "first", task_id: "reference", member_id: "visual",
    title: "核验参考图", instructions: "核对参考图。", role: "vision", state: "succeeded", revision: 1,
  };
  const review = { ...original, execution_id: "second", task_id: "review", instructions: "目标：检查两张成品预览。只汇报问题。" };
  const named = { ...review, task_id: "revision", title: "确认修订" };
  const other = { ...review, task_id: "another", member_id: "other" };
  const legacy = { ...review, member_id: null };
  const tasks = withAssignmentTitles([original, review, named, other, legacy]);
  expect(tasks.map((task) => task.title)).toEqual(["核验参考图", "检查两张成品预览", "确认修订", "核验参考图", "核验参考图"]);
  expect(review.title).toBe("核验参考图");
});
