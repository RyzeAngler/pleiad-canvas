import { useEffect, useRef } from "react";
import { ROLES, ROLE_LABELS } from "@/features/launchpad/model/launchpad-draft";
import type { SetupReference } from "@/lib/domain/setup";

export function LaunchpadDropOverlay({ onCancel, onDrop }: {
  onCancel: () => void; onDrop: (files: File[], role: SetupReference) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return <dialog ref={dialog} className="launchpad-drop-backdrop" aria-label="选择素材角色" onCancel={onCancel}>
    <div className="launchpad-drop-panel"><div className="launchpad-drop-heading"><h2>松手投放到对应素材槽位</h2><button type="button" autoFocus onClick={onCancel}>取消</button></div>
      <div className="launchpad-drop-slots">{ROLES.map((role) => <div key={role} className={`role-${role}`} onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => { event.preventDefault(); event.stopPropagation(); onDrop(Array.from(event.dataTransfer.files), role); }}>
        <strong>{ROLE_LABELS[role]}</strong><small>{role === "product" ? "保真锁定主体外观与细节" : role === "style" ? "仅学光影与构图，不换商品" : "仅参考人像特征与气质"}</small>
      </div>)}</div>
    </div>
  </dialog>;
}
