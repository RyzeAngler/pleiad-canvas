import secrets
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from starlette.middleware.trustedhost import TrustedHostMiddleware

from app.core.exceptions import CanvasError
from app.core.middleware import BodyLimit
from app.domains.system.auth import AuthService, expected_origin


def install_security(
    app: FastAPI,
    token: str,
    auth: AuthService,
    allowed_hosts: list[str],
    *,
    ready: Callable[[], bool] | None = None,
) -> None:
    """Install the shared error envelope, same-origin CSRF protection, and role-based auth."""
    app.add_middleware(BodyLimit)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)

    @app.exception_handler(CanvasError)
    async def product_error(request: Request, error: CanvasError) -> JSONResponse:
        """Translate handled product failures into the shared error envelope."""
        return JSONResponse(
            status_code=error.status,
            content={
                "error": {
                    "code": error.code,
                    "message": error.message,
                    "details": error.details,
                    "request_id": request.state.request_id,
                }
            },
        )

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
        """Present validation reasons without reflecting potentially sensitive input."""
        return JSONResponse(
            status_code=422,
            content={
                "error": {
                    "code": "invalid_request",
                    "message": "Request does not satisfy the API contract.",
                    "details": {"fields": [".".join(map(str, item["loc"])) for item in error.errors()]},
                    "request_id": request.state.request_id,
                }
            },
        )

    @app.middleware("http")
    async def protect(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        """Validate same-origin writes, CSRF tokens, session cookies, and role permissions."""
        request.state.request_id = secrets.token_hex(8)
        path = request.url.path
        if ready is not None and path.startswith("/api/") and not ready():
            return await product_error(
                request, CanvasError(503, "workspace_owner_unavailable", "工作区暂时不可用。")
            )
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            expected = expected_origin(request)
            if origin is not None and origin != expected:
                return await product_error(
                    request, CanvasError(403, "forbidden_origin", "Use the same-origin app.")
                )
            if not secrets.compare_digest(request.headers.get("x-canvas-csrf", ""), token):
                return await product_error(
                    request, CanvasError(403, "forbidden_origin", "Refresh the local app session.")
                )

        user = await auth.resolve_user(request)
        if ready is not None and path.startswith("/api/") and not ready():
            return await product_error(
                request, CanvasError(503, "workspace_owner_unavailable", "工作区暂时不可用。")
            )
        request.state.user = user
        if auth.enabled and path.startswith("/api/") and not auth.is_public_api(path, request.method):
            if user is None:
                return await product_error(request, CanvasError(401, "unauthenticated", "请先登录工作台。"))
            if user.role == "guest" and not auth.is_guest_allowed(path, request.method):
                message = (
                    "当前账号对模型设置仅拥有只读权限。"
                    if auth.is_model_settings_path(path)
                    else "当前账号无权执行该操作。"
                )
                return await product_error(request, CanvasError(403, "forbidden_role", message))

        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Cache-Control"] = "no-store"
        return response
