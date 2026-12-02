import asyncio

from pleiad.orchestration.collaboration.errors import CollaborationStorageError
from pleiad.orchestration.collaboration.state import CollaborationState
from pleiad.orchestration.collaboration.store import CollaborationStore, validate_write
from pleiad.sessions.store import complete_owned
from psycopg import Connection, sql
from psycopg.rows import TupleRow
from pydantic import ValidationError

from canvas.infrastructure.persistence.pg_sdk._journal import PostgresJournal


class PostgresCollaborationStore(CollaborationStore):
    """Store each collaboration scope as one versioned PostgreSQL journal."""

    def __init__(self, conninfo: str, *, schema: str = "pleiad_canvas") -> None:
        self._journal = PostgresJournal(
            conninfo, schema, "pleiad_collaboration_journals", CollaborationStorageError
        )

    def initialize(self) -> None:
        """Create the collaboration journal table inside the configured schema."""
        self._journal.initialize(
            sql.SQL(
                "scope_id text PRIMARY KEY, revision bigint NOT NULL CHECK (revision >= 1), "
                "epoch bigint NOT NULL CHECK (epoch >= 1), payload text NOT NULL"
            )
        )

    def _load(self, connection: Connection[TupleRow], scope_id: str) -> CollaborationState | None:
        row = connection.execute(
            sql.SQL("SELECT revision, epoch, payload FROM {} WHERE scope_id = %s").format(
                self._journal.table
            ),
            (scope_id,),
        ).fetchone()
        if row is None:
            return None
        revision, epoch, payload = row
        try:
            state = CollaborationState.model_validate_json(payload)
        except ValidationError as error:
            raise CollaborationStorageError("Invalid collaboration journal.") from error
        if state.scope_id != scope_id or state.revision != revision or state.owner_epoch != epoch:
            raise CollaborationStorageError("Collaboration identity or version does not match its journal.")
        return state

    def _save(self, connection: Connection[TupleRow], state: CollaborationState) -> None:
        connection.execute(
            sql.SQL(
                """
                INSERT INTO {} (scope_id, revision, epoch, payload) VALUES (%s, %s, %s, %s)
                ON CONFLICT (scope_id) DO UPDATE
                SET revision = excluded.revision, epoch = excluded.epoch, payload = excluded.payload
                """
            ).format(self._journal.table),
            (state.scope_id, state.revision, state.owner_epoch, state.model_dump_json()),
        )

    def _read(self, scope_id: str) -> CollaborationState | None:
        with self._journal.transaction(f"Cannot read collaboration scope {scope_id}.") as connection:
            return self._load(connection, scope_id)

    async def read(self, scope_id: str) -> CollaborationState | None:
        """Read a detached committed scope without acquiring ownership."""
        return await complete_owned(asyncio.to_thread(self._read, scope_id))

    def _write(self, state: CollaborationState) -> None:
        with self._journal.transaction(f"Cannot write collaboration scope {state.scope_id}.") as connection:
            self._journal.lock(connection, state.scope_id)
            self._save(connection, validate_write(self._load(connection, state.scope_id), state))

    async def write(self, state: CollaborationState) -> None:
        """Commit the next revision only if its owner epoch is current."""
        await complete_owned(asyncio.to_thread(self._write, state))

    def _claim(self, scope_id: str, expected_epoch: int) -> CollaborationState:
        with self._journal.transaction(f"Cannot claim collaboration scope {scope_id}.") as connection:
            self._journal.lock(connection, scope_id)
            current = self._load(connection, scope_id)
            if current is None or current.owner_epoch != expected_epoch:
                raise CollaborationStorageError("Cannot acquire the requested collaboration owner epoch.")
            state = current.model_copy(
                update={"owner_epoch": expected_epoch + 1, "revision": current.revision + 1}
            )
            self._save(connection, state)
            return state

    async def claim(self, scope_id: str, expected_epoch: int) -> CollaborationState:
        """Fence a previous owner after the host has established exclusive ownership."""
        return await complete_owned(asyncio.to_thread(self._claim, scope_id, expected_epoch))
