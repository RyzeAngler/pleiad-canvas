"""Keep PostgreSQL runtime ownership on one dedicated database connection."""

import asyncio
import hashlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from psycopg import AsyncConnection, Error
from psycopg.rows import TupleRow

from canvas.infrastructure.persistence.postgres import validate_postgres_schema


class PostgresOwnerLock:
    """Admit one runtime owner per PostgreSQL database and Canvas schema."""

    def __init__(self, conninfo: str, schema: str) -> None:
        self._conninfo = conninfo
        schema = validate_postgres_schema(schema)
        digest = hashlib.sha256(f"pleiad-canvas:owner:{schema}".encode()).digest()
        # The two-int advisory key space is separate from the product write locks.
        self._key = (
            int.from_bytes(digest[:4], "big") & 0x7FFFFFFF,
            int.from_bytes(digest[4:8], "big") & 0x7FFFFFFF,
        )
        self._connection: AsyncConnection[TupleRow] | None = None
        self._ready = False

    @property
    def ready(self) -> bool:
        """Report whether our dedicated connection last verified the lock."""
        return self._ready and self._connection is not None and not self._connection.closed

    @asynccontextmanager
    async def hold(self) -> AsyncIterator[None]:
        """Take the session lock for the full lifetime of the runtime."""
        if self._connection is not None:
            raise RuntimeError("PostgreSQL ownership is already held by this lock")
        try:
            connection = await AsyncConnection.connect(self._conninfo, autocommit=True)
        except (Error, TimeoutError):
            raise RuntimeError("Cannot connect to PostgreSQL for Canvas ownership") from None

        try:
            try:
                async with asyncio.timeout(5):
                    cursor = await connection.execute(
                        "SELECT pg_catalog.pg_try_advisory_lock(%s, %s)", self._key
                    )
                    acquired = await cursor.fetchone()
                    if not acquired or not acquired[0]:
                        raise RuntimeError("Another Canvas owner is using this PostgreSQL schema")
                    if not await self._verify(connection):
                        raise RuntimeError(
                            "Canvas ownership requires a direct or session-pooled PostgreSQL connection"
                        )
            except (Error, TimeoutError):
                raise RuntimeError("Cannot acquire PostgreSQL ownership for Canvas") from None
            self._connection = connection
            self._ready = True
            try:
                yield
            finally:
                release = self.ready
                self._ready = False
                self._connection = None
                if release:
                    await self._unlock(connection)
        finally:
            await connection.close()

    async def wait_for_loss(self) -> None:
        """Mark the owner unavailable when the held session stops proving ownership."""
        connection = self._connection
        if connection is None:
            raise RuntimeError("PostgreSQL ownership must be acquired before monitoring")
        while True:
            await asyncio.sleep(1)
            try:
                async with asyncio.timeout(5):
                    if await self._verify(connection):
                        continue
            except (Error, TimeoutError):
                pass
            self._ready = False
            return

    async def _verify(self, connection: AsyncConnection[TupleRow]) -> bool:
        """Verify the advisory key belongs to the current database session."""
        cursor = await connection.execute(
            "SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_locks WHERE locktype = 'advisory' AND granted "
            "AND pid = pg_catalog.pg_backend_pid() AND database = (SELECT oid FROM pg_catalog.pg_database "
            "WHERE datname = pg_catalog.current_database()) "
            "AND classid = %s::oid AND objid = %s::oid AND objsubid = 2)",
            self._key,
        )
        row = await cursor.fetchone()
        return bool(row and row[0])

    async def _unlock(self, connection: AsyncConnection[TupleRow]) -> None:
        """Return a pooled session without leaving the advisory lock behind."""
        try:
            async with asyncio.timeout(5):
                await connection.execute("SELECT pg_catalog.pg_advisory_unlock(%s, %s)", self._key)
        except (Error, TimeoutError):
            pass  # Closing the connection also releases the lock.
