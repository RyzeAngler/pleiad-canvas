import { Link } from "react-router-dom";
import type { Pending, Snapshot } from "@/lib/api";
import { ThinkingDots } from "@/features/conversation/components/AssistantIdentity";
import { reasons, resumableReasons, states } from "@/lib/domain/execution-status";

type Execute = (operation: Pending) => Promise<boolean>;

export function ExecutionStatus({
  execution,
  projectId,
  locked,
  execute,
}: {
  execution: Snapshot["executions"][number];
  projectId: string;
  locked: boolean;
  execute: Execute;
}) {
  if (execution.state === "succeeded") return null;
  return (
    <div className={`execution ${execution.state}`} role="status">
      <span>
        {["queued", "running", "waiting_children"].includes(
          execution.state,
        ) && <ThinkingDots />}
        {states[execution.state] ?? execution.state}
      </span>
      {execution.reason && execution.reason !== "user_cancelled" && (
        <p>{reasons[execution.reason] ?? execution.reason}</p>
      )}
      {execution.reason === "model_not_configured" && (
        <Link
          to={`/admin/models?returnTo=${encodeURIComponent(`/projects/${projectId}`)}`}
        >
          去配置
        </Link>
      )}
      {execution.state === "blocked" &&
        execution.reason &&
        resumableReasons.has(execution.reason) && (
          <button
            type="button"
            disabled={locked}
            onClick={() =>
              void execute({
                path: `/projects/${projectId}/executions/${execution.execution_id}/resumptions`,
                body: {
                  command_id: crypto.randomUUID(),
                  expected_revision: execution.revision,
                },
              })
            }
          >
            继续执行
          </button>
        )}
    </div>
  );
}
