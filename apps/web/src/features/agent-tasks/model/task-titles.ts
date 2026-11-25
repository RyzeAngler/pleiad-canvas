import type { AgentTask } from "../../../shared/api/types";

/** Older continuations reused the member's first title. Snapshots list Works in admission order. */
export function withAssignmentTitles(tasks: AgentTask[]): AgentTask[] {
  const firstTitles = new Map<string, string>();
  return tasks.map((task) => {
    if (!task.member_id) return task;
    if (!firstTitles.has(task.member_id)) {
      firstTitles.set(task.member_id, task.title);
      return task;
    }
    if (task.title !== firstTitles.get(task.member_id)) return task;
    const assignment = task.instructions.trim().replace(/^(?:目标|任务目标|objective|goal)\s*[:：]\s*/iu, "");
    const firstSentence = assignment.split(/[。！？；;\n]|[.!?](?=\s|$)/u, 1)[0].trim();
    const characters = Array.from(firstSentence);
    const title = characters.length > 64 ? characters.slice(0, 63).join("") + "…" : firstSentence;
    return { ...task, title: title || `后续任务 · ${task.title}` };
  });
}
