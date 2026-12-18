"""Notify observers of committed events within one project."""

import asyncio
from contextlib import suppress

from pleiad.events.contracts import Event


class ProjectUpdates:
    """Keep independent wakeups without copying event payloads or execution state."""

    def __init__(self) -> None:
        self.revisions: dict[str, int] = {}
        self.conditions: dict[str, asyncio.Condition] = {}

    def revision(self, project_id: str) -> int:
        """Return a project's latest notification position."""
        return self.revisions.get(project_id, 0)

    async def notify(self, project_id: str, event: Event) -> None:
        """Wake only this project's subscribers after the Runner persists an event."""
        self.revisions[project_id] = self.revision(project_id) + 1
        condition = self.conditions.get(project_id)
        if condition is not None:
            async with condition:
                condition.notify_all()

    async def wait(self, project_id: str, revision: int, timeout: float = 0.5) -> None:
        """Prevent lost wakeups and periodically discover product-only changes."""
        condition = self.conditions.setdefault(project_id, asyncio.Condition())
        async with condition:
            with suppress(TimeoutError):
                await asyncio.wait_for(
                    condition.wait_for(lambda: self.revision(project_id) != revision), timeout
                )
