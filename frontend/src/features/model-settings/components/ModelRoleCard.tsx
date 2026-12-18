import {
  ChatCircleDots,
  CheckCircle,
  CircleNotch,
  Eye,
  Image,
  MagicWand,
  WarningCircle,
  XCircle,
} from "@phosphor-icons/react";
import type {
  CheckName,
  ModelApiTypes,
  ModelConfiguration,
  ModelRole,
  ModelSlot,
} from "@/features/model-settings/api";
import {
  checkLabels,
  requiredChecks,
  roleLabels,
  type ModelForm,
  type TestAction,
} from "@/features/model-settings/model/form";

const roleVisuals: Record<
  ModelRole,
  { tone: "violet" | "amber" | "blue"; icon: typeof ChatCircleDots; subtitle: string }
> = {
  text: {
    tone: "violet",
    icon: ChatCircleDots,
    subtitle: "负责主对话规划、文案创作与工具调用",
  },
  vision: {
    tone: "amber",
    icon: Eye,
    subtitle: "负责商品参考图理解与作品视觉检查",
  },
  image: {
    tone: "blue",
    icon: Image,
    subtitle: "负责商品场景图生成与局部参考编辑",
  },
};

function testActionsFor(role: ModelRole): TestAction[] {
  if (role === "text") {
    return [
      {
        role,
        label: "测试对话",
        checks: ["conversation", "tool_calling"] as CheckName[],
        calls: 2,
      },
    ];
  }
  if (role === "vision") {
    return [
      {
        role,
        label: "测试看图",
        checks: ["image_input"] as CheckName[],
        calls: 1,
      },
    ];
  }
  return [
    { role, label: "试生成", checks: ["image_generate"], calls: 1 },
    { role, label: "试编辑", checks: ["reference_edit"], calls: 1 },
  ];
}

