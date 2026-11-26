import { expect, it } from "vitest";
import type { RunEvent } from "../../../shared/stream/contracts";
import type { TimelineLifecycle, TimelineTool } from "../../../shared/stream/timeline";
import { projectRun } from "../../../shared/stream/timeline";
import { runEvent } from "../../../shared/stream/testing/events";
import { presentActivity } from "./activity-presentation";

function tool(overrides: Partial<TimelineTool> = {}): TimelineTool {
  return { key: "native:tool:1", runId: "run", sessionId: "session", stepId: "step", sequence: 3,
    lastSequence: 9, events: [], kind: "tool", assistantMessageId: "assistant", callId: "call", name: "create_images",
    toolCode: "create_images:v2:private-hash", argumentsText: "{}", resultMessageId: "result", resultText: null,
    state: "running", ...overrides };
}
function result(name: string, output: unknown, args: unknown = {}): TimelineTool {
  return tool({name, argumentsText: JSON.stringify(args), resultText: JSON.stringify({ok: true, output}), state: "succeeded"});
}
function lifecycle(overrides: Partial<TimelineLifecycle> = {}, event: Record<string, unknown> = {}): TimelineLifecycle {
  const envelope = {event} as unknown as RunEvent;
  return {key: "native:compaction:1", runId: "run", sessionId: "session", stepId: "step", sequence: 4,
    lastSequence: 8, events: [envelope], kind: "lifecycle", phase: "compaction", state: "started",
    startEvent: envelope, endEvent: null, interruptedBy: null, ...overrides};
}

