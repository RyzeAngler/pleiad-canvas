"""Runtime ownership contract and adapter for the local workspace lock."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from pathlib import Path
from typing import Protocol

from app.agents.runtime.host import WorkspaceLock


class OwnerLock(Protocol):
    """Hold exclusive ownership while the runtime is serving requests."""

    @property
    def ready(self) -> bool:
        """Report whether runtime ownership is still available."""
        ...

    def hold(self) -> AbstractAsyncContextManager[None]:
        """Acquire ownership for an application lifespan."""
        ...

    async def wait_for_loss(self) -> None:
        """Wait until held ownership is no longer valid."""
        ...


class WorkspaceOwnerLock:
    """Protect local files and, when configured, the workspace's remote state."""

    def __init__(self, workspace: Path, database_lock: OwnerLock | None = None) -> None:
        self._lock = WorkspaceLock(workspace)
        self._database_lock = database_lock

    @property
    def ready(self) -> bool:
        """Report whether the file lock and any database lock are held."""
        return self._lock.stream is not None and (self._database_lock is None or self._database_lock.ready)

    @asynccontextmanager
    async def hold(self) -> AsyncIterator[None]:
        """Acquire workspace ownership until the runtime finishes cleanup."""
        self._lock.acquire()
        try:
            if self._database_lock is None:
                yield
            else:
                async with self._database_lock.hold():
                    yield
        finally:
            self._lock.release()

    async def wait_for_loss(self) -> None:
        """Wait for remote ownership loss while the local descriptor stays held."""
        if self._database_lock is None:
            await asyncio.Future[None]()
        else:
            await self._database_lock.wait_for_loss()
