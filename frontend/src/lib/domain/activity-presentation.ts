import type { TimelineItem, TimelineLifecycle, TimelineTool } from "@/lib/stream/timeline";
import { reasons } from "@/lib/domain/execution-status";

export interface ActivityAction {
  key: string;
  item: TimelineTool | TimelineLifecycle;
  kind: "tool" | "compaction" | "error";
  title: string;
  state: "active" | "done" | "error" | "waiting" | "interrupted";
  details: string[];
  assetVersionIds: string[];
}

type Fields = Record<string, unknown>;
const labels: Record<string, string> = {
  create_images: "创建图片", plan_images: "规划图片", read_reference: "读取参考图",
  save_creative_brief: "保存创作需求", present_clarification_ui: "发布确认卡片",
  preview_artwork: "预览作品", record_artwork_review: "记录作品检查",
  submit_delivery: "提交作品集", spawn_agent: "创建子任务", wait_agents: "等待子任务",
  list_agents: "查看子任务", agent_status: "读取子任务状态", read_agent_result: "读取子任务结果",
  followup_task: "继续子任务", send_message: "发送协作消息", interrupt_agent: "停止子任务",
  close_agent: "结束子任务", read_tool_result: "读取工具结果", read_file: "读取文件", write_file: "写入文件",
};
const operationTitles: Record<string, [string, string]> = {
  create_images: ["正在生成图片", "已生成图片"], plan_images: ["正在规划图片", "已规划图片"],
  read_reference: ["正在读取参考图", "已读取参考图"],
  save_creative_brief: ["正在整理创作需求", "已整理创作需求"],
  present_clarification_ui: ["正在准备确认卡片", "已发布确认卡片"],
  preview_artwork: ["正在生成作品预览", "作品预览已生成"],
  record_artwork_review: ["正在检查作品", "检查结果已保存"],
  submit_delivery: ["正在提交作品集", "作品集已提交"],
  read_file: ["正在读取文件", "文件已读取"], write_file: ["正在写入文件", "文件已写入"],
};
const waitingTitles: Record<string, string> = {
  review_required: "图片待视觉检查", needs_revision: "图片需要修改", download_pending: "图片待下载",
  unknown: "图片结果待核实", needs_input: "等待补充创作需求", reference_required: "等待商品参考图",
  person_direction_required: "等待确认人物要求", plan_required: "等待图片计划", stale_plan: "图片计划需要更新",
  limited: "图片额度已用尽",
};
const coordination = new Map([
  ["spawn_agent", "正在分派子任务"], ["followup_task", "正在继续子任务"], ["wait_agents", "正在等待子任务结果"],
  ["list_agents", "正在查看子任务"], ["agent_status", "正在查询子任务状态"],
  ["read_agent_result", "正在读取子任务结果"],
]);

export function coordinationStatus(item: TimelineTool): string | undefined {
  const label = coordination.get(item.name ?? item.toolCode ?? "");
  if (label && item.state === "pending") return "正在准备协作请求";
  return item.state === "running" ? label : undefined;
}
const businessStates: Record<string, [ActivityAction["state"], string]> = {
  review_required: ["waiting", "等待视觉检查"], needs_revision: ["waiting", "需要修改"],
  download_pending: ["waiting", "图片待下载"], unknown: ["waiting", "结果待核实"],
  needs_input: ["waiting", "等待补充需求"], reference_required: ["waiting", "需要商品参考图"],
  person_direction_required: ["waiting", "需要确认人物要求"], plan_required: ["waiting", "需要图片计划"],
  stale_plan: ["waiting", "图片计划需要更新"], limited: ["waiting", "图片额度已用尽"],
  unavailable: ["error", "图片模型不可用"], invalid_request: ["error", "图片请求无效"], failed: ["error", "操作失败"],
};
const rejectionLabels: Record<string, string> = {
  work_budget_exhausted: "子任务额度已用尽", budget_exhausted: "子任务额度已用尽",
  member_limit: "子智能体数量已达上限", depth_limit: "子任务层级已达上限",
  member_closed: "子智能体已关闭", reconciliation_required: "子任务结果需要核实",
  run_paused: "子任务执行已暂停", run_mismatch: "子任务执行已更新", run_expired: "子任务执行已过期",
  new_authorization_required: "子任务需要新的执行授权", recovery_interrupted: "子任务恢复已中断",
};
const reasonLabels: Record<string, string> = {
  size_mismatch: "图片尺寸与计划不符", download_failed: "图片下载失败", invalid_request: "请求无效",
};

