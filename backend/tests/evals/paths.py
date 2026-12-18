"""Name disposable evaluation artifacts independently of the process directory."""

from datetime import UTC, datetime
from pathlib import Path
from uuid import uuid4

from app.core.config import Settings


def evaluation_directory(suite: str) -> Path:
    """Return a unique, readable directory without creating it before opt-in."""
    run_id = f"{datetime.now(UTC):%Y%m%dT%H%M%SZ}-{suite}-{uuid4().hex[:8]}"
    return Settings.load().artifact_root / "evaluations" / run_id
