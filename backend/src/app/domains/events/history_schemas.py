from pydantic import Field

from app.core.types import Record
from app.domains.events.schemas import RunEvent


class RunEventPage(Record):
    """Page a bounded journal window; an exhausted cursor can open a newer tail window."""

    events: list[RunEvent]
    next_cursor: str = Field(min_length=1)
    has_more: bool
