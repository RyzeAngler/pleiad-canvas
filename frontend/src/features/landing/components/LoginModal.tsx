import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowRight,
  CircleNotch,
  Eye,
  EyeSlash,
  Key,
  User,
  X,
} from "@phosphor-icons/react";
import { BrandMark } from "@/components/BrandMark";
import { ApiError } from "@/lib/api";
import type { AuthUser } from "@/lib/domain/auth";

export function LoginModal({
  open,
  notice,
  onClose,
  onSubmit,
}: {
  open: boolean;
  notice?: string;
  onClose: () => void;
  onSubmit: (username: string, password: string) => Promise<AuthUser>;
}) {
  const titleId = useId();
  const usernameRef = useRef<HTMLInputElement>(null);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    const timer = window.setTimeout(() => usernameRef.current?.focus(), 40);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, submitting, onClose]);

  if (!open) return null;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedUser = username.trim();
    if (!trimmedUser || !password) {
      setError("请输入账号与密码。");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await onSubmit(trimmedUser, password);
      setPassword("");
      onClose();
    } catch (failure) {
      if (failure instanceof ApiError) {
        setError(failure.message);
      } else if (failure instanceof Error) {
        setError(failure.message);
      } else {
        setError("登录失败，请稍后重试。");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="login-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="login-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="login-dialog-header">
          <div className="login-dialog-brand">
            <span className="landing-brand-icon is-modal" aria-hidden="true">
              <BrandMark size={38} />
            </span>
            <div>
              <h2 id={titleId}>登录 Pleiad Canvas</h2>
              <p>多 Agent 电商视觉创作工作台</p>
            </div>
          </div>
          <button
            type="button"
            className="login-close-btn"
            aria-label="关闭登录弹窗"
            disabled={submitting}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        {notice && <p className="login-notice">{notice}</p>}

        <form className="login-form" onSubmit={(event) => void handleSubmit(event)} noValidate>
          <label className="login-field">
            <span>登录账号</span>
            <div className="login-input-wrap">
              <User size={16} className="login-input-icon" aria-hidden="true" />
              <input
                ref={usernameRef}
                name="username"
                type="text"
                autoComplete="username"
                placeholder="请输入账号"
                value={username}
                disabled={submitting}
                onChange={(event) => setUsername(event.target.value)}
              />
            </div>
          </label>

          <label className="login-field">
            <span>登录密码</span>
            <div className="login-input-wrap">
              <Key size={16} className="login-input-icon" aria-hidden="true" />
              <input
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="请输入密码"
                value={password}
                disabled={submitting}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                className="login-visibility-btn"
                aria-label={showPassword ? "隐藏密码" : "显示密码"}
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? <EyeSlash size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </label>

          {error && (
            <p className="login-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="login-submit-btn" disabled={submitting}>
            {submitting ? (
              <>
                <CircleNotch size={16} className="spinning" aria-hidden="true" />
                <span>正在登录…</span>
              </>
            ) : (
              <>
                <span>登录</span>
                <ArrowRight size={15} aria-hidden="true" />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
