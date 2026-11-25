from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from canvas.infrastructure.content.store import MAX_UPLOAD


class BodyLimitExceeded(Exception):
    """Interrupt body consumption before an oversized request can exhaust local storage."""


class BodyLimit:
    """Bound actual streamed bytes as well as the declared HTTP content length."""

    def __init__(self, app: ASGIApp) -> None:
        """Wrap the downstream ASGI application with bounded body consumption."""
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        """Enforce upload and JSON request limits without buffering an unbounded body."""
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        limit = MAX_UPLOAD + 65536 if scope["path"].endswith("/uploads") else 1024 * 1024
        headers = Headers(scope=scope)
        declared = headers.get("content-length")
        total = 0
        exceeded = False

        async def bounded_receive() -> Message:
            """Count actual bytes before handing chunks to a request body parser."""
            nonlocal total, exceeded
            message = await receive()
            if message["type"] == "http.request":
                total += len(message.get("body", b""))
                if total > limit:
                    exceeded = True
                    raise BodyLimitExceeded()
            return message

        async def bounded_send(message: Message) -> None:
            """Give the size-limit response exclusive ownership after an oversized chunk."""
            if not exceeded:
                await send(message)

        try:
            if declared is not None:
                if not declared.isascii() or not declared.isdecimal() or len(declared) > 19:
                    await JSONResponse(
                        {"error": {"code": "invalid_request", "message": "Invalid Content-Length."}},
                        status_code=400,
                    )(scope, receive, send)
                    return
                if int(declared) > limit:
                    raise BodyLimitExceeded()
            await self.app(scope, bounded_receive, bounded_send)
        except BodyLimitExceeded:
            exceeded = True
        if exceeded:
            response = JSONResponse(
                {
                    "error": {
                        "code": "upload_too_large",
                        "message": "Request body exceeds the supported limit.",
                        "details": {"max_request_bytes": limit},
                        "request_id": scope.get("state", {}).get("request_id"),
                    }
                },
                status_code=413,
            )
            await response(scope, receive, send)
