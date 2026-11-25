from typing import Literal, Self

from pydantic import (
    Field,
    JsonValue,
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
    created_at: str = Field(default_factory=now)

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
        return type(self).model_validate(
            {
                **self.model_dump(),
                **changes,
                "state": state,
                "revision": self.revision + 1,
            }
        )
