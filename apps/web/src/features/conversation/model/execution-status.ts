import type { TimelineRun } from "../../../shared/stream/timeline";

export function latestRunEvent(run?: TimelineRun) {
  if (!run) return undefined;
  // projectRun orders native events by sequence within this run.
  for (let i = run.events.length - 1; i >= 0; i--) {
    const event = run.events[i].event;
    if (event.kind.startsWith("run.")) return event;
  }
}

export const states: Record<string, string> = {
  queued: "已接收 · 等待处理",
  running: "正在整理需求",
  blocked: "需要处理",
  waiting_input: "等待补充",
  waiting_children: "等待结果",
  cancelling: "正在停止",
  succeeded: "已回复",
  partial: "部分完成",
  failed: "执行失败",
  cancelled: "已停止",
};
export const reasons: Record<string, string> = {
  user_information_required: "补充上面的信息后即可继续创作。",
  limit_reached: "该次任务被旧执行限制中断，已完成的内容已保留，可继续完成。",
  timeout: "执行超时",
  "context.window.exceeded": "必要上下文仍超出模型窗口，请缩短单次上传内容后继续。",
  "context.compaction.failed": "整理上下文时出错，原对话和已完成内容已保留。",
  owner_shutdown: "服务已停止",
  owner_closed: "任务已停止",
  owner_cancelled: "任务已停止",
  "model.request.timed_out": "模型请求超时",
  "model.permission.denied": "模型服务拒绝了本次调用",
  "model.authentication.failed": "模型服务身份验证失败",
  "runtime.model.stream_failed": "接收模型输出时发生错误",
  system_failure: "执行中断",
  model_not_configured: "请配置文本模型",
  credential_missing: "请恢复原模型密钥",
  credential_store_unavailable: "暂时无法读取模型密钥",
  invocation_outcome_unknown: "上次调用的结果待核实",
  // Historical records retain the reason written before the event refactor.
  sdk_outcome_unknown_manual_reconciliation_required: "上次调用的结果待核实",
  main_session_requires_reconciliation: "有待核实的调用，输入已保存",
  owner_interrupted_before_sdk_acceptance: "输入已保存，等待恢复",
};
export const resumableReasons = new Set([
  "model_not_configured",
  "credential_missing",
  "credential_store_unavailable",
  "owner_interrupted_before_sdk_acceptance",
]);
