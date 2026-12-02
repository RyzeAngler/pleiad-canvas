"""Persistence for model configuration, test evidence, and command receipts."""

import json
import secrets
from typing import TypedDict

from canvas.contracts.http.model_settings import ModelReceipt
from canvas.domain.common import JsonMap
from canvas.domain.errors import CanvasError
from canvas.domain.model_settings import ModelConfiguration, ModelRole
from canvas.infrastructure.persistence.connection import Connection, Parameters, required_row


class ModelRoleState(TypedDict):
    """Current role pointers and optimistic revision."""

    revision: int
    draft: str | None
    active: str | None


class ModelSettingsRepository:
    """Keep model-management SQL inside the persistence boundary."""

    def initialize(self, connection: Connection) -> None:
        """Seed missing model roles and a workspace command digest key."""
        connection.execute("INSERT INTO model_settings VALUES ('sequence','0') ON CONFLICT (key) DO NOTHING")
        connection.execute(
            "INSERT INTO model_slots VALUES "
            "('text',1,NULL,NULL),('vision',1,NULL,NULL),('image',1,NULL,NULL) "
            "ON CONFLICT (role) DO NOTHING"
        )
        connection.execute(
            "INSERT INTO model_settings VALUES ('digest_key',?) ON CONFLICT (key) DO NOTHING",
            (secrets.token_hex(32),),
        )

    def sequence(self, connection: Connection) -> int:
        """Read the durable model-configuration watermark."""
        row = required_row(connection.execute("SELECT value FROM model_settings WHERE key='sequence'"))
        return int(row[0])

    def advance(self, connection: Connection) -> int:
        """Advance the watermark in the same transaction as its changes."""
        value = self.sequence(connection) + 1
        connection.execute("UPDATE model_settings SET value=? WHERE key='sequence'", (str(value),))
        return value

    def digest_key(self, connection: Connection) -> str:
        """Read the workspace key used for non-reversible command digests."""
        return required_row(connection.execute("SELECT value FROM model_settings WHERE key='digest_key'"))[0]

    def get_configuration(self, connection: Connection, configuration_id: str) -> ModelConfiguration:
        """Load one immutable model binding or report that it no longer exists."""
        row = connection.execute(
            "SELECT payload FROM model_configurations WHERE id=?", (configuration_id,)
        ).fetchone()
        if row is None:
            raise CanvasError(404, "configuration_not_found", "模型配置不存在。")
        return ModelConfiguration.model_validate_json(row[0])

    def add_configuration(self, connection: Connection, configuration: ModelConfiguration) -> None:
        """Persist an immutable version of a role configuration."""
        connection.execute(
            "INSERT INTO model_configurations VALUES (?,?,?)",
            (configuration.configuration_id, configuration.role, configuration.model_dump_json()),
        )

    def next_configuration_number(self, connection: Connection, role: ModelRole) -> int:
        """Allocate the next display revision within the write transaction."""
        row = required_row(
            connection.execute("SELECT COUNT(*) FROM model_configurations WHERE role=?", (role,))
        )
        return row[0] + 1

    def get_role(self, connection: Connection, role: ModelRole) -> ModelRoleState:
        """Read the current role pointers and optimistic revision."""
        row = connection.execute(
            "SELECT revision,draft,active FROM model_slots WHERE role=?", (role,)
        ).fetchone()
        if row is None:
            raise CanvasError(404, "model_role_not_found", "模型角色不存在。")
        return {"revision": row[0], "draft": row[1], "active": row[2]}

    def set_draft(self, connection: Connection, role: ModelRole, configuration_id: str) -> None:
        """Point a role at a new draft and advance its revision."""
        connection.execute(
            "UPDATE model_slots SET draft=?,revision=revision+1 WHERE role=?", (configuration_id, role)
        )

    def set_active(self, connection: Connection, role: ModelRole, configuration_id: str | None) -> None:
        """Change an active binding and advance the role revision."""
        connection.execute(
            "UPDATE model_slots SET active=?,revision=revision+1 WHERE role=?", (configuration_id, role)
        )

    def install_role(self, connection: Connection, role: ModelRole, configuration_id: str) -> None:
        """Install an independently verified migrated role atomically."""
        connection.execute(
            "UPDATE model_slots SET draft=?,active=?,revision=revision+1 WHERE role=?",
            (configuration_id, configuration_id, role),
        )

    def tests(
        self, connection: Connection, role: ModelRole | None = None, limit: int | None = None
    ) -> list[JsonMap]:
        """Read recent durable test evidence for a role or the whole workspace."""
        query = (
            f"SELECT payload FROM model_tests WHERE role=COALESCE(?,role) ORDER BY "
            f"{connection.model_test_order} DESC"
        )
        parameters: Parameters = (role,)
        if limit is not None and limit >= 0:
            query += " LIMIT ?"
            parameters += (limit,)
        rows = connection.execute(query, parameters)
        return [json.loads(row[0]) for row in rows]

    def get_test(self, connection: Connection, test_id: str) -> JsonMap:
        """Load one exact model test or report a missing resource."""
        row = connection.execute("SELECT payload FROM model_tests WHERE id=?", (test_id,)).fetchone()
        if row is None:
            raise CanvasError(404, "model_test_not_found", "测试记录不存在。")
        return json.loads(row[0])

    def add_test(self, connection: Connection, test_id: str, role: ModelRole, value: JsonMap) -> None:
        """Persist newly authorized provider test work."""
        connection.execute(
            "INSERT INTO model_tests (id,role,payload) VALUES (?,?,?)", (test_id, role, json.dumps(value))
        )

    def update_test(self, connection: Connection, test_id: str, value: JsonMap) -> None:
        """Replace test evidence within the owning write transaction."""
        connection.execute("UPDATE model_tests SET payload=? WHERE id=?", (json.dumps(value), test_id))

    def pending_tests(self, connection: Connection) -> list[str]:
        """Find tests whose external work has not yet been started."""
        return [
            row[0]
            for row in connection.execute(
                "SELECT id FROM model_tests WHERE "
                f"{connection.json_value('state')} IN ('queued','retrying_preview')"
            )
        ]

    def find_command_receipt(self, connection: Connection, command_id: str) -> tuple[str, str] | None:
        """Read a retry digest and its original durable acknowledgement."""
        row = connection.execute(
            "SELECT digest,payload FROM model_commands WHERE id=?", (command_id,)
        ).fetchone()
        return None if row is None else (row[0], row[1])

    def save_receipt(
        self, connection: Connection, command_id: str, digest: str, receipt: ModelReceipt
    ) -> None:
        """Commit an acknowledgement alongside its accepted mutation."""
        connection.execute(
            "INSERT INTO model_commands VALUES (?,?,?)", (command_id, digest, receipt.model_dump_json())
        )

    def receipt(self, connection: Connection, command_id: str) -> ModelReceipt:
        """Recover the accepted command result without repeating external work."""
        row = connection.execute("SELECT payload FROM model_commands WHERE id=?", (command_id,)).fetchone()
        if row is None:
            raise CanvasError(404, "resource_not_found", "尚未找到该请求回执。")
        return ModelReceipt.model_validate_json(row[0])