it("preserves native item identity and durable sequence while one operation updates", () => {
  const active = tool();
  expect(presentActivity(active)).toMatchObject({key: active.key, state: "active", title: "正在生成图片"});
  expect(presentActivity(active)?.item).toBe(active);
  const done = {...active, state: "succeeded" as const, lastSequence: 12};
  expect(presentActivity(done)).toMatchObject({key: active.key, state: "done", item: {sequence: 3, lastSequence: 12}});
  expect(presentActivity(done)?.item).toBe(done);
});
it("preserves distinct native keys for real tool retries", () => {
  expect([tool(), tool({key: "retry", callId: "retry-call"})].map((item) => presentActivity(item)?.key))
    .toEqual(["native:tool:1", "retry"]);
});
it.each(["spawn_agent", "followup_task", "wait_agents", "list_agents", "agent_status", "read_agent_result"])("hides normal %s coordination but retains its real error", (name) => {
  expect(presentActivity(tool({name}))).toBeNull();
  expect(presentActivity(result(name, {}))).toBeNull();
  expect(presentActivity(tool({name, state: "failed", resultText: JSON.stringify({ok: false, error_message: "任务读取失败"})})))
    .toMatchObject({kind: "error", state: "error", details: ["任务读取失败"]});
});
it.each(["run", "step", "model", "handoff"] as const)("hides normal %s lifecycle and keeps its real failure", (phase) => {
  expect(presentActivity(lifecycle({phase, state: "completed"}))).toBeNull();
  expect(presentActivity(lifecycle({phase, state: "started"}))).toBeNull();
  expect(presentActivity(lifecycle({phase, state: "failed"}, {error_message: "请求超时", provider: "private"})))
    .toMatchObject({kind: "error", state: "error", details: ["请求超时"]});
});
it("extracts saved requirements and unresolved questions from native ToolResult output", () => {
  const action = presentActivity(result("save_creative_brief", {brief: {requirements: "保留商品颜色", status: "needs_input", open_questions: ["用于哪个渠道？"]}, revision: 4}));
  expect(action).toMatchObject({state: "waiting", details: ["保留商品颜色", "用于哪个渠道？", "等待补充需求"]});
});
it("shows planned image purpose channel placement and actual dimensions without layout JSON", () => {
  const action = presentActivity(result("plan_images", {status: "planned"}, {images: [{purpose: "主图", channel: "小红书", placement: "封面", width: 1080, height: 1440, layout: {hash: "secret"}}]}));
  expect(action?.details).toEqual(["主图 · 小红书 · 封面 · 1080 × 1440 像素"]);
});
it("extracts created image assets and actual size without exposing provider or fingerprints", () => {
  const action = presentActivity(result("create_images", {status: "succeeded", asset_version_ids: ["image", "image"], images: [{width: 1024, height: 1536}], recovery_hash: "private"}, {purpose: "商品封面", prompt: "private prompt"}));
  expect(action).toMatchObject({state: "done", details: ["商品封面", "1024 × 1536 像素"], assetVersionIds: ["image"]});
});
it.each([
  ["review_required", "waiting", "等待视觉检查"], ["needs_revision", "waiting", "需要修改"],
  ["download_pending", "waiting", "图片待下载"], ["unknown", "waiting", "结果待核实"],
  ["reference_required", "waiting", "需要商品参考图"], ["person_direction_required", "waiting", "需要确认人物要求"],
  ["plan_required", "waiting", "需要图片计划"], ["stale_plan", "waiting", "图片计划需要更新"],
  ["limited", "waiting", "图片额度已用尽"], ["unavailable", "error", "图片模型不可用"],
  ["invalid_request", "error", "图片请求无效"], ["failed", "error", "操作失败"],
])("honors image business status %s despite successful transport", (status, state, detail) => {
  expect(presentActivity(result("create_images", {status}))).toMatchObject({state, details: [detail]});
});
it("retains review findings and failed checks when transport succeeds but review fails", () => {
  const action = presentActivity(result("record_artwork_review", {passed: false, findings: "标题太小"}, {checks: {text_legible: false, product_matches: true}}));
  expect(action).toMatchObject({state: "waiting", details: ["标题太小", "文字可读性需要修改", "作品检查未通过，需要修改"]});
  expect(action?.details).toContain("标题太小");
});
it("reports a passed review only from an explicit business verdict", () => {
  expect(presentActivity(result("record_artwork_review", {passed: true, findings: "检查通过"}))?.details).toContain("作品检查通过");
  expect(presentActivity(result("record_artwork_review", {}))?.details).not.toContain("作品检查通过");
});
it("keeps preview review-required state and a preview asset entry", () => {
  expect(presentActivity(result("preview_artwork", {status: "review_required", preview_version_id: "preview", width: 1024, height: 1024})))
    .toMatchObject({state: "waiting", assetVersionIds: ["preview"], details: ["1024 × 1024 像素", "等待视觉检查"]});
});
it.each(["{\"requirements\":", "plain provider log", "[1,2]", "null"])("uses a safe readable unknown-tool fallback for %s", (text) => {
  const action = presentActivity(tool({name: "private_extension", argumentsText: text, resultText: text}));
  expect(action).toMatchObject({title: "正在调用工具", state: "active", details: [], assetVersionIds: []});
});
it("uses direct legacy output and human-readable failure reasons", () => {
  expect(presentActivity(tool({state: "succeeded", resultText: JSON.stringify({status: "needs_revision", reason: "size_mismatch"})})))
    .toMatchObject({state: "waiting", details: ["需要修改", "图片尺寸与计划不符"]});
});
it("retains explicit transport failure even if output claims success", () => {
  expect(presentActivity(tool({state: "failed", resultText: JSON.stringify({ok: false, output: {status: "succeeded"}, error_message: "网络请求失败"})})))
    .toMatchObject({state: "error", kind: "error", details: ["网络请求失败"]});
});
it("shows interruption and unknown outcomes without asserting completion", () => {
  expect(presentActivity(tool({state: "interrupted"}))).toMatchObject({state: "interrupted", details: ["操作已中断"]});
  expect(presentActivity(tool({state: "unknown"}))).toMatchObject({state: "waiting", details: ["结果待核实"]});
});
it.each([
  ["started", "active", "正在压缩上下文"], ["completed", "done", "上下文压缩完成"],
  ["failed", "error", "上下文压缩失败"], ["cancelled", "interrupted", "上下文压缩已停止"],
  ["paused", "waiting", "上下文压缩已暂停"], ["unknown", "waiting", "上下文压缩结果待核实"],
] as const)("presents honest compaction %s semantics without invented results", (state, expected, title) => {
  expect(presentActivity(lifecycle({state}))).toMatchObject({kind: "compaction", state: expected, title, details: []});
});
it("shows compaction token results only from a real completed record", () => {
  const event = {before: {input_tokens: 2000, estimated: true}, after: {input_tokens: 900, estimated: false}};
  expect(presentActivity(lifecycle({state: "completed"}, event))?.details).toEqual(["上下文从 约 2,000 变为 900 tokens"]);
  expect(presentActivity(lifecycle({state: "cancelled"}, event))?.details).toEqual([]);
  expect(presentActivity(lifecycle({state: "failed"}, {...event, error_message: "摘要失败"}))?.details).toEqual(["摘要失败"]);
});

