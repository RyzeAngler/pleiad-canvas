from collections.abc import Callable, Iterator
from contextlib import contextmanager
from hashlib import blake2b

from psycopg import Connection, Error, IsolationLevel, sql
from psycopg.rows import TupleRow


class PostgresJournal:
    """Own short PostgreSQL transactions for one SDK journal table."""

    def __init__(
        self, conninfo: str, schema: str, table: str, storage_error: Callable[[str], Exception]
    ) -> None:
        self._conninfo = conninfo
        self._namespace = (schema, table)
        self._storage_error = storage_error
        self.table = sql.Identifier(schema, table)

    @contextmanager
    def transaction(self, failure: str) -> Iterator[Connection[TupleRow]]:
        """Settle an isolated transaction and report failures using the SDK error type."""
        try:
            with Connection.connect(self._conninfo) as connection:
                # After a writer waits for its lock, the SELECT must see the prior writer's commit.
                connection.isolation_level = IsolationLevel.READ_COMMITTED
                yield connection
        except (Error, OSError) as error:
            raise self._storage_error(failure) from error

    def lock(self, connection: Connection[TupleRow], identity: str | None) -> None:
        """Serialize writers even when there is no row to lock yet."""
        digest = blake2b(repr((*self._namespace, identity)).encode(), digest_size=8).digest()
        lock_key = int.from_bytes(digest, "big", signed=True)
        connection.execute("SELECT pg_catalog.pg_advisory_xact_lock(%s)", (lock_key,))

    def initialize(self, columns: sql.SQL) -> None:
        """Create the table in an already provisioned schema, safely across startups."""
        with self.transaction("Cannot initialize the PostgreSQL journal table.") as connection:
            self.lock(connection, None)
            connection.execute(sql.SQL("CREATE TABLE IF NOT EXISTS {} ({})").format(self.table, columns))
