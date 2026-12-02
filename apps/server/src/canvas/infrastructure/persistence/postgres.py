"""PostgreSQL connection and transaction handling for the product store."""

from __future__ import annotations

import hashlib
import re
from collections.abc import Iterator, Sequence
from contextlib import closing, contextmanager
from typing import TYPE_CHECKING, Any, LiteralString, cast

from canvas.infrastructure.persistence.connection import Connection, JsonField, Parameters, required_row
from canvas.infrastructure.persistence.schema import (
    SCHEMA_VERSION,
    create_additive_tables,
    create_product_tables,
)

if TYPE_CHECKING:
    import psycopg
    from psycopg.rows import RowMaker


def validate_postgres_schema(schema: str) -> str:
    """Validate a PostgreSQL namespace before passing it to an SQL identifier."""
    if re.fullmatch(r"[a-z_][a-z0-9_]{0,62}", schema) is None or schema.startswith("pg_"):
        raise ValueError("PostgreSQL schema must be a lowercase identifier and may not start with pg_")
    return schema


class PostgresRow:
    """Provide the product row's positional and named column access."""

    def __init__(self, columns: dict[str, int], values: Sequence[Any]) -> None:
        self._columns = columns
        self._values = values

    def __getitem__(self, column: str | int, /) -> Any:  # noqa: ANN401 - SQL controls the column type.
        """Read one column by its name or position."""
        return self._values[self._columns[column] if isinstance(column, str) else column]

    def __iter__(self) -> Iterator[Any]:
        """Iterate through the selected values in column order."""
        return iter(self._values)

    def keys(self) -> Sequence[str]:
        """Return the selected column names."""
        return list(self._columns)


def _row_factory(cursor: psycopg.Cursor[PostgresRow]) -> RowMaker[PostgresRow]:
    """Build column lookups once per result set."""
    columns = {column.name: index for index, column in enumerate(cursor.description or ())}

    def make(values: Sequence[Any]) -> PostgresRow:
        """Wrap values using the column index built for this result."""
        return PostgresRow(columns, values)

    return make


class PostgresConnection:
    """Adapt statement parameters and JSON operations to PostgreSQL."""

    def __init__(self, connection: psycopg.Connection[PostgresRow]) -> None:
        self._connection = connection

    @property
    def in_transaction(self) -> bool:
        """Report whether the PostgreSQL transaction is open, even if aborted."""
        from psycopg.pq import TransactionStatus

        return self._connection.info.transaction_status in (
            TransactionStatus.INTRANS,
            TransactionStatus.INERROR,
        )

    def execute(
        self, statement: LiteralString, parameters: Parameters = (), /
    ) -> psycopg.Cursor[PostgresRow]:
        """Bind repository parameters through psycopg using the active transaction."""
        if not parameters:
            return self._connection.execute(statement)
        query = cast(LiteralString, statement.replace("%", "%%").replace("?", "%s"))
        return self._connection.execute(query, parameters)

    def insert_identity(
        self, statement: LiteralString, parameters: Parameters, column: LiteralString, /
    ) -> int:
        """Read the generated identity through the PostgreSQL RETURNING clause."""
        return required_row(self.execute(f"{statement} RETURNING {column}", parameters))[0]

    def json_value(self, field: JsonField) -> LiteralString:
        """Extract a known field from the JSON text payload."""
        # PostgreSQL JSON extraction rejects escaped NUL anywhere in the document.
        # This copy is only for reading an ASCII state or sequence. The payload is kept verbatim.
        return f"replace(payload, chr(92) || 'u0000', chr(92) || 'u0020')::json ->> '{field}'"

    @property
    def model_test_order(self) -> LiteralString:
        """Use the explicit model test identity for insertion order."""
        return "ordinal"


class PostgresEngine:
    """Own one PostgreSQL product schema and its transaction rules."""

    def __init__(self, dsn: str, *, schema: str = "pleiad_canvas") -> None:
        self._dsn = dsn
        self.schema = validate_postgres_schema(schema)
        digest = hashlib.sha256(f"pleiad-canvas:product:{self.schema}".encode()).digest()
        self._write_lock = int.from_bytes(digest[:8], byteorder="big", signed=True)

    def initialize(self) -> None:
        """Install the current product schema under the same lock as writes."""
        from psycopg import sql

        with self._transaction(write=True) as raw:
            exists = raw.execute(
                "SELECT 1 FROM pg_catalog.pg_namespace WHERE nspname = %s", (self.schema,)
            ).fetchone()
            if exists is None:
                raw.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(self.schema)))
            connection = PostgresConnection(raw)
            connection.execute(
                "CREATE TABLE IF NOT EXISTS canvas_product_schema "
                "(singleton BOOLEAN PRIMARY KEY CHECK (singleton), version INTEGER NOT NULL)"
            )
            version = connection.execute("SELECT version FROM canvas_product_schema").fetchone()
            if version is None:
                create_product_tables(
                    connection,
                    identity_column="BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY",
                    project_collation=' COLLATE "C"',
                )
                connection.execute("INSERT INTO canvas_product_schema VALUES (TRUE, ?)", (SCHEMA_VERSION,))
            elif version[0] != SCHEMA_VERSION:
                raise RuntimeError(f"Unsupported product schema version {version[0]}")
            create_additive_tables(
                connection, model_test_ordinal=", ordinal BIGINT GENERATED ALWAYS AS IDENTITY"
            )

    @contextmanager
    def connect(self, *, write: bool = False) -> Iterator[Connection]:
        """Open a repeatable snapshot or serialize a short write transaction."""
        with self._transaction(write=write) as connection:
            yield PostgresConnection(connection)

    @contextmanager
    def _transaction(self, *, write: bool) -> Iterator[psycopg.Connection[PostgresRow]]:
        """Set transaction isolation and the selected namespace before repository queries."""
        import psycopg
        from psycopg import sql

        raw = psycopg.Connection[PostgresRow].connect(self._dsn, row_factory=_row_factory)
        with closing(raw) as connection, connection.transaction():
            if write:
                connection.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED, READ WRITE")
                # Match SQLite's writer ordering so a higher SSE sequence cannot commit first.
                connection.execute("SELECT pg_catalog.pg_advisory_xact_lock(%s::bigint)", (self._write_lock,))
            else:
                connection.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
            connection.execute(
                sql.SQL("SET LOCAL search_path TO {}, pg_temp").format(sql.Identifier(self.schema))
            )
            yield connection
