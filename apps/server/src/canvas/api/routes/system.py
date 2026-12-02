from typing import cast

from fastapi import APIRouter, Request, Response

from canvas.api.auth import SESSION_COOKIE, AuthService
from canvas.application.credits.service import CreditService
from canvas.application.model_settings.service import ModelManagement
from canvas.application.projects.service import Projects
from canvas.contracts.http.auth import (
    CreditSummary,
    HealthResponse,
    LoginRequest,
    LoginResponse,
    LogoutResponse,
    SessionResponse,
)
from canvas.contracts.http.responses import Receipt
from canvas.domain.common import Identifier, JsonMap
from canvas.domain.errors import CanvasError
from canvas.infrastructure.content.store import MAX_PIXELS, MAX_UPLOAD


def system_router(
    projects: Projects,
    management: ModelManagement,
    token: str,
    auth: AuthService,
    credits: CreditService,
) -> APIRouter:
    """Expose system, health, and authentication endpoints through shared application services."""
    router = APIRouter()

    @router.get("/api/v1/health", response_model=HealthResponse)
    def health() -> HealthResponse:
        """Report container liveness for CloudBase Run health checks."""
        return HealthResponse(status="ok")

    @router.get("/api/v1/session", response_model=SessionResponse)
    def session_info(request: Request) -> SessionResponse:
        """Return the same-origin CSRF token together with verified session identity."""
        user = auth.user_for_request(request)
        return SessionResponse(
            csrf_token=token,
            auth_enabled=auth.enabled,
            authenticated=user is not None,
            user=user,
        )

    @router.post("/api/v1/auth/login", response_model=LoginResponse)
    def login(command: LoginRequest, request: Request, response: Response) -> LoginResponse:
        """Authenticate an account and issue a signed HttpOnly session cookie."""
        user = auth.authenticate(command.username, command.password, request)
        response.set_cookie(
            key=SESSION_COOKIE,
            value=auth.issue_token(user),
            max_age=auth.ttl_seconds,
            httponly=True,
            samesite="lax",
            secure=auth.should_use_secure_cookie(request),
            path="/",
        )
        return LoginResponse(authenticated=True, user=user)

    @router.post("/api/v1/auth/logout", response_model=LogoutResponse)
    def logout(request: Request, response: Response) -> LogoutResponse:
        """Clear the active HttpOnly session cookie."""
        response.delete_cookie(
            key=SESSION_COOKIE,
            httponly=True,
            samesite="lax",
            secure=auth.should_use_secure_cookie(request),
            path="/",
        )
        return LogoutResponse(authenticated=False)

    @router.get("/api/v1/credits", response_model=CreditSummary)
    def credit_summary(request: Request) -> CreditSummary:
        """Return the current account model-credit balance and unit costs."""
        user = auth.user_for_request(request)
        if user is None:
            raise CanvasError(401, "unauthenticated", "请先登录工作台。")
        return credits.summary(user)

    @router.get("/api/v1/capabilities")
    def capabilities(request: Request) -> JsonMap:
        """Expose configured capabilities and concrete input limits without secrets."""
        bindings = management.bindings()
        roles = cast(dict[str, bool], bindings["configured_roles"])
        return {
            "configuration_sequence": bindings["configuration_sequence"],
            "conversation": roles["text"] or request.app.state.owner.coordinator.agent is not None,
            "vision": roles["vision"],
            "image_generation": roles["image"],
            "image_editing": roles["image"],
            "export": True,
            "configured_roles": {
                "text": roles["text"],
                "vision": roles["vision"],
                "image": roles["image"],
            },
            "max_upload_bytes": MAX_UPLOAD,
            "max_image_pixels": MAX_PIXELS,
        }

    @router.get("/api/v1/commands/{command_id}")
    def command_receipt(command_id: Identifier) -> Receipt:
        """Recover a committed command after a transport interruption."""
        return projects.receipt(command_id)

    return router
