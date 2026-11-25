import secrets
from collections.abc import Awaitable, Callable

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from starlette.middleware.trustedhost import TrustedHostMiddleware

from canvas.api.middleware import BodyLimit
from canvas.domain.errors import CanvasError


def install_security(app: FastAPI, token: str) -> None:
    """Install the shared error envelope and same-origin request protection."""
    app.add_middleware(BodyLimit)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "[::1]", "testserver"])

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
        """Validate same-origin writes and require a host-generated CSRF token."""
        request.state.request_id = secrets.token_hex(8)
        if request.method not in {"GET", "HEAD", "OPTIONS"}:
            origin = request.headers.get("origin")
            expected = str(request.base_url).rstrip("/")
            if origin is not None and origin != expected:
                return await product_error(
                    request, CanvasError(403, "forbidden_origin", "Use the same-origin app.")
                )
            if not secrets.compare_digest(request.headers.get("x-canvas-csrf", ""), token):
                return await product_error(
                    request, CanvasError(403, "forbidden_origin", "Refresh the local app session.")
                )
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Cache-Control"] = "no-store"
        return response
