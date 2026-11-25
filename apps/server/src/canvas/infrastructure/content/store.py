import hashlib
import io
import os
import re
import tempfile
import warnings
from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError

from canvas.domain.assets import AssetVersion
from canvas.domain.common import ImageMime
from canvas.domain.errors import CanvasError

MAX_UPLOAD = 25 * 1024 * 1024
MAX_PIXELS = 20_000_000
FORMATS: dict[str | None, ImageMime] = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}


@dataclass(frozen=True)
class PreparedImage:
    """Keep the immutable upload and a lossless orientation-normalized image."""

    original_hash: str
    normalized_hash: str
    mime: ImageMime
    original_size: tuple[int, int]
    normalized_size: tuple[int, int]


class ContentStore:
    """Install content-addressed files before product transactions reference them."""

    def __init__(self, root: Path) -> None:
        """Select the content-addressed storage root for this workspace."""
        self.root = root

    def install(self, data: bytes) -> str:
        """Atomically install immutable bytes and return their SHA-256 digest."""
        digest = hashlib.sha256(data).hexdigest()
        target = self.root / digest[:2] / digest
        target.parent.mkdir(parents=True, exist_ok=True)
        handle, temporary = tempfile.mkstemp(dir=target.parent, prefix="staging-")
        try:
            with os.fdopen(handle, "wb") as stream:
                stream.write(data)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, target)
        finally:
            Path(temporary).unlink(missing_ok=True)
        return digest

    def prepare(self, data: bytes, mime: str) -> PreparedImage:
        """Decode bounded image bytes and preserve a normalized PNG derivative.

        Args:
            data: Original uploaded bytes.
            mime: Declared upload media type.

        Returns:
            Content hashes and verified dimensions of both versions.

        Raises:
            CanvasError: If type, size, dimensions, or decoding are invalid.
        """
        if len(data) > MAX_UPLOAD:
            raise CanvasError(413, "upload_too_large", "Images must be at most 25 MiB.")
        if mime not in FORMATS.values():
            raise CanvasError(415, "unsupported_media", "Upload PNG, JPEG, or WebP images.")
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(io.BytesIO(data)) as image:
                    actual_mime = FORMATS.get(image.format)
                    if actual_mime is None or actual_mime != mime:
                        raise CanvasError(
                            415, "unsupported_media", "Declared type does not match image bytes."
                        )
                    if image.width * image.height > MAX_PIXELS or getattr(image, "n_frames", 1) != 1:
                        raise CanvasError(
                            413, "upload_too_large", "Use a still image of at most 20 megapixels."
                        )
                    original_size = image.size
                    image.load()
                    normalized = ImageOps.exif_transpose(image).convert("RGBA")
                    output = io.BytesIO()
                    normalized.save(output, format="PNG")
                    normalized_size = normalized.size
        except (UnidentifiedImageError, OSError, ValueError, SyntaxError) as error:
            raise CanvasError(415, "unsupported_media", "Image bytes could not be decoded.") from error
        except (Image.DecompressionBombError, Image.DecompressionBombWarning) as error:
            raise CanvasError(413, "upload_too_large", "Image pixel count exceeds the safe limit.") from error
        return PreparedImage(
            original_hash=self.install(data),
            normalized_hash=self.install(output.getvalue()),
            mime=actual_mime,
            original_size=original_size,
            normalized_size=normalized_size,
        )

    def read(self, version: AssetVersion) -> bytes:
        """Verify file integrity and exact dimensions before returning image bytes.

        Raises:
            CanvasError: If a referenced file is missing, corrupt, or mismatched.
        """
        data = self.read_blob(version.content_hash)
        try:
            with Image.open(io.BytesIO(data)) as image:
                image.load()
                if image.size != (version.width, version.height) or FORMATS.get(image.format) != version.mime:
                    raise CanvasError(409, "content_unavailable", "Image metadata verification failed.")
        except (OSError, ValueError, UnidentifiedImageError) as error:
            raise CanvasError(409, "content_unavailable", "Image content is missing or corrupt.") from error
        return data

    def _path(self, digest: str) -> Path:
        if re.fullmatch(r"[0-9a-f]{64}", digest) is None:
            raise CanvasError(409, "content_unavailable", "Content identity is invalid.")
        return self.root / digest[:2] / digest

    def read_blob(self, digest: str) -> bytes:
        """Read immutable content and verify its digest before exposing any bytes."""
        try:
            data = self._path(digest).read_bytes()
        except OSError as error:
            raise CanvasError(409, "content_unavailable", "Content is missing or unreadable.") from error
        if hashlib.sha256(data).hexdigest() != digest:
            raise CanvasError(409, "content_unavailable", "Content checksum verification failed.")
        return data

    def size(self, digest: str) -> int:
        """Read the installed size for bounded export admission."""
        try:
            return self._path(digest).stat().st_size
        except OSError as error:
            raise CanvasError(409, "content_unavailable", "Content is missing or unreadable.") from error
