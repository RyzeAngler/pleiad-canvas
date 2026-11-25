from typing import Literal

from pydantic import (
    Field,
)

from canvas.domain.common import NonBlank, Record, now


class AgentTask(Record):
    """Project one collaborative Work while retaining its member and Session identities."""

    role: Literal["text", "vision"] = "text"

    task_id: str
    project_id: str
    execution_id: str
    title: NonBlank
    instructions: str
    image_version_ids: list[str] = Field(default_factory=list)
    state: Literal[
        "accepted", "running", "paused", "stopping", "succeeded", "failed", "cancelled", "blocked"
    ] = "accepted"
    scope_id: str | None = None
    member_id: str | None = None
    session_id: str | None = None
    revision: int = 1
    run_id: str | None = None
    output: str | None = None
    reason: str | None = None
    created_at: str = Field(default_factory=now)