export function ModelRoleCard({
  role,
  slot,
  form,
  apiTypes,
  error,
  conflict,
  busy,
  hasPending,
  readOnly,
  onChange,
  onAskTest,
  onReviewConflict,
  onRetryPreview,
  onDeactivate,
}: {
  role: ModelRole;
  slot: ModelSlot;
  form: ModelForm;
  apiTypes: ModelApiTypes;
  error: string;
  conflict: boolean;
  busy: boolean;
  hasPending: boolean;
  readOnly: boolean;
  onChange: (role: ModelRole, patch: Partial<ModelForm>) => void;
  onAskTest: (action: TestAction) => void;
  onReviewConflict: (role: ModelRole) => void;
  onRetryPreview: (testId: string) => Promise<void>;
  onDeactivate: (role: ModelRole) => Promise<void>;
}) {
  const configuration = slot.draft ?? slot.active;
  const tests = form.dirty
    ? []
    : slot.tests.filter(
        (test) => test.configuration_id === configuration?.configuration_id,
      );
  const preview = tests
    .flatMap((test) =>
      test.preview_ids.map((id) => ({ testId: test.test_id, id })),
    )
    .at(0);
  const actions = testActionsFor(role);
  const testing = slot.tests.some((test) =>
    ["queued", "running", "retrying_preview"].includes(test.state),
  );
  const selectedType =
    form.apiType ??
    (role !== "image" ? "openai_chat_completions" : "openai_images");
  const protocol = apiTypes.items.find(
    (item) => item.api_type === selectedType && item.roles.includes(role),
  );

  if (protocol === undefined) {
    return (
      <section className="model-card" aria-labelledby={`${role}-heading`}>
        <h2 id={`${role}-heading`}>{roleLabels[role]}</h2>
        <p className="error" role="alert">
          没有可用的接口类型
        </p>
      </section>
    );
  }

  const { tone, icon: RoleIcon, subtitle } = roleVisuals[role];
  const disabled = readOnly || busy || hasPending;
  const hasDistinctDraft = Boolean(
    slot.draft && slot.draft.configuration_id !== slot.active?.configuration_id,
  );

  return (
    <section className="model-card" aria-labelledby={`${role}-heading`}>
      <div className="model-card-heading">
        <span className={`feature-icon tone-${tone}`} aria-hidden="true">
          <RoleIcon size={23} weight="duotone" />
        </span>
        <div className="model-card-title-group">
          <div className="model-card-title-row">
            <h2 id={`${role}-heading`}>{roleLabels[role]}</h2>
            <span className={`model-badge ${slot.active ? "is-active" : ""}`}>
              {slot.active ? (
                <>
                  <CheckCircle size={15} weight="fill" />
                  已启用
                </>
              ) : (
                "未启用"
              )}
            </span>
            {hasDistinctDraft && (
              <span className="model-badge is-draft">草稿</span>
            )}
          </div>
          <p className="model-card-subtitle">{subtitle}</p>
        </div>
      </div>

      {slot.active &&
        configuration?.configuration_id !== slot.active.configuration_id && (
          <p className="model-active-name">当前使用 {slot.active.model_name}</p>
        )}

      {!readOnly && conflict && (
        <div className="model-conflict" role="alert">
          <p>配置已被其他窗口修改。</p>
          <p>当前模型 {configuration?.model_name}</p>
          <p>{configuration?.base_url}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => onReviewConflict(role)}
          >
            已核对，保留我的填写
          </button>
        </div>
      )}

      <fieldset disabled={disabled} className="model-fields">
        <label>
          <span>接口类型</span>
          <select
            aria-label={`${roleLabels[role]}接口类型`}
            value={selectedType}
            onChange={(event) => {
              const apiType = event.target.value as ModelConfiguration["api_type"];
              const volcengine = apiType.startsWith("volcengine");
              onChange(role, {
                apiType,
                ...(volcengine
                  ? {
                      baseUrl: "https://ark.cn-beijing.volces.com/api/v3",
                      modelName:
                        role !== "image"
                          ? "doubao-seed-2-0-lite-260428"
                          : "doubao-seedream-5-0-flash-260915",
                    }
                  : {}),
                size: volcengine ? "1536x1536" : "1024x1024",
                quality: "auto",
              });
            }}
          >
            {apiTypes.items
              .filter((item) => item.roles.includes(role))
              .map((item) => (
                <option key={item.api_type} value={item.api_type}>
                  {item.label}
                </option>
              ))}
          </select>
        </label>
        <label>
          <span>服务地址</span>
          <input
            aria-label={`${roleLabels[role]}服务地址`}
            type="url"
            autoComplete="off"
            value={form.baseUrl}
            onChange={(event) =>
              onChange(role, { baseUrl: event.target.value })
            }
            placeholder="https://api.example.com/v1"
          />
        </label>
        <label>
          <span>模型名称</span>
          <input
            aria-label={`${roleLabels[role]}模型名称`}
            maxLength={200}
            autoComplete="off"
            value={form.modelName}
            onChange={(event) =>
              onChange(role, { modelName: event.target.value })
            }
          />
        </label>
        <div className="model-key-row">
          <label htmlFor={`${role}-key`}>API Key</label>
          <div className="model-key-control">
            {readOnly ? (
              <span id={`${role}-key`} className="model-key-mask">
                {configuration?.api_key_set ? "••••••••••••••••" : "未设置密钥"}
              </span>
            ) : form.keyOperation === "replace" ||
            (configuration?.api_key_set !== true &&
              form.keyOperation !== "clear") ? (
              <input
                id={`${role}-key`}
                aria-label={`${roleLabels[role]} API Key`}
                type="password"
                autoComplete="new-password"
                value={form.key}
                onChange={(event) =>
                  onChange(role, {
                    key: event.target.value,
                    keyOperation: "replace",
                  })
                }
                placeholder={
                  form.keyOperation === "replace" && !form.key
                    ? "请重新输入密钥"
                    : "输入 API Key"
                }
              />
            ) : (
              <span id={`${role}-key`} className="model-key-mask">
                {form.keyOperation === "clear"
                  ? "未设置密钥"
                  : "••••••••••••••••"}
              </span>
            )}
            {!readOnly && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    onChange(role, { keyOperation: "replace", key: "" })
                  }
                >
                  替换
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onChange(role, { keyOperation: "clear", key: "" })
                  }
                >
                  删除
                </button>
              </>
            )}
          </div>
        </div>
        {configuration?.api_key_set && form.keyOperation === "keep" && (
          <p className="model-key-saved">密钥已保存</p>
        )}
        <p className="model-endpoint">
          {form.baseUrl.trim()
            ? protocol.operations
                .map(
                  (path) =>
                    `${form.baseUrl.trim().replace(/\/$/, "")}/${path}`,
                )
                .join(" · ")
            : ""}
        </p>
      </fieldset>

      {error && (
        <p className="error model-field-error" role="alert">
          {error}
        </p>
      )}

      {!readOnly && (
        <>
          <div className="model-test-actions">
            {actions.map((action, index) => (
              <button
                type="button"
                key={action.label}
                disabled={disabled || testing}
                onClick={() => onAskTest(action)}
              >
                {role === "text" ? (
                  <ChatCircleDots size={18} />
                ) : role === "vision" ? (
                  <Eye size={18} />
                ) : index === 0 ? (
                  <Image size={18} />
                ) : (
                  <MagicWand size={18} />
                )}
                {action.label}
              </button>
            ))}
          </div>
          <p className="model-test-cost">测试会产生调用费用</p>
        </>
      )}

      <div
        className={`model-results ${preview ? "has-preview" : ""}`}
        aria-live="polite"
      >
        {preview && (
          <img
            className="model-preview"
            src={`/api/v1/admin/model-tests/${preview.testId}/previews/${preview.id}`}
            alt="图片模型测试结果"
          />
        )}
        <ul>
          {requiredChecks[role].map((name) => {
            const relevant = tests.filter((test) =>
              test.checks.some((check) => check.name === name),
            );
            const current = relevant.at(0);
            const passed = current?.checks.some(
              (check) => check.name === name && check.state === "passed",
            );
            const state = passed ? "passed" : current?.state;
            const label =
              state === "passed"
                ? "通过"
                : state === "retrying_preview"
                  ? "正在读取"
                  : state === "queued" || state === "running"
                    ? "测试中"
                    : state === "unknown"
                      ? "待核实"
                      : state === "failed"
                        ? "未通过"
                        : "未测试";
            const statusClass =
              state === "passed"
                ? "is-passed"
                : state === "failed"
                  ? "is-failed"
                  : state === "unknown"
                    ? "is-unknown"
                    : "";
            return (
              <li key={name}>
                <span>{checkLabels[name]}</span>
                <span className={`model-check ${statusClass}`}>
                  {state === "passed" && <CheckCircle size={16} weight="fill" />}
                  {state === "failed" && <XCircle size={16} weight="fill" />}
                  {state === "unknown" && <WarningCircle size={16} weight="fill" />}
                  {(state === "queued" ||
                    state === "running" ||
                    state === "retrying_preview") && (
                    <CircleNotch size={16} className="spinning" />
                  )}
                  {label}
                </span>
              </li>
            );
          })}
        </ul>
      </div>

      {tests
        .filter((test) => test.error !== null)
        .map((test) => (
          <details className="model-error-details" key={test.test_id}>
            <summary>
              {test.state === "unknown" ? "测试结果待核实" : "查看测试错误"}
            </summary>
            <p>{test.error?.message}</p>
            <code>{test.test_id}</code>
            {!readOnly && test.can_retry_preview && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => void onRetryPreview(test.test_id)}
              >
                重新读取图片
              </button>
            )}
          </details>
        ))}

      <details className="model-options">
        <summary>更多参数</summary>
        <fieldset disabled={disabled}>
          <label>
            单次请求超时（秒）
            <input
              aria-label={`${roleLabels[role]}单次请求超时`}
              type="number"
              min={1}
              max={600}
              value={form.timeout}
              onChange={(event) =>
                onChange(role, { timeout: event.target.value })
              }
            />
          </label>
          {role !== "image" ? (
            <label>
              单次响应输出上限
              <input
                aria-label={`${roleLabels[role]}单次响应输出上限`}
                type="number"
                min={1}
                max={32768}
                value={form.outputLimit}
                onChange={(event) =>
                  onChange(role, { outputLimit: event.target.value })
                }
              />
            </label>
          ) : (
            <>
              <label>
                单轮图片预算
                <input
                  aria-label="单轮图片预算"
                  type="number"
                  min={1}
                  max={24}
                  value={form.maxImages}
                  onChange={(event) =>
                    onChange(role, { maxImages: event.target.value })
                  }
                />
              </label>
              <label>
                生成尺寸
                <select
                  aria-label="生成尺寸"
                  value={form.size}
                  onChange={(event) =>
                    onChange(role, { size: event.target.value })
                  }
                >
                  <option value="1024x1024">1024 × 1024</option>
                  <option value="1024x1536">1024 × 1536</option>
                  <option value="1536x1024">1536 × 1024</option>
                  {selectedType === "volcengine_images" && (
                    <>
                      <option value="1536x1536">1536 × 1536</option>
                      <option value="2048x2048">2048 × 2048</option>
                    </>
                  )}
                  <option value="auto">自动</option>
                </select>
              </label>
              {selectedType !== "volcengine_images" && (
                <label>
                  质量
                  <select
                    aria-label="图片质量"
                    value={form.quality}
                    onChange={(event) =>
                      onChange(role, { quality: event.target.value })
                    }
                  >
                    <option value="auto">自动</option>
                    <option value="low">低</option>
                    <option value="medium">中</option>
                    <option value="high">高</option>
                  </select>
                </label>
              )}
              <label className="model-checkbox-row">
                <input
                  type="checkbox"
                  checked={form.watermark}
                  onChange={(event) =>
                    onChange(role, { watermark: event.target.checked })
                  }
                />
                <span>生成图片水印</span>
              </label>
            </>
          )}
        </fieldset>
        {!readOnly && slot.active && (
          <button
            type="button"
            className="model-deactivate"
            disabled={disabled || form.dirty}
            onClick={() => void onDeactivate(role)}
          >
            停用{roleLabels[role]}
          </button>
        )}
      </details>
    </section>
  );
}
