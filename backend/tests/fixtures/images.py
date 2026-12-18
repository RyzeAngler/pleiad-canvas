"""Golden binary image fixtures for deterministic upload, EXIF, and Pillow tests."""

import io

from PIL import Image


def png_bytes(width: int = 512, height: int = 512, color: tuple[int, int, int] = (32, 96, 160)) -> bytes:
    """Create a valid RGB PNG image payload."""
    image = Image.new("RGB", (width, height), color)
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def jpeg_exif_bytes(width: int = 40, height: int = 20, orientation: int = 6) -> bytes:
    """Create a valid JPEG payload with an EXIF orientation tag."""
    image = Image.new("RGB", (width, height), (200, 48, 48))
    output = io.BytesIO()
    exif = image.getexif()
    exif[274] = orientation
    image.save(output, format="JPEG", exif=exif)
    return output.getvalue()


def invalid_bytes() -> bytes:
    """Return corrupted non-image bytes for negative upload validation."""
    return b"not-a-valid-image-binary-payload-0000"
