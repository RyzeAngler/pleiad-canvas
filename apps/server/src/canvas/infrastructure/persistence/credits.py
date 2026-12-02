"""Persist credit ledger entries inside the caller's product transaction."""

from canvas.domain.common import now
from canvas.infrastructure.persistence.connection import Connection, required_row


class CreditLedger:
    """Read and append credit entries without owning credit policy."""

    def contains(self, connection: Connection, entry_id: str) -> bool:
        """Find an already accepted charge by its idempotency key."""
        return (
            connection.execute("SELECT 1 FROM account_credit_ledger WHERE entry_id=?", (entry_id,)).fetchone()
            is not None
        )

    def add(
        self,
        connection: Connection,
        *,
        entry_id: str,
        username: str,
        delta: int,
        reason: str,
        project_id: str | None,
        execution_id: str | None,
    ) -> None:
        """Append a credit change without committing the caller's transaction."""
        connection.execute(
            "INSERT INTO account_credit_ledger "
            "(entry_id,username,delta,reason,project_id,execution_id,created_at) "
            "VALUES (?,?,?,?,?,?,?)",
            (entry_id, username, delta, reason, project_id, execution_id, now()),
        )

    def spent(self, connection: Connection, username: str) -> int:
        """Read the total credits consumed by the account."""
        row = required_row(
            connection.execute(
                "SELECT COALESCE(SUM(-delta),0) FROM account_credit_ledger WHERE username=?",
                (username,),
            )
        )
        return int(row[0])
