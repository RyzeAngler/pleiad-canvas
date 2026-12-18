"""Golden test fixtures and external provider response snapshots."""

import json
from pathlib import Path
from typing import Any

from tests.fixtures.images import invalid_bytes, jpeg_exif_bytes, png_bytes

_SNAPSHOTS_PATH = Path(__file__).with_name("provider_snapshots.json")


def load_provider_snapshots() -> dict[str, Any]:
    """Load recorded external provider HTTP JSON snapshots."""
    return json.loads(_SNAPSHOTS_PATH.read_text(encoding="utf-8"))


__all__ = ["invalid_bytes", "jpeg_exif_bytes", "load_provider_snapshots", "png_bytes"]
