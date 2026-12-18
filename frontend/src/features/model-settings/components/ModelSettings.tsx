import { ArrowLeft, CircleNotch, WarningCircle } from "@phosphor-icons/react";
import { roles, slotFor } from "@/features/model-settings/model/form";
import { useModelSettings } from "@/features/model-settings/hooks/useModelSettings";
import { ModelRoleCard } from "@/features/model-settings/components/ModelRoleCard";
import { ModelConfirmDialogs } from "@/features/model-settings/components/ModelConfirmDialogs";
import "./model-settings.css";

export function ModelSettings({ readOnly = false }: { readOnly?: boolean }) {
  const {
    ready,
    snapshot,
    apiTypes,
    error,
    setError,
    setRetryLoad,
    leave,
    returnPath,
    pending,
    busy,
    reconcile,
    storageError,
    forms,
    conflicts,
    errors,
    change,
    askTest,
    reviewConflict,
    retryPreview,
    deactivate,
    notice,
    dirty,
    hasActivatableDraft,
    save,
    testDialog,
    setTestAction,
    testAction,
    runTest,
    leaving,
    blocker,
    discard,
  } = useModelSettings(readOnly);

  if (!ready || snapshot === null || apiTypes === null) {
    return (
      <main className="model-settings" id="workspace">
        <h1>模型设置</h1>
        {error ? (
          <>
            <p className="error" role="alert">
              {error}
            </p>
            <button
              type="button"
              onClick={() => {
                setError("");
                setRetryLoad((value) => value + 1);
              }}
            >
              重新读取
            </button>
          </>
        ) : (
          <p role="status">正在读取</p>
        )}
      </main>
    );
  }

  return (
    <main className="model-settings" id="workspace">
      <div className="model-page-heading">
        <div>
          <h1>模型设置</h1>
          <p className="model-page-subtitle">
            {readOnly
              ? "当前为只读视图，服务地址与凭据已安全遮罩"
              : "分别配置文本、视觉与图片生成模型，测试通过后统一启用"}
          </p>
        </div>
        <button type="button" className="model-back" onClick={leave}>
          <ArrowLeft size={18} />
          {returnPath === "/" ? "返回首页" : "返回项目"}
        </button>
      </div>

      {readOnly && (
        <div className="model-readonly-banner" role="status">
          当前账号对模型设置仅拥有只读权限，服务地址已脱敏展示，修改配置与连通性测试仅限管理员。
        </div>
      )}

      {!readOnly && pending && (
        <div className="model-callout" role="status">
          <WarningCircle size={18} />
          <span>提交结果待确认</span>
          <button
            type="button"
            disabled={busy}
            onClick={() => void reconcile()}
          >
            核验原请求
          </button>
        </div>
      )}

      {storageError && (
        <p className="model-warning" role="status">
          {storageError}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <div className="model-columns">
        {roles.map((role) => (
          <ModelRoleCard
            key={role}
            role={role}
            slot={slotFor(snapshot, role)}
            form={forms[role]}
            apiTypes={apiTypes}
            error={errors[role]}
            conflict={conflicts[role]}
            busy={busy}
            hasPending={pending !== null}
            readOnly={readOnly}
            onChange={change}
            onAskTest={askTest}
            onReviewConflict={reviewConflict}
            onRetryPreview={retryPreview}
            onDeactivate={deactivate}
          />
        ))}
      </div>

      {!readOnly && (
        <footer className="model-footer">
          <span role="status">{notice || (dirty ? "有未保存的修改" : "")}</span>
          <button type="button" onClick={leave} disabled={busy}>
            {dirty ? "取消" : "返回"}
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy || pending !== null || (!dirty && !hasActivatableDraft)}
            onClick={() => void save(true)}
          >
            {busy ? (
              <>
                <CircleNotch size={17} className="spinning" />
                正在保存
              </>
            ) : (
              "保存并启用"
            )}
          </button>
        </footer>
      )}

      {!readOnly && (
        <ModelConfirmDialogs
          testDialog={testDialog}
          testAction={testAction}
          fixtureUrl={apiTypes.fixture_url}
          onClearTestAction={() => setTestAction(null)}
          onRunTest={runTest}
          leavingDialog={leaving}
          pending={pending}
          busy={busy}
          blocker={blocker}
          onDiscard={discard}
          onSaveAndLeave={() => save(false, true)}
        />
      )}
    </main>
  );
}
