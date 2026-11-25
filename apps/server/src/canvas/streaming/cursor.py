"""Bounded, project-scoped positions in the original product and SDK journals."""

import base64
import binascii
import json
import zlib
from dataclasses import dataclass, field


class InvalidCursor(ValueError):
    """A stream must obtain a fresh snapshot before it can safely resume."""


@dataclass
class ProjectCursor:
    """Retain only the latest observed Run per sequential SDK Session."""

    project_id: str
    product: int = 0
    sessions: dict[str, tuple[str, int]] = field(default_factory=dict)

    def encode(self) -> str:
        """Compress the opaque SSE identifier without copying any event data."""
        raw = json.dumps([1, self.project_id, self.product, self.sessions], separators=(",", ":")).encode()
        return "v1." + base64.urlsafe_b64encode(zlib.compress(raw)).decode().rstrip("=")

    @classmethod
    def decode(cls, value: str, project_id: str) -> "ProjectCursor":
        """Reject malformed, oversized and cross-project reconnect positions."""
        try:
            if not value.startswith("v1.") or len(value) > 16000:
                raise InvalidCursor("Invalid stream cursor")
            decoder = zlib.decompressobj()
            raw = decoder.decompress(base64.urlsafe_b64decode(value[3:] + "=" * (-len(value[3:]) % 4)), 65537)
            if len(raw) > 65536 or not decoder.eof or decoder.unused_data:
                raise InvalidCursor("Invalid stream cursor")
            version, owner, product, sessions = json.loads(raw)
            if version != 1 or owner != project_id or type(product) is not int or product < 0:
                raise InvalidCursor("Stream cursor does not belong to this project")
            if not isinstance(sessions, dict) or len(sessions) > 256:
                raise InvalidCursor("Invalid stream cursor")
            positions = {}
            for session_id, position in sessions.items():
                if (
                    not isinstance(session_id, str)
                    or not session_id
                    or len(session_id) > 256
                    or not isinstance(position, list)
                    or len(position) != 2
                    or not isinstance(position[0], str)
                    or not position[0]
                    or len(position[0]) > 256
                    or type(position[1]) is not int
                    or position[1] < 0
                ):
                    raise InvalidCursor("Invalid stream cursor")
                positions[session_id] = (position[0], position[1])
            return cls(project_id, product, positions)
        except (ValueError, TypeError, KeyError, binascii.Error, zlib.error) as error:
            raise InvalidCursor("Invalid stream cursor") from error
