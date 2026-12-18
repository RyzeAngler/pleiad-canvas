"""Database-neutral transaction contract for product repositories."""

from collections.abc import Iterator, Sequence
from contextlib import AbstractContextManager
from typing import Any, Literal, LiteralString, Protocol

type Parameters = tuple[str | int | None, ...]
type JsonField = Literal["chat_sequence", "state"]


class Row(Protocol):
    """Expose positional and named column values."""

    def __getitem__(self, column: int | str, /) -> Any:  # noqa: ANN401 - SQL controls the column type.
        """Read one column by position or name."""
        ...

    def __iter__(self) -> Iterator[Any]:
        """Iterate through column values in selection order."""
        ...

    def keys(self) -> Sequence[str]:
        """Return column names in selection order."""
        ...


class Cursor(Protocol):
    """Expose query results without driver-specific cursor methods."""

    def fetchone(self) -> Row | None:
        """Return the next row, if one exists."""
        ...

    def fetchall(self) -> Sequence[Row]:
        """Return all remaining rows."""
        ...

    def __iter__(self) -> Iterator[Row]:
        """Iterate through remaining rows."""
        ...


class Connection(Protocol):
    """Run repository statements inside a caller-owned transaction."""

    @property
    def in_transaction(self) -> bool:
        """Report whether the database transaction is open."""
        ...

    def execute(self, statement: LiteralString, parameters: Parameters = (), /) -> Cursor:
        """Run SQL with question marks reserved for positional parameters."""
        ...

    def insert_identity(
        self, statement: LiteralString, parameters: Parameters, column: LiteralString, /
    ) -> int:
        """Insert one row and return its generated integer primary key."""
        ...

    def json_value(self, field: JsonField) -> LiteralString:
        """Return the SQL expression for a known field of the payload column."""
        ...

    @property
    def model_test_order(self) -> LiteralString:
        """Return the insertion-order column of the model test table."""
        ...


class Engine(Protocol):
    """Initialize a product store and provide owned transactions."""

    def initialize(self) -> None:
        """Create or validate the current schema."""
        ...

    def connect(self, *, write: bool = False) -> AbstractContextManager[Connection]:
        """Open a transaction and close it at the context boundary."""
        ...


def required_row(cursor: Cursor) -> Row:
    """Fetch a row for a query that must return one under the schema contract."""
    row = cursor.fetchone()
    if row is None:
        raise RuntimeError("The product query did not return its required row")
    return row
