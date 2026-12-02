"""Resolve persistence configuration at the application composition boundary."""

import os
from dataclasses import dataclass, field
from pathlib import Path

from psycopg import ProgrammingError
from psycopg.conninfo import conninfo_to_dict, make_conninfo

from canvas.infrastructure.persistence.postgres import validate_postgres_schema


@dataclass(frozen=True)
class PostgresSettings:
    """Configuration for the database shared by product and SDK stores."""

    conninfo: str = field(repr=False)
    schema: str = "pleiad_canvas"

    @classmethod
    def from_env(cls) -> "PostgresSettings | None":
        """Load PostgreSQL only when explicitly selected."""
        backend = os.environ.get("CANVAS_DATABASE_BACKEND", "sqlite").strip().lower()
        if backend == "sqlite":
            return None
        if backend != "postgresql":
            raise ValueError("CANVAS_DATABASE_BACKEND must be sqlite or postgresql")

        conninfo = os.environ.get("CANVAS_DATABASE_URL", "").strip()
        if not conninfo:
            raise ValueError("CANVAS_DATABASE_URL is required for PostgreSQL")
        try:
            parameters = conninfo_to_dict(conninfo)
        except (ProgrammingError, ValueError):
            raise ValueError("CANVAS_DATABASE_URL must be a valid PostgreSQL connection string") from None
        if not parameters.get("dbname"):
            raise ValueError("CANVAS_DATABASE_URL must name a PostgreSQL database")
        if "connect_timeout" not in parameters and not os.environ.get("PGCONNECT_TIMEOUT"):
            conninfo = make_conninfo(conninfo, connect_timeout=5)

        schema = os.environ.get("CANVAS_DATABASE_SCHEMA", cls.schema).strip()
        return cls(conninfo=conninfo, schema=validate_postgres_schema(schema))


@dataclass(frozen=True)
class Settings:
    """Filesystem locations and the selected database for a Canvas workspace."""

    project_root: Path
    workspace: Path
    web_dist: Path
    artifact_root: Path
    postgres: PostgresSettings | None = None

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
            postgres=PostgresSettings.from_env(),
        )
