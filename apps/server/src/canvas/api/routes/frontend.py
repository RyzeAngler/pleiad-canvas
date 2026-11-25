from fastapi import APIRouter
from fastapi.responses import FileResponse

from canvas.infrastructure.content.frontend import FrontendFiles


def frontend_router(files: FrontendFiles) -> APIRouter:
    """Expose frontend operations through the shared application services."""
    router = APIRouter()

    @router.get("/{path:path}", include_in_schema=False)
    def frontend(path: str) -> FileResponse:
        """Serve the built same-origin frontend, preserving client-side deep links."""
        return FileResponse(files.resolve(path))

    return router
