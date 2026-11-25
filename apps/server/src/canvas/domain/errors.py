from canvas.domain.common import JsonMap


class CanvasError(Exception):
    """Carry a product error that the HTTP boundary can present safely."""

    def __init__(self, status: int, code: str, message: str, details: JsonMap | None = None) -> None:
        """Bind a safe HTTP status, product error code, and presentation details."""
        self.status = status
        self.code = code
        self.message = message
        self.details = {} if details is None else details
        super().__init__(message)
