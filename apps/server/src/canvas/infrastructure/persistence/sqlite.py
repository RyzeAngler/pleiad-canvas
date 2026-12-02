"""SQLite connection and transaction handling for local product workspaces."""

import sqlite3
from collections.abc import Iterator
from contextlib import closing, contextmanager
from pathlib import Path
from typing import LiteralString, cast

from canvas.infrastructure.persistence.connection import Connection, JsonField, Parameters, required_row
from canvas.infrastructure.persistence.schema import (
    SCHEMA_VERSION,
    create_additive_tables,
    create_product_tables,
)


class SQLiteConnection:
    """Use the SQLite driver and its native query parameters."""

    def __init__(self, connection: sqlite3.Connection) -> None:
        self._connection = connection

    @property
    def in_transaction(self) -> bool:
        """Report whether the SQLite transaction is open."""
        return self._connection.in_transaction

    def execute(self, statement: str, parameters: Parameters = (), /) -> sqlite3.Cursor:
        """Execute repository SQL on the active SQLite transaction."""
        return self._connection.execute(statement, parameters)

    def insert_identity(
        self, statement: LiteralString, parameters: Parameters, column: LiteralString, /
    ) -> int:
        """Read the generated INTEGER PRIMARY KEY through its SQLite row ID."""
        identity = self.execute(statement, parameters).lastrowid
        if identity is None:
            raise RuntimeError(f"Row insertion did not allocate {column}")
        return identity

    def json_value(self, field: JsonField) -> LiteralString:
        """Extract a known field with SQLite JSON functions."""
        return f"json_extract(payload,'$.{field}')"

    @property
    def model_test_order(self) -> LiteralString:
        """Use the existing SQLite insertion order, including legacy rows."""
        return "rowid"


class SQLiteEngine:
    """Own initialization and local SQLite transaction semantics."""

    def __init__(self, path: Path) -> None:
        self.path = path

    def initialize(self) -> None:
        """Enable WAL and install the local schema atomically."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.path, timeout=10, isolation_level=None)) as connection:
            connection.execute("PRAGMA journal_mode=WAL")
        with self.connect(write=True) as connection:
            version = required_row(connection.execute("PRAGMA user_version"))[0]
            if version == 0:
                create_product_tables(connection, identity_column="INTEGER PRIMARY KEY AUTOINCREMENT")
                connection.execute(cast(LiteralString, f"PRAGMA user_version={SCHEMA_VERSION}"))
            elif version != SCHEMA_VERSION:
                raise RuntimeError(f"Unsupported product schema version {version}")
            create_additive_tables(connection)

    @contextmanager
    def connect(self, *, write: bool = False) -> Iterator[Connection]:
        """Open a local snapshot or serialize writers with BEGIN IMMEDIATE."""
        with closing(sqlite3.connect(self.path, timeout=10, isolation_level=None)) as connection:
            connection.row_factory = sqlite3.Row
            connection.execute("PRAGMA foreign_keys=ON")
            connection.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            with connection:
                yield SQLiteConnection(connection)
