import { Link, useLocation } from "react-router-dom";
import { CaretDown, WarningCircle } from "@phosphor-icons/react";
import { useActivityTimeline } from "@/lib/stream/useActivityTimeline";
import type { Pending, Snapshot } from "@/lib/api";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { contentUrl } from "@/lib/domain/assets";
import { AgentTaskEntry } from "@/features/agent-tasks/components/AgentTasks";
import { DeliverableCollection } from "@/features/deliveries/components/DeliverableCollection";
import { deliverySchema } from "@/lib/domain/delivery";
import { AssetGallery } from "@/features/assets/components/AssetGallery";
import type { AnnotationRef } from "@/lib/domain/annotations";
import { latestRunEvent, reasons } from "@/lib/domain/execution-status";
import { exportableTasks } from "@/features/conversation/model/deliverable-export";
import { AgentTimeline } from "@/components/AgentTimeline";
import { ExecutionStatus } from "@/features/conversation/components/ExecutionStatus";
import { TurnExport } from "@/features/conversation/components/TurnExport";
import { A2UISurfaceCard } from "@/features/a2ui/components/A2UISurfaceCard";

export { ExecutionStatus };

type Execute = (operation: Pending) => Promise<boolean>;
const ignoreCreditRefresh = async () => undefined;

const MODEL_SETTINGS_FAILURE_CODES = new Set([
  "model_not_configured",
  "credential_missing",
  "model.authentication.failed",
  "model.permission.denied",
]);

