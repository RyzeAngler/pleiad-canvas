export type AuthRole = "admin" | "guest";

export interface CreditSummary {
  unlimited: boolean;
  total: number | null;
  used: number;
  remaining: number | null;
  cost_turn: number;
  cost_image: number;
}

export interface AuthPermissions {
  can_create: boolean;
  can_edit: boolean;
  can_export: boolean;
  can_view_models: boolean;
  can_manage_models: boolean;
}

export interface AuthUser {
  username: string;
  display_name: string;
  role: AuthRole;
  role_title: string;
  permissions: AuthPermissions;
  credits: CreditSummary;
}

export interface SessionPayload {
  csrf_token: string;
  auth_enabled?: boolean;
  authenticated?: boolean;
  user?: AuthUser | null;
}

export interface SessionState {
  loading: boolean;
  authEnabled: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  error: string;
}

export const LOCAL_OPEN_USER: AuthUser = {
  username: "local",
  display_name: "本地工作台",
  role: "admin",
  role_title: "管理员",
  permissions: {
    can_create: true,
    can_edit: true,
    can_export: true,
    can_view_models: true,
    can_manage_models: true,
  },
  credits: {
    unlimited: true,
    total: null,
    used: 0,
    remaining: null,
    cost_turn: 0,
    cost_image: 0,
  },
};