function fields(value: unknown): Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}
function parse(text: string | null): Fields {
  if (!text) return {};
  try { return fields(JSON.parse(text)); } catch { return {}; }
}
// Product prose only. Structured values and incomplete JSON never become UI copy.
function prose(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (!text || /^[{[]/.test(text) || /```|\b(?:tool_code|content_hash|recovery_hash)\b/.test(text)) return undefined;
  return text;
}
function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.flatMap((entry) => prose(entry) ?? []) : [];
}
function dimensions(value: Fields): string | undefined {
  return typeof value.width === "number" && typeof value.height === "number"
    && Number.isFinite(value.width) && Number.isFinite(value.height) && value.width > 0 && value.height > 0
    ? `${value.width} × ${value.height} 像素` : undefined;
}
function meaningfulReason(value: unknown): string | undefined {
  return typeof value === "string" && reasonLabels[value] ? reasonLabels[value]
    : prose(value)?.match(/[\s\u3400-\u9fff]/) ? prose(value) : undefined;
}
function friendlyError(value: unknown, code?: unknown): string | undefined {
  const message = prose(value);
  const identifier = typeof code === "string" ? code : "";
  const schemaFailure = /schema.*valid|valid.*schema|input_schema|tool[._]arguments?[._]invalid|invalid[._]arguments?/i;
  const schemaMessage = /(?:input|arguments?|parameters?).{0,48}(?:schema|validation)|(?:schema|validation).{0,48}(?:input|arguments?|parameters?)|must be (?:a )?(?:json )?(?:object|array)|missing required field/i;
  if (schemaFailure.test(identifier) || (message && schemaMessage.test(message))) {
    return "模型传参格式不符，正在自动调整";
  }
  return message;
}
function toolDetails(name: string | null, args: Fields, output: Fields): string[] {
  const details: string[] = [];
  if (name === "save_creative_brief") {
    const brief = Object.keys(fields(output.brief)).length ? fields(output.brief) : fields(args.brief);
    details.push(...[prose(brief.requirements), ...strings(brief.open_questions)].filter((text): text is string => !!text));
  }
  if (name === "create_images") {
    const purpose = prose(args.purpose);
    if (purpose) details.push(purpose);
  }
  if (name === "plan_images") {
    const plan = fields(output.plan);
    const images = Array.isArray(plan.images) ? plan.images : args.images;
    if (Array.isArray(images)) for (const image of images) {
      const value = fields(image);
      const description = [prose(value.purpose), prose(value.channel), prose(value.placement), dimensions(value)].filter(Boolean).join(" · ");
      if (description) details.push(description);
    }
  }
  if (name === "create_images" && Array.isArray(output.images)) {
    for (const image of output.images) {
      const size = dimensions(fields(image));
      if (size) details.push(size);
    }
  }
  if (name === "preview_artwork") {
    const size = dimensions(output);
    if (size) details.push(size);
  }
  if (name === "record_artwork_review") {
    const finding = prose(output.findings) ?? prose(args.findings);
    if (finding) details.push(finding);
    const checks = fields(args.checks);
    const checkLabels: Record<string, string> = {
      person_matches: "人物要求", product_matches: "商品保真", layout_matches: "排版",
      text_legible: "文字可读性", copy_grounded: "文案依据", overall_quality: "整体质量",
    };
    for (const [key, label] of Object.entries(checkLabels)) {
      if (checks[key] === false) details.push(`${label}需要修改`);
    }
  }
  return details;
}

function presentTool(item: TimelineTool): ActivityAction | null {
  const args = parse(item.argumentsText);
  const result = parse(item.resultText);
  const output = "output" in result ? fields(result.output) : result;
  let state: ActivityAction["state"] = item.state === "failed" || result.ok === false ? "error"
    : item.state === "interrupted" ? "interrupted" : item.state === "unknown" ? "waiting"
      : item.state === "succeeded" ? "done" : "active";
  const business = typeof output.status === "string" ? businessStates[output.status] : undefined;
  if (business && state !== "error" && state !== "interrupted") state = business[0];
  const reviewFailed = item.name === "record_artwork_review" && output.passed === false;
  if (reviewFailed && state !== "interrupted" && state !== "error") state = "waiting";
  if (result.error_code === "operation_unknown" && state !== "interrupted") state = "waiting";
  const rejected = output.accepted === false || output.route === "rejected";
  if (rejected) state = "error";
  if (coordination.has(item.name ?? item.toolCode ?? "") && state !== "error") return null;
  const operation = item.name ? operationTitles[item.name] : undefined;
  const label = item.name && labels[item.name] ? labels[item.name] : "工具调用";
  let title = state === "done" ? operation?.[1] ?? "工具调用完成" : operation?.[0] ?? "正在调用工具";
  if (item.state === "pending" && state === "active") {
    title = item.name === "create_images" ? "正在准备图片生成参数"
      : item.name === "preview_artwork" ? "正在准备作品预览参数"
        : label === "工具调用" ? "正在准备工具参数" : `正在准备${label}的参数`;
  }
  const details = toolDetails(item.name, args, output);
  if (business) details.push(business[1]);
  if (rejected) details.push(typeof output.code === "string" ? rejectionLabels[output.code] ?? "协作请求未被接受" : "协作请求未被接受");
  if (reviewFailed) details.push("作品检查未通过，需要修改");
  else if (item.name === "record_artwork_review" && output.passed === true) details.push("作品检查通过");
  const brief = fields(output.brief);
  if (item.name === "save_creative_brief" && brief.status === "needs_input" && state !== "error") {
    state = "waiting";
    details.push("等待补充需求");
  }
  const error = friendlyError(
    result.error_message ?? output.error_message,
    result.error_code ?? output.error_code,
  );
  const reason = meaningfulReason(output.reason);
  if (error) details.push(error);
  if (reason) details.push(reason);
  if (state === "error") {
    title = `${label}失败`;
    if (!error && !reason && !business && !rejected) details.push("工具调用失败");
  }
  if (state === "done" && item.name === "record_artwork_review" && output.passed === true) title = "作品检查通过";
  if (state === "interrupted") {
    title = `${label}已中断`;
    details.push("操作已中断");
  }
  if (state === "waiting") {
    title = reviewFailed ? "作品检查未通过"
      : item.name === "save_creative_brief" && brief.status === "needs_input" ? "等待补充创作需求"
        : output.status === "unknown" && !["create_images", "plan_images", "preview_artwork"].includes(item.name ?? "") ? "结果待核实"
          : typeof output.status === "string" && waitingTitles[output.status] ? waitingTitles[output.status]
          : item.name === "create_images" ? "图片结果待核实" : "结果待核实";
  }
  if (state === "waiting" && !business && !reviewFailed && brief.status !== "needs_input") details.push("结果待核实");
  const ids = strings(output.asset_version_ids);
  const previewId = prose(output.preview_version_id);
  if (previewId) ids.push(previewId);
  return { key: item.key, item, kind: state === "error" ? "error" : "tool", title, state,
    details: [...new Set(details)], assetVersionIds: [...new Set(ids)] };
}

function presentLifecycle(item: TimelineLifecycle): ActivityAction | null {
  if (item.phase !== "compaction" && item.state !== "failed") return null;
  const event = fields((item.endEvent ?? item.startEvent)?.event);
  const error = friendlyError(event.error_message, event.error_code);
  if (item.phase !== "compaction") {
    const title = { model: "模型调用失败", step: "处理步骤失败", run: "执行失败", handoff: "智能体交接失败" }[item.phase];
    const reason = typeof event.error_code === "string" ? reasons[event.error_code] : undefined;
    const details = reason ? [reason] : [];
    if (error && error !== reason && (!reason || error !== "The Run stopped because of an internal failure.")) details.push(error);
    return { key: item.key, item, kind: "error", title, state: "error", details, assetVersionIds: [] };
  }
  const state: ActivityAction["state"] = item.state === "completed" ? "done" : item.state === "failed" ? "error"
    : item.state === "cancelled" ? "interrupted" : item.state === "paused" || item.state === "unknown" ? "waiting" : "active";
  const title = { done: "上下文压缩完成", error: "上下文压缩失败", interrupted: "上下文压缩已停止",
    waiting: item.state === "paused" ? "上下文压缩已暂停" : "上下文压缩结果待核实", active: "正在压缩上下文" }[state];
  const details: string[] = error ? [error] : [];
  const before = fields(event.before);
  const after = fields(event.after);
  // Only an actual completion event can establish a before/after result.
  if (item.state === "completed" && typeof before.input_tokens === "number" && typeof after.input_tokens === "number") {
    const count = (value: Fields) => `${value.estimated === true ? "约 " : ""}${Number(value.input_tokens).toLocaleString("en-US")}`;
    details.push(`上下文从 ${count(before)} 变为 ${count(after)} tokens`);
  }
  if (typeof before.unestimated_images === "number" && before.unestimated_images > 0) {
    details.push(`压缩前另有 ${before.unestimated_images} 张图片未计入 token 估算`);
  }
  if (item.state === "completed" && typeof after.unestimated_images === "number" && after.unestimated_images > 0) {
    details.push(`压缩后另有 ${after.unestimated_images} 张图片未计入 token 估算`);
  }
  return { key: item.key, item, kind: "compaction", title, state, details, assetVersionIds: [] };
}

/** A semantic view over one native item. Identity and durable ordering stay on item. */
export function presentActivity(item: TimelineItem): ActivityAction | null {
  if (item.kind === "tool") return presentTool(item);
  if (item.kind === "lifecycle") return presentLifecycle(item);
  return null;
}
