import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, read, send } from "@/lib/api/client";
import {
  LOCAL_OPEN_USER,
  type AuthUser,
  type CreditSummary,
  type SessionPayload,
  type SessionState,
} from "@/lib/domain/auth";

const CREDIT_REFRESH_INTERVAL_MS = 30_000;

function resolveSession(payload: SessionPayload): SessionState {
  // Legacy local mocks that only provide csrf_token default to open workspace mode.
  if (payload.auth_enabled === undefined) {
    return {
      loading: false,
      authEnabled: false,
      authenticated: true,
      user: LOCAL_OPEN_USER,
      error: "",
    };
  }
  if (!payload.auth_enabled) {
    return {
      loading: false,
      authEnabled: false,
      authenticated: true,
      user: payload.user ?? LOCAL_OPEN_USER,
      error: "",
    };
  }
  const authenticated = Boolean(payload.authenticated && payload.user);
  return {
    loading: false,
    authEnabled: true,
    authenticated,
    user: authenticated ? (payload.user ?? null) : null,
    error: "",
  };
}

function creditIdentity(state: SessionState): string | null {
  const credits = state.user?.credits;
  if (
    !state.authEnabled ||
    !state.authenticated ||
    !state.user ||
    !credits ||
    credits.unlimited ||
    typeof credits.total !== "number" ||
    !Number.isFinite(credits.total) ||
    typeof credits.remaining !== "number" ||
    !Number.isFinite(credits.remaining)
  )
    return null;
  return `${state.user.role}:${state.user.username}`;
}

export function useSession() {
  const [session, setSession] = useState<SessionState>({
    loading: true,
    authEnabled: false,
    authenticated: false,
    user: null,
    error: "",
  });
  const sessionRef = useRef(session);
  const creditGenerationRef = useRef(0);
  const creditRequestIdRef = useRef(0);
  const latestCreditRequestRef = useRef(0);
  const creditRefreshEnabled = creditIdentity(session) !== null;

  const invalidateCreditRequests = useCallback(() => {
    creditGenerationRef.current += 1;
  }, []);

  const replaceSession = useCallback((next: SessionState) => {
    invalidateCreditRequests();
    sessionRef.current = next;
    setSession(next);
  }, [invalidateCreditRequests]);

  const refreshSession = useCallback(async () => {
    invalidateCreditRequests();
    try {
      const payload = await read<SessionPayload>("/session");
      replaceSession(resolveSession(payload));
    } catch (failure) {
      const message =
        failure instanceof Error ? failure.message : "无法读取会话状态，请刷新页面重试。";
      replaceSession({
        loading: false,
        authEnabled: true,
        authenticated: false,
        user: null,
        error: message,
      });
    }
  }, [invalidateCreditRequests, replaceSession]);

  const refreshCredits = useCallback(async () => {
    const before = sessionRef.current;
    const identity = creditIdentity(before);
    if (identity === null) return;
    const generation = creditGenerationRef.current;
    const requestId = ++creditRequestIdRef.current;
    latestCreditRequestRef.current = requestId;
    try {
      const credits = await read<CreditSummary>("/credits");
      if (
        generation !== creditGenerationRef.current ||
        requestId !== latestCreditRequestRef.current ||
        creditIdentity(sessionRef.current) !== identity
      )
        return;
      setSession((current) => {
        if (
          generation !== creditGenerationRef.current ||
          requestId !== latestCreditRequestRef.current ||
          creditIdentity(current) !== identity ||
          !current.user
        )
          return current;
        const next = { ...current, user: { ...current.user, credits } };
        sessionRef.current = next;
        return next;
      });
    } catch {
      // Credit refresh is supplementary. Keep the current user and session intact.
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    if (!creditRefreshEnabled) return;
    const interval = window.setInterval(() => {
      void refreshCredits();
    }, CREDIT_REFRESH_INTERVAL_MS);
    return () => window.clearInterval(interval);
  }, [creditRefreshEnabled, refreshCredits]);

  const login = useCallback(async (username: string, password: string): Promise<AuthUser> => {
    invalidateCreditRequests();
    const result = (await send("/auth/login", {
      username: username.trim(),
      password,
    })) as { authenticated?: boolean; user?: AuthUser };
    if (!result.authenticated || !result.user) {
      throw new ApiError(401, "登录返回状态异常，请重试。", "invalid_session");
    }
    replaceSession({
      loading: false,
      authEnabled: true,
      authenticated: true,
      user: result.user,
      error: "",
    });
    return result.user;
  }, [invalidateCreditRequests, replaceSession]);

  const logout = useCallback(async () => {
    invalidateCreditRequests();
    try {
      await send("/auth/logout", {});
    } finally {
      const current = sessionRef.current;
      replaceSession({
        loading: false,
        authEnabled: current.authEnabled,
        authenticated: false,
        user: null,
        error: "",
      });
    }
  }, [invalidateCreditRequests, replaceSession]);

  return {
    ...session,
    refreshSession,
    refreshCredits,
    login,
    logout,
  };
}
