import type { AgentTask } from "../../../shared/api/types";

const INTERNAL_REVIEW = /(?:内部|成品|作品|交付|视觉|文案).{0,8}(?:审稿|审阅|审核|校对|质检|检查)|(?:审稿|审阅|审核|校对|质检).{0,8}(?:成品|作品|交付|视觉|文案)/;

function isInternalReview(task: AgentTask) {
  return INTERNAL_REVIEW.test(task.title);
}

export function exportableTasks(tasks: readonly AgentTask[]): AgentTask[] {
  return tasks.filter(
    (task) =>
      task.role !== "vision" &&
      task.state === "succeeded" &&
      Boolean(task.output?.trim()) &&
      !isInternalReview(task),
  );
}
