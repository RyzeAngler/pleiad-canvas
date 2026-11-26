from typing import Literal, Self

from pydantic import (
    AwareDatetime,
    Field,
    JsonValue,
    model_validator,
)

from canvas.domain.common import JsonMap, Record, now

type ExecutionState = Literal[
    "queued",
    "running",
    "waiting_input",
    "waiting_children",
    "blocked",
    "cancelling",
    "succeeded",
    "partial",
    "failed",
    "cancelled",
]


TRANSITIONS: dict[str, set[str]] = {
    "queued": {"running", "cancelling"},
    "running": {
        "waiting_input",
        "waiting_children",
        "blocked",
        "succeeded",
        "partial",
        "failed",
        "cancelling",
    },
    "waiting_input": {"queued", "cancelling", "succeeded"},
    "waiting_children": {"queued", "cancelling"},
    "blocked": {"queued", "cancelling"},
    "cancelling": {"cancelled", "blocked", "succeeded", "failed", "partial"},
}


class Execution(Record):
    """Own a durable conversation invocation with frozen product input."""

    execution_id: str
    project_id: str
    kind: Literal["conversation"] = "conversation"
    state: ExecutionState = "queued"
    revision: int = Field(default=1, ge=1)
    message_id: str
    input_snapshot: JsonMap
    invocation_id: str
    run_id: str | None = None
    reason: str | None = None
    usage: JsonMap | None = None
    model_configuration_id: str | None = None
    model_binding_fingerprint: str | None = None
    vision_configuration_id: str | None = None
    vision_binding_fingerprint: str | None = None
    image_configuration_id: str | None = None
    image_binding_fingerprint: str | None = None
    started_at: AwareDatetime | None = None
    finished_at: AwareDatetime | None = None
    created_at: str = Field(default_factory=now)

    @model_validator(mode="after")
    def validate_timestamps(self) -> Self:
        """Reject persisted execution intervals whose end precedes their start."""
        if (
            self.started_at is not None
            and self.finished_at is not None
            and self.finished_at < self.started_at
        ):
            raise ValueError("Execution completion cannot precede its start")
        return self

    def record_start(self, run_id: str, started_at: str) -> Self:
        """Bind the accepted SDK run and its durable admission timestamp."""
        if self.state not in {"running", "cancelling"}:
            raise ValueError("Only an active execution can record an SDK start")
        if self.run_id is not None and self.run_id != run_id:
            raise ValueError("Execution run identity cannot change")
        return type(self).model_validate(
            {
                **self.model_dump(),
                "run_id": run_id,
                "started_at": started_at,
                "revision": self.revision + 1,
            }
        )

    def transition(self, state: ExecutionState, **changes: JsonValue) -> Self:
        """Apply a legal product state transition.

        Args:
            state: Requested next state.
            **changes: Validated updated execution fields.

        Returns:
            A new immutable execution revision.

        Raises:
            ValueError: If the transition or updated record is invalid.
        """
        if state not in TRANSITIONS.get(self.state, set()):
            raise ValueError(f"Illegal execution transition: {self.state} -> {state}")
        if state in {"succeeded", "partial", "failed", "cancelled"}:
            changes.setdefault("finished_at", now())
        return type(self).model_validate(
            {
                **self.model_dump(),
                **changes,
                "state": state,
                "revision": self.revision + 1,
            }
        )
