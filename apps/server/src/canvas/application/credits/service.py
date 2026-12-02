"""Persistent account model-credit summaries and atomic charges."""

from __future__ import annotations

import os
from typing import TYPE_CHECKING

from canvas.contracts.http.auth import CreditSummary
from canvas.domain.errors import CanvasError
from canvas.infrastructure.persistence.connection import Connection
from canvas.infrastructure.persistence.credits import CreditLedger
from canvas.infrastructure.persistence.database import Database

if TYPE_CHECKING:
    from canvas.contracts.http.auth import AuthUser


def _non_negative_env(name: str, default: int) -> int:
    """Read one non-negative integer setting or fail fast on invalid deployment config."""
    raw = os.environ.get(name, str(default)).strip()
    try:
        value = int(raw)
    except ValueError as error:
        raise ValueError(f"{name} must be a non-negative integer") from error
    if value < 0:
        raise ValueError(f"{name} must be a non-negative integer")
    return value


class CreditService:
    """Read and charge the durable model-credit ledger."""

    def __init__(
        self,
        database: Database,
        *,
        guest_credits: int = 100,
        cost_turn: int = 10,
        cost_image: int = 20,
    ) -> None:
        """Bind credit policy to the workspace database.

        Args:
            database: Workspace-owned product database.
            guest_credits: Total budget assigned to each guest username.
            cost_turn: Credits charged for one accepted conversation turn.
            cost_image: Credits charged for one admitted generated or edited image.

        Raises:
            ValueError: If any configured amount is negative.
        """
        if min(guest_credits, cost_turn, cost_image) < 0:
            raise ValueError("Credit configuration values must be non-negative")
        self.database = database
        self.ledger = CreditLedger()
        self.guest_credits = guest_credits
        self.cost_turn = cost_turn
        self.cost_image = cost_image

    @classmethod
    def from_env(cls, database: Database) -> CreditService:
        """Build workspace credit policy from deployment environment variables."""
        return cls(
            database,
            guest_credits=_non_negative_env("CANVAS_GUEST_CREDITS", 100),
            cost_turn=_non_negative_env("CANVAS_CREDIT_COST_TURN", 10),
            cost_image=_non_negative_env("CANVAS_CREDIT_COST_IMAGE", 20),
        )

    def summary(self, user: AuthUser) -> CreditSummary:
        """Return the current budget for an authenticated account."""
        return self.summary_for_account(username=user.username, unlimited=user.role == "admin")

    def summary_for_account(self, *, username: str, unlimited: bool) -> CreditSummary:
        """Return one account summary when only persisted actor identity is available."""
        if unlimited:
            return self._unlimited_summary()
        with self.database.connect() as connection:
            return self._summary_in_tx(connection, username=username, unlimited=False)

    def charge_in_tx(
        self,
        connection: Connection,
        *,
        username: str,
        unlimited: bool,
        entry_id: str,
        cost: int,
        reason: str,
        project_id: str | None = None,
        execution_id: str | None = None,
    ) -> CreditSummary:
        """Atomically admit one idempotent charge in the caller's write transaction.

        Args:
            connection: Active caller-owned product write transaction.
            username: Account receiving the charge.
            unlimited: Whether the account bypasses all credit charges.
            entry_id: Stable operation identity used for idempotency.
            cost: Non-negative number of credits to consume.
            reason: Stable machine-readable charge reason.
            project_id: Optional project associated with the charge.
            execution_id: Optional execution associated with the charge.

        Returns:
            Current account credit summary after the idempotent operation.

        Raises:
            CanvasError: If the account cannot afford the requested charge.
        """
        if unlimited:
            return self._unlimited_summary()
        current = self._summary_in_tx(connection, username=username, unlimited=False)
        if cost <= 0:
            return current
        if self.ledger.contains(connection, entry_id):
            return current
        remaining = current.remaining
        if remaining is None:
            raise RuntimeError("Limited accounts must expose remaining credits")
        if cost > remaining:
            raise CanvasError(
                402,
                "insufficient_credits",
                f"当前账号可用模型积分不足（剩余 {remaining} 积分，本次需要 {cost} 积分），"
                "你仍可浏览项目、编辑图文并导出 ZIP。",
                {"remaining": remaining, "required": cost},
            )
        self.ledger.add(
            connection,
            entry_id=entry_id,
            username=username,
            delta=-cost,
            reason=reason,
            project_id=project_id,
            execution_id=execution_id,
        )
        return self._summary_in_tx(connection, username=username, unlimited=False)

    def _summary_in_tx(
        self,
        connection: Connection,
        *,
        username: str,
        unlimited: bool,
    ) -> CreditSummary:
        """Read a summary without opening a nested transaction."""
        if unlimited:
            return self._unlimited_summary()
        used = max(0, self.ledger.spent(connection, username))
        return CreditSummary(
            unlimited=False,
            total=self.guest_credits,
            used=used,
            remaining=max(0, self.guest_credits - used),
            cost_turn=self.cost_turn,
            cost_image=self.cost_image,
        )

    def _unlimited_summary(self) -> CreditSummary:
        """Return the stable administrator budget projection."""
        return CreditSummary(
            unlimited=True,
            total=None,
            used=0,
            remaining=None,
            cost_turn=self.cost_turn,
            cost_image=self.cost_image,
        )
