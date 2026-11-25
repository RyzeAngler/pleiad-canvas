"""Resolve workspace paths once at the application composition boundary."""

import os
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Settings:
    """Concrete filesystem locations shared by the server and local evaluation tools."""

    project_root: Path
    workspace: Path
    web_dist: Path
    artifact_root: Path

    @classmethod
    def load(cls, workspace: Path | None = None) -> "Settings":
        """Keep legacy data readable while making defaults independent of the process cwd."""
        source_parents = Path(__file__).resolve().parents
        source_root = source_parents[5] if len(source_parents) > 5 else None
        if "CANVAS_PROJECT_ROOT" in os.environ:
            project_root = Path(os.environ["CANVAS_PROJECT_ROOT"]).expanduser().resolve()
        elif source_root is not None and (source_root / "apps" / "server" / "src" / "canvas").is_dir():
            project_root = source_root
        else:
            # An installed wheel must never place mutable data beside site-packages.
            project_root = Path.home() / ".local" / "share" / "pleiad-canvas"

        def configured(name: str, default: Path) -> Path:
            value = Path(os.environ[name]).expanduser() if name in os.environ else default
            return (value if value.is_absolute() else project_root / value).resolve()

        return cls(
            project_root=project_root,
            workspace=(
                workspace.expanduser().resolve()
                if workspace is not None
                else configured("CANVAS_DATA_DIR", project_root / "data")
            ),
            web_dist=configured("CANVAS_WEB_DIR", project_root / "apps" / "web" / "dist"),
            artifact_root=configured("CANVAS_ARTIFACT_DIR", project_root / "var" / "artifacts"),
        )