export function ConversationTurn({
  message,
  snapshot,
  selectedVersionId,
  taskId,
  locked,
  execute,
  reload,
  onCreditsChanged = ignoreCreditRefresh,
  onTask,
  onReferenceImage,
}: {
  message: Snapshot["messages"][number];
  snapshot: Snapshot;
  selectedVersionId?: string;
  taskId: string | null;
  locked: boolean;
  execute: Execute;
  reload: () => Promise<void>;
  onCreditsChanged?: () => Promise<void>;
  onTask: (id: string, trigger: HTMLButtonElement) => void;
  onReferenceImage: (id: string, annotations?: AnnotationRef) => void;
}) {
  const location = useLocation();
  const projectId = snapshot.project.project_id;
  const timeline = useActivityTimeline(projectId, {
    kind: "execution",
    id: message.execution_id,
  });
  const tasks = (snapshot.agent_tasks ?? []).filter(
    (t) => t.execution_id === message.execution_id,
  );
  const replies = snapshot.messages.filter(
    (m) => m.execution_id === message.execution_id && m.role === "assistant",
  );
  const execution = snapshot.executions.find(
    (e) => e.execution_id === message.execution_id,
  );
  const surfaces = (snapshot.a2ui_surfaces ?? []).filter(
    (surface) => surface.execution_id === message.execution_id,
  );
  const versions = snapshot.asset_versions.filter(
    (v) =>
      v.role === "generated" &&
      v.provenance.execution_id === message.execution_id,
  );
  const submitted = snapshot.deliveries?.find(
    (item) => item.execution_id === message.execution_id,
  );
  const parsedDelivery = submitted ? deliverySchema.safeParse(submitted) : null;
  const delivery = parsedDelivery?.success ? parsedDelivery.data : undefined;

  const latest = timeline.runs.at(-1);
  const run =
    !execution?.run_id || latest?.runId === execution.run_id
      ? latest
      : undefined;
  const endEvent = latestRunEvent(run);
  const failedEvent = endEvent?.kind === "run.failed" ? endEvent : undefined;
  // SDK terminal events can arrive before the execution update reaches the project snapshot.
  const failed =
    execution?.state === "failed" ||
    Boolean(
      failedEvent &&
        (!execution ||
          ["running", "cancelling", "waiting_children", "partial"].includes(
            execution.state,
          )),
    );
  const failureCode = failedEvent?.error_code ?? execution?.reason;
  const failureReason = failureCode
    ? (reasons[failureCode] ??
      (failureCode.startsWith("model.") ? "模型调用失败" : "执行过程发生错误"))
    : "执行过程发生错误";
  const canOpenModelSettings = Boolean(
    failureCode && MODEL_SETTINGS_FAILURE_CODES.has(failureCode),
  );
  const attemptedArtwork =
    versions.length > 0 ||
    run?.items.some(
      (item) =>
        item.kind === "tool" &&
        [
          "plan_images",
          "create_images",
          "preview_artwork",
          "submit_delivery",
        ].includes(item.name ?? ""),
    );
  const finished =
    failed ||
    !execution ||
    ["succeeded", "partial", "failed", "cancelled"].includes(execution.state);
  const completed = tasks.filter(
    (t) => t.state === "succeeded" && t.output?.trim(),
  );
  const exportTasks = exportableTasks(tasks);
  const progressNote =
    completed.length > 0
      ? `已完成 · ${completed
          .slice(0, 2)
          .map((task) => task.title)
          .join(
            "、",
          )}${completed.length > 2 ? `等 ${completed.length} 项工作` : ""}`
      : undefined;

  const savedWork = !delivery &&
    finished &&
    (exportTasks.length > 0 || versions.length > 0) && (
      <>
        {versions.length > 0 && (
          <AssetGallery
            projectId={projectId}
            versions={versions}
            snapshot={snapshot}
            selectedVersionId={selectedVersionId}
            locked={locked}
            execute={execute}
            onReference={onReferenceImage}
            title="创作图片"
          />
        )}
        <div className="turn-deliverables">
          <TurnExport
            projectId={projectId}
            executionId={message.execution_id}
            versions={versions}
            tasks={exportTasks}
          />
        </div>
      </>
    );

  return (
    <section className="conversation-turn" aria-label="对话轮次">
      <article className="user-message" aria-label="用户消息">
        <div className="user-bubble">
          <div className="user-images">
            {message.attachment_version_ids.map((id) => (
              <Link
                to={`/projects/${projectId}/assets/${snapshot.asset_versions.find((v) => v.asset_version_id === id)?.asset_id}/versions/${id}${location.search}`}
                key={id}
                aria-label="查看消息引用的商品图"
              >
                <img src={contentUrl(projectId, id)} alt="消息引用的商品图" />
              </Link>
            ))}
          </div>
          <p>{message.text || "请查看这些图片"}</p>
        </div>
        {!!message.referenced_task_ids?.length && (
          <small className="message-context">
            引用 {message.referenced_task_ids.length} 个子任务
          </small>
        )}
        {!!message.annotation_references?.length && (
          <small className="message-context">
            包含{" "}
            {message.annotation_references.reduce(
              (n, r) => n + r.notes.length,
              0,
            )}{" "}
            处批注
          </small>
        )}
      </article>
      <div className="assistant-response">
        <AgentTimeline
          primary
          clarification={surfaces.length > 0}
          timeline={timeline}
          progressNote={progressNote}
          projectId={projectId}
          versions={snapshot.asset_versions}
          outcome={execution?.state}
          outcomeRunId={execution?.run_id}
          startedAt={execution?.started_at}
          finishedAt={execution?.finished_at}
          finalMessages={replies.map((reply) => ({
            key: reply.message_id,
            text: reply.text,
          }))}
          taskEntries={tasks.map((task) => ({
            id: task.task_id,
            content: (
              <AgentTaskEntry
                task={task}
                selected={taskId === task.task_id}
                onOpen={onTask}
              />
            ),
          }))}
        >
          {delivery && (
            <ErrorBoundary fallbackTitle="作品集渲染异常">
              <DeliverableCollection
                key={delivery.delivery_id}
                delivery={delivery}
                projectId={projectId}
                versions={snapshot.asset_versions}
                execute={execute}
                locked={locked}
              />
            </ErrorBoundary>
          )}
          {parsedDelivery && !parsedDelivery.success && (
            <p className="error" role="alert">
              作品集数据格式暂不兼容，请刷新或联系管理员核对。
            </p>
          )}
          {failed ? (
            <section className="turn-outcome" aria-label="本轮结果">
              <WarningCircle size={20} aria-hidden="true" />
              <div>
                <h3>
                  {delivery
                    ? "作品集已提交，后续处理失败"
                    : attemptedArtwork
                      ? "作品集未能交付"
                      : "本轮执行失败"}
                </h3>
                <p>
                  {failureReason.replace(/[。！？]$/, "")}。
                  {!delivery &&
                    versions.length > 0 &&
                    `已保留本轮生成的 ${versions.length} 张图片。`}
                </p>
                {canOpenModelSettings && (
                  <div className="turn-outcome-actions">
                    <Link
                      className="button"
                      to={`/admin/models?returnTo=${encodeURIComponent(location.pathname + location.search)}`}
                    >
                      检查模型设置
                    </Link>
                  </div>
                )}
              </div>
            </section>
          ) : (
            execution &&
            !(execution.state === "waiting_input" && surfaces.length) &&
            (["blocked", "cancelled", "partial"].includes(execution.state) ||
              (execution.state !== "succeeded" &&
                execution.reason &&
                execution.reason !== "user_cancelled")) && (
              <ExecutionStatus
                execution={execution}
                projectId={projectId}
                locked={locked}
                execute={execute}
              />
            )
          )}
        </AgentTimeline>
        {surfaces.map((surface) => (
          <ErrorBoundary key={surface.surface_id} fallbackTitle="创作确认卡片无法显示">
            <A2UISurfaceCard
              surface={surface}
              locked={locked}
              reload={reload}
              onCreditsChanged={onCreditsChanged}
            />
          </ErrorBoundary>
        ))}
        {savedWork &&
          (failed ? (
            <details
              className="turn-saved-work"
              open={
                versions.some(
                  (version) => version.asset_version_id === selectedVersionId,
                ) || undefined
              }
            >
              <summary>
                <CaretDown size={14} aria-hidden="true" />
                <span>查看已保留的素材</span>
              </summary>
              {savedWork}
            </details>
          ) : (
            savedWork
          ))}
      </div>
    </section>
  );
}