it("keeps explicit review tool transport failure and unknown acceptance honest", () => {
  expect(presentActivity({...result("record_artwork_review", {passed: false}), state: "failed"})?.state).toBe("error");
  expect(presentActivity(tool({state: "failed", resultText: JSON.stringify({ok: false, error_code: "operation_unknown"})}))?.state).toBe("waiting");
});
it("never dumps structured whitelisted fields or unknown payloads", () => {
  const item = result("record_artwork_review", {findings: {private: "secret"}, ignored: {hash: "secret"}}, {findings: '{"secret": "value"}', checks: {text_legible: "false"}});
  expect(presentActivity(item)?.details).toEqual([]);
});

it("preserves unestimated image counts alongside completed compaction token counts", () => {
  const action = presentActivity(lifecycle({state: "completed"}, {
    before: {input_tokens: 2000, estimated: true, unestimated_images: 3},
    after: {input_tokens: 900, estimated: true, unestimated_images: 1},
    retained_steps: ["internal-step"],
  }));
  expect(action?.details).toEqual([
    "上下文从 约 2,000 变为 约 900 tokens",
    "压缩前另有 3 张图片未计入 token 估算",
    "压缩后另有 1 张图片未计入 token 估算",
  ]);
});
it("does not invent unestimated image counts or a post-compaction count for incomplete work", () => {
  expect(presentActivity(lifecycle({state: "completed"}, {
    before: {unestimated_images: 0}, after: {unestimated_images: 0},
  }))?.details).toEqual([]);
  expect(presentActivity(lifecycle({state: "cancelled"}, {
    before: {unestimated_images: 2}, after: {unestimated_images: 1},
  }))?.details).toEqual(["压缩前另有 2 张图片未计入 token 估算"]);
});
it.each([
  ["run.cancelled", "cancelled", "interrupted", "上下文压缩已停止"],
  ["run.paused", "paused", "waiting", "上下文压缩已暂停"],
  ["run.failed", "unknown", "waiting", "上下文压缩结果待核实"],
  ["run.completed", "unknown", "waiting", "上下文压缩结果待核实"],
])("preserves native unfinished compaction semantics after %s", (kind, nativeState, state, title) => {
  const interruption = runEvent(3, {kind, ...(kind === "run.failed" ? {error_code: "provider", error_message: "供应商失败"} : {}), ...(kind === "run.paused" ? {interruption_ids: ["approval"]} : {})});
  const run = projectRun([
    runEvent(1, {kind: "run.started"}),
    runEvent(2, {kind: "context.compaction.started", compaction_id: "compaction", trigger_reasons: ["compact_at_reached"], compact_at: 900, available_tokens: 1000,
      before: {input_tokens: 950, estimated: true, image_tokens: null, unestimated_images: 1}}),
    interruption,
  ]);
  const compaction = run.items.find((item) => item.kind === "lifecycle" && item.phase === "compaction");
  if (!compaction || compaction.kind !== "lifecycle") throw new Error("Missing native compaction");
  expect(compaction.state).toBe(nativeState);
  expect(compaction.interruptedBy).toBe(interruption);
  expect(compaction.endEvent).toBeNull();
  expect(presentActivity(compaction)).toMatchObject({state, title, details: ["压缩前另有 1 张图片未计入 token 估算"]});
});

