from typing import Literal

from pydantic import BaseModel, Field

AuthRole = Literal["admin", "guest"]


class CreditSummary(BaseModel):
    """Expose the current account budget without leaking ledger entries."""

    unlimited: bool
    total: int | None = Field(default=None, ge=0)
    used: int = Field(ge=0)
    remaining: int | None = Field(default=None, ge=0)
    cost_turn: int = Field(ge=0)
    cost_image: int = Field(ge=0)


class AuthPermissions(BaseModel):
    """Explicit capability flags derived from the signed-in role."""

    can_create: bool
    can_edit: bool
    can_export: bool
    can_view_models: bool
    can_manage_models: bool


class AuthUser(BaseModel):
    """Public identity returned to the workspace after cookie verification."""

    username: str
    display_name: str
    role: AuthRole
    role_title: str
    permissions: AuthPermissions
    credits: CreditSummary


class SessionResponse(BaseModel):
    """Bootstrap payload combining CSRF protection with current auth state."""

    csrf_token: str
    auth_enabled: bool
    authenticated: bool
    user: AuthUser | None = None


class LoginRequest(BaseModel):
    """Credentials submitted from the landing-page login modal."""

    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=256)


class LoginResponse(BaseModel):
    """Successful sign-in envelope accompanied by an HttpOnly session cookie."""

    authenticated: bool
    user: AuthUser


class LogoutResponse(BaseModel):
    """Sign-out confirmation after clearing the HttpOnly session cookie."""

    authenticated: bool


class HealthResponse(BaseModel):
    """Lightweight liveness response for CloudBase container health probes."""

    status: Literal["ok"]
