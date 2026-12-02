import asyncio
from collections.abc import Callable

from pleiad.sessions.errors import SessionConflictError, SessionDataCorruptedError, SessionStorageError
from pleiad.sessions.state import SessionState
from pleiad.sessions.store import SessionStore, complete_owned, descendant_session_ids
from psycopg import Connection, sql
from psycopg.rows import TupleRow
from pydantic import ValidationError

from canvas.infrastructure.persistence.pg_sdk._journal import PostgresJournal


def _decode_session(session_id: str, revision: int, payload: str) -> SessionState:
    try:
        state = SessionState.model_validate_json(payload)
    except ValidationError as error:
        raise SessionDataCorruptedError("The persisted Session journal is invalid.") from error
    if state.session_id != session_id or state.revision != revision:
        raise SessionDataCorruptedError("Session identity or revision does not match its stored row.")
    return state


class PostgresSessionStore(SessionStore):
    """Persist Pleiad Session transitions in PostgreSQL."""

    def __init__(self, conninfo: str, *, schema: str = "pleiad_canvas") -> None:
        self._journal = PostgresJournal(conninfo, schema, "pleiad_session_journals", SessionStorageError)

    def initialize(self) -> None:
        """Create the Session journal table inside the configured schema."""
        self._journal.initialize(
            sql.SQL(
                "session_id text PRIMARY KEY, revision bigint NOT NULL CHECK (revision >= 0), "
                "payload text NOT NULL"
            )
        )

    def _load(self, connection: Connection[TupleRow], session_id: str) -> SessionState:
        row = connection.execute(
            sql.SQL("SELECT revision, payload FROM {} WHERE session_id = %s").format(self._journal.table),
            (session_id,),
        ).fetchone()
        if row is None:
            return SessionState(session_id=session_id)
        return _decode_session(session_id, row[0], row[1])

    def _transact[T](self, session_id: str, mutation: Callable[[SessionState], tuple[SessionState, T]]) -> T:
        with self._journal.transaction(f"Session transaction failed for {session_id}.") as connection:
            self._journal.lock(connection, session_id)
            state = self._load(connection, session_id)
            updated, result = mutation(state)
            if updated.session_id != session_id:
                raise SessionConflictError("A transaction cannot change its Session identity.")
            if updated != state:
                connection.execute(
                    sql.SQL(
                        """
                        INSERT INTO {} (session_id, revision, payload) VALUES (%s, %s, %s)
                        ON CONFLICT (session_id) DO UPDATE
                        SET revision = excluded.revision, payload = excluded.payload
                        """
                    ).format(self._journal.table),
                    (session_id, updated.revision, updated.model_dump_json()),
                )
            return result

    async def transact[T](
        self, session_id: str, mutation: Callable[[SessionState], tuple[SessionState, T]]
    ) -> T:
        """Settle the SDK transition before propagating caller cancellation."""
        return await complete_owned(asyncio.to_thread(self._transact, session_id, mutation))

    def _snapshot(self, session_id: str) -> SessionState:
        with self._journal.transaction(f"Session read failed for {session_id}.") as connection:
            return self._load(connection, session_id)

    async def snapshot(self, session_id: str) -> SessionState:
        """Read a detached committed Session snapshot."""
        return await complete_owned(asyncio.to_thread(self._snapshot, session_id))

    def _delete(self, session_id: str) -> None:
        with self._journal.transaction(f"Session deletion failed for {session_id}.") as connection:
            self._journal.lock(connection, session_id)
            if self._load(connection, session_id).current_run_id is not None:
                raise SessionConflictError("A Session with active or paused work cannot be deleted.")
            connection.execute(
                sql.SQL("DELETE FROM {} WHERE session_id = %s").format(self._journal.table), (session_id,)
            )

    async def delete(self, session_id: str) -> None:
        """Remove a stopped Session and preserve active work."""
        await complete_owned(asyncio.to_thread(self._delete, session_id))

    def _descendant_sessions(self, parent_run_ids: tuple[str, ...]) -> tuple[str, ...]:
        with self._journal.transaction("Session descendant lookup failed.") as connection:
            rows = connection.execute(
                sql.SQL("SELECT session_id, revision, payload FROM {}").format(self._journal.table)
            )
            states = tuple(
                _decode_session(identity, revision, payload) for identity, revision, payload in rows
            )
            return descendant_session_ids(states, parent_run_ids)

    async def descendant_sessions(self, parent_run_ids: tuple[str, ...]) -> tuple[str, ...]:
        """Resolve recursive Session ownership from a single committed database snapshot."""
        return await complete_owned(asyncio.to_thread(self._descendant_sessions, parent_run_ids))
