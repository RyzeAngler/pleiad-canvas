import { useEffect, useRef, useState } from "react";
import { Compass, ShieldCheck, SignOut, UserCircle } from "@phosphor-icons/react";
import type { AuthUser } from "@/lib/domain/auth";
import "./account-menu.css";

function initials(user: AuthUser): string {
  const source = user.username.trim();
  if (source.length >= 2) return source.slice(0, 2).toUpperCase();
  return user.role === "admin" ? "AD" : "GU";
}

export function AccountMenu({
  user,
  onOpenLanding,
  onRefreshCredits,
  onLogout,
}: {
  user: AuthUser;
  onOpenLanding: () => void;
  onRefreshCredits: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const credits = user.credits;
  const creditProgress =
    !credits.unlimited && credits.total !== null && credits.remaining !== null && credits.total > 0
      ? Math.min(100, Math.max(0, (credits.remaining / credits.total) * 100))
      : 0;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function handleLogout() {
    setBusy(true);
    try {
      await onLogout();
    } finally {
      setBusy(false);
      setOpen(false);
    }
  }

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        type="button"
        className="account-trigger"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="当前账号菜单"
        onClick={() =>
          setOpen((value) => {
            if (!value) void onRefreshCredits();
            return !value;
          })
        }
      >
        <span className={`account-avatar is-${user.role}`} aria-hidden="true">
          {initials(user)}
        </span>
        <span className="account-name">{user.display_name}</span>
      </button>

      {open && (
        <div className="account-popover" role="menu">
          <div className="account-popover-head">
            <div className="account-popover-title">
              <strong>{user.display_name}</strong>
              <span className={`account-role-tag is-${user.role}`}>
                {user.role === "admin" ? (
                  <ShieldCheck size={12} weight="fill" aria-hidden="true" />
                ) : (
                  <UserCircle size={12} weight="fill" aria-hidden="true" />
                )}
                {user.role === "admin" ? "工作区管理员" : "访客体验账号"}
              </span>
            </div>
            <small className="account-popover-sub">
              @{user.username} · {user.role === "admin" ? "模型积分 · 无限制" : `每轮对话 ${credits.cost_turn} 积分 · 每张生图 ${credits.cost_image} 积分`}
            </small>
            {!credits.unlimited && credits.total !== null && credits.remaining !== null && (
              <div className="account-credit-summary" aria-label={`剩余 ${credits.remaining} / ${credits.total} 积分`}>
                <div className="account-credit-copy">
                  <span>模型积分</span>
                  <strong>{credits.remaining} / {credits.total}</strong>
                </div>
                <span className="account-credit-track" aria-hidden="true">
                  <span style={{ width: `${creditProgress}%` }} />
                </span>
              </div>
            )}
          </div>

          <div className="account-popover-actions">
            <button
              type="button"
              role="menuitem"
              className="account-menu-item"
              onClick={() => {
                setOpen(false);
                onOpenLanding();
              }}
            >
              <Compass size={15} aria-hidden="true" />
              <span>产品介绍页</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className="account-menu-item is-danger"
              disabled={busy}
              onClick={() => void handleLogout()}
            >
              <SignOut size={15} aria-hidden="true" />
              <span>{busy ? "正在退出…" : "退出登录"}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
