"""Resolve bundled frontend assets without accepting arbitrary filesystem reads."""

from pathlib import Path

from canvas.domain.errors import CanvasError


class FrontendFiles:
    """Resolve static assets and SPA navigation within the configured build directory."""

    def __init__(self, root: Path) -> None:
        """Retain the configured frontend artifact directory."""
        self.root = root.resolve()

    def resolve(self, path: str) -> Path:
        """Return a contained file or the SPA entry point for a client navigation."""
        if path.startswith("api/"):
            raise CanvasError(404, "resource_not_found", "API route does not exist.")
        candidate = (self.root / path).resolve()
        if not candidate.is_relative_to(self.root):
            raise CanvasError(404, "resource_not_found", "Resource does not exist.")
        if candidate.is_file():
            return candidate
        index = self.root / "index.html"
        if not index.is_file():
            raise CanvasError(
                503, "frontend_unavailable", "Build the frontend with npm --prefix apps/web run build."
            )
        return index
