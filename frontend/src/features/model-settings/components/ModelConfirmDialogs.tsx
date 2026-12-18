import type { RefObject } from "react";
import type { Blocker } from "react-router-dom";
import type { PendingCommand, TestAction } from "@/features/model-settings/model/form";

export function ModelConfirmDialogs({
  testDialog,
  testAction,
  fixtureUrl,
  onClearTestAction,
  onRunTest,
  leavingDialog,
  pending,
  busy,
  blocker,
  onDiscard,
  onSaveAndLeave,
}: {
  testDialog: RefObject<HTMLDialogElement | null>;
  testAction: TestAction | null;
  fixtureUrl: string;
  onClearTestAction: () => void;
  onRunTest: () => Promise<void>;
  leavingDialog: RefObject<HTMLDialogElement | null>;
  pending: PendingCommand | null;
  busy: boolean;
  blocker: Blocker;
  onDiscard: () => void;
  onSaveAndLeave: () => Promise<void>;
}) {
  return (
    <>
      <dialog
        ref={testDialog}
        aria-labelledby="model-test-heading"
        className="model-dialog"
        closedby="any"
        onCancel={onClearTestAction}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            testDialog.current?.close();
            onClearTestAction();
          }
        }}
      >
        <h2 id="model-test-heading">{testAction?.label}</h2>
        <p>本次最多调用 {testAction?.calls} 次，会产生调用费用。</p>
        {testAction?.checks.some(
          (check) => check === "image_input" || check === "reference_edit",
        ) && (
          <figure>
            <img src={fixtureUrl} alt="测试图，左半红色，右半蓝色" />
            <figcaption>使用这张测试图</figcaption>
          </figure>
        )}
        <div className="model-dialog-actions">
          <button
            type="button"
            onClick={() => {
              testDialog.current?.close();
              onClearTestAction();
            }}
          >
            取消
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => void onRunTest()}
          >
            开始测试
          </button>
        </div>
      </dialog>
      <dialog
        ref={leavingDialog}
        aria-labelledby="model-leave-heading"
        className="model-dialog"
        closedby="any"
        onCancel={() => {
          if (blocker.state === "blocked") blocker.reset();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            leavingDialog.current?.close();
            if (blocker.state === "blocked") blocker.reset();
          }
        }}
      >
        <h2 id="model-leave-heading">保存模型设置？</h2>
        {pending ? (
          <p>请先核验原请求，再离开页面。</p>
        ) : (
          <p>填写的配置尚未保存。</p>
        )}
        <div className="model-dialog-actions">
          <button
            type="button"
            onClick={() => {
              leavingDialog.current?.close();
              if (blocker.state === "blocked") blocker.reset();
            }}
          >
            继续编辑
          </button>
          <button
            type="button"
            disabled={pending !== null}
            onClick={onDiscard}
          >
            放弃修改
          </button>
          <button
            type="button"
            className="primary"
            disabled={pending !== null || busy}
            onClick={() => void onSaveAndLeave()}
          >
            保存并离开
          </button>
        </div>
      </dialog>
    </>
  );
}