it.each([
  {accepted: false, route: "rejected", code: "work_budget_exhausted"},
  {accepted: false, route: "new_work", code: "work_budget_exhausted"},
  {accepted: true, route: "rejected", code: "work_budget_exhausted"},
])("keeps rejected collaboration receipts visible despite successful tool transport %j", (receipt) => {
  expect(presentActivity(result("spawn_agent", receipt))).toMatchObject({
    kind: "error", state: "error", title: "创建子任务失败", details: ["子任务额度已用尽"],
  });
});
it("uses a readable collaboration rejection fallback without exposing internal codes", () => {
  expect(presentActivity(result("spawn_agent", {accepted: false, route: "rejected", code: "internal-policy-hash"}))?.details)
    .toEqual(["协作请求未被接受"]);
  expect(presentActivity(result("spawn_agent", {accepted: true, route: "new_work"}))).toBeNull();
});

it.each([
  ["save_creative_brief", "正在整理创作需求", "已整理创作需求"],
  ["present_clarification_ui", "正在准备确认卡片", "已发布确认卡片"],
  ["plan_images", "正在规划图片", "已规划图片"],
  ["read_reference", "正在读取参考图", "已读取参考图"],
  ["create_images", "正在生成图片", "已生成图片"],
  ["preview_artwork", "正在生成作品预览", "作品预览已生成"],
  ["record_artwork_review", "正在检查作品", "检查结果已保存"],
  ["submit_delivery", "正在提交作品集", "作品集已提交"],
])("summarizes known %s progress directly in the collapsed title", (name, active, done) => {
  expect(presentActivity(tool({name, state: "running"}))?.title).toBe(active);
  expect(presentActivity(result(name, {}))?.title).toBe(done);
});
it("translates schema validation failures without hiding Chinese business errors", () => {
  expect(presentActivity(tool({
    name: "save_creative_brief",
    state: "failed",
    resultText: JSON.stringify({
      ok: false,
      error_code: "tool.arguments.invalid",
      error_message: "input schema validation failed at brief.private_value",
    }),
  }))?.details).toEqual(["模型传参格式不符，正在自动调整"]);
  expect(presentActivity(tool({
    name: "save_creative_brief",
    state: "failed",
    resultText: JSON.stringify({ok: false, error_message: "请先补充商品容量"}),
  }))?.details).toEqual(["请先补充商品容量"]);
});
it.each([
  ["review_required", "图片待视觉检查"], ["needs_revision", "图片需要修改"],
  ["download_pending", "图片待下载"], ["unknown", "图片结果待核实"],
  ["reference_required", "等待商品参考图"], ["person_direction_required", "等待确认人物要求"],
  ["plan_required", "等待图片计划"], ["stale_plan", "图片计划需要更新"], ["limited", "图片额度已用尽"],
])("puts image business waiting state %s in the collapsed title", (status, title) => {
  expect(presentActivity(result("create_images", {status}))?.title).toBe(title);
});
it("puts review verdict and unresolved creative requirements in the collapsed title", () => {
  expect(presentActivity(result("record_artwork_review", {passed: false}))?.title).toBe("作品检查未通过");
  expect(presentActivity(result("record_artwork_review", {passed: true}))?.title).toBe("作品检查通过");
  expect(presentActivity(result("save_creative_brief", {brief: {status: "needs_input"}}))?.title).toBe("等待补充创作需求");
});
it("distinguishes active completed unknown interrupted and failed unknown tools in their title", () => {
  const name = "future_extension";
  expect(presentActivity(tool({name}))?.title).toBe("正在调用工具");
  expect(presentActivity(tool({name, state: "succeeded"}))?.title).toBe("工具调用完成");
  expect(presentActivity(tool({name, state: "unknown"}))?.title).toBe("结果待核实");
  expect(presentActivity(result(name, {status: "unknown"}))?.title).toBe("结果待核实");
  expect(presentActivity(tool({name, state: "interrupted"}))?.title).toBe("工具调用已中断");
  expect(presentActivity(tool({name, state: "failed"}))?.title).toBe("工具调用失败");
  expect(presentActivity(tool({state: "interrupted"}))?.title).toBe("创建图片已中断");
});
