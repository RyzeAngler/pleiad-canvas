"""Public error envelope shared by JSON and binary HTTP endpoints."""

from pydantic import BaseModel, Field

from canvas.domain.common import JsonMap


class ErrorDetail(BaseModel):
    """Expose stable failure codes and safe context without provider secrets."""

    code: str
    message: str
    details: JsonMap = Field(default_factory=dict)
    request_id: str


class ErrorResponse(BaseModel):
    """Describe the error payload returned by handled request failures."""

    error: ErrorDetail
