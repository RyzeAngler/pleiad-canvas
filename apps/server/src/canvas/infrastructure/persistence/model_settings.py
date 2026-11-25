"""SQLite persistence for model configuration, test evidence and command receipts."""

import json
import secrets
import sqlite3

from canvas.contracts.http.model_settings import ModelReceipt
from canvas.domain.common import JsonMap
from canvas.domain.errors import CanvasError
from canvas.domain.model_settings import ModelConfiguration, ModelRole

SCHEMA = """
CREATE TABLE IF NOT EXISTS model_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT OR IGNORE INTO model_settings VALUES ('sequence','0');
CREATE TABLE IF NOT EXISTS model_slots (
    role TEXT PRIMARY KEY, revision INTEGER NOT NULL,
    draft TEXT, active TEXT
);
INSERT OR IGNORE INTO model_slots VALUES ('text',1,NULL,NULL),('vision',1,NULL,NULL),('image',1,NULL,NULL);
CREATE TABLE IF NOT EXISTS model_configurations (
    id TEXT PRIMARY KEY, role TEXT NOT NULL, payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS model_commands (id TEXT PRIMARY KEY, digest TEXT NOT NULL, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS model_tests (id TEXT PRIMARY KEY, role TEXT NOT NULL, payload TEXT NOT NULL);
"""


class ModelSettingsRepository:
    """Keep model-management SQL inside the persistence boundary."""

    def initialize(self, connection: sqlite3.Connection) -> None:
        """Install additive model tables and a workspace command digest key."""
        for statement in SCHEMA.split(";"):
            if statement.strip():
                connection.execute(statement)
        connection.execute(
            "INSERT OR IGNORE INTO model_settings VALUES ('digest_key',?)", (secrets.token_hex(32),)
        )

    def sequence(self, connection: sqlite3.Connection) -> int:
        """Read the durable model-configuration watermark."""
        return int(connection.execute("SELECT value FROM model_settings WHERE key='sequence'").fetchone()[0])

    def advance(self, connection: sqlite3.Connection) -> int:
        """Advance the watermark in the same transaction as its changes."""
        value = self.sequence(connection) + 1
        connection.execute("UPDATE model_settings SET value=? WHERE key='sequence'", (str(value),))
        return value

    def digest_key(self, connection: sqlite3.Connection) -> str:
        """Read the workspace key used for non-reversible command digests."""
        return connection.execute("SELECT value FROM model_settings WHERE key='digest_key'").fetchone()[0]

    def get_configuration(self, connection: sqlite3.Connection, configuration_id: str) -> ModelConfiguration:
        """Load one immutable model binding or report that it no longer exists."""
        row = connection.execute(
            "SELECT payload FROM model_configurations WHERE id=?", (configuration_id,)
        ).fetchone()
        if row is None:
            raise CanvasError(404, "configuration_not_found", "模型配置不存在。")
        return ModelConfiguration.model_validate_json(row[0])

    def add_configuration(self, connection: sqlite3.Connection, configuration: ModelConfiguration) -> None:
        """Persist an immutable version of a role configuration."""
        connection.execute(
            "INSERT INTO model_configurations VALUES (?,?,?)",
            (configuration.configuration_id, configuration.role, configuration.model_dump_json()),
        )

    def next_configuration_number(self, connection: sqlite3.Connection, role: ModelRole) -> int:
        """Allocate the next display revision within the write transaction."""
        return (
            connection.execute("SELECT COUNT(*) FROM model_configurations WHERE role=?", (role,)).fetchone()[
                0
            ]
            + 1
        )

    def get_role(self, connection: sqlite3.Connection, role: ModelRole) -> sqlite3.Row:
        """Read the current role pointers and optimistic revision."""
        row = connection.execute("SELECT * FROM model_slots WHERE role=?", (role,)).fetchone()
        if row is None:
            raise CanvasError(404, "model_role_not_found", "模型角色不存在。")
        return row

    def set_draft(self, connection: sqlite3.Connection, role: ModelRole, configuration_id: str) -> None:
        """Point a role at a new draft and advance its revision."""
        connection.execute(
            "UPDATE model_slots SET draft=?,revision=revision+1 WHERE role=?", (configuration_id, role)
        )

    def set_active(
        self, connection: sqlite3.Connection, role: ModelRole, configuration_id: str | None
    ) -> None:
        """Change an active binding and advance the role revision."""
        connection.execute(
            "UPDATE model_slots SET active=?,revision=revision+1 WHERE role=?", (configuration_id, role)
        )

    def install_role(self, connection: sqlite3.Connection, role: ModelRole, configuration_id: str) -> None:
        """Install an independently verified migrated role atomically."""
        connection.execute(
            "UPDATE model_slots SET draft=?,active=?,revision=revision+1 WHERE role=?",
            (configuration_id, configuration_id, role),
        )

    def tests(
        self, connection: sqlite3.Connection, role: ModelRole | None = None, limit: int | None = None
    ) -> list[JsonMap]:
        """Read recent durable test evidence for a role or the whole workspace."""
        rows = connection.execute(
            "SELECT payload FROM model_tests WHERE (? IS NULL OR role=?) ORDER BY rowid DESC LIMIT ?",
            (role, role, -1 if limit is None else limit),
        )
        return [json.loads(row[0]) for row in rows]

    def get_test(self, connection: sqlite3.Connection, test_id: str) -> JsonMap:
        """Load one exact model test or report a missing resource."""
        row = connection.execute("SELECT payload FROM model_tests WHERE id=?", (test_id,)).fetchone()
        if row is None:
            raise CanvasError(404, "model_test_not_found", "测试记录不存在。")
        return json.loads(row[0])

    def add_test(self, connection: sqlite3.Connection, test_id: str, role: ModelRole, value: JsonMap) -> None:
        """Persist newly authorized provider test work."""
        connection.execute("INSERT INTO model_tests VALUES (?,?,?)", (test_id, role, json.dumps(value)))

    def update_test(self, connection: sqlite3.Connection, test_id: str, value: JsonMap) -> None:
        """Replace test evidence within the owning write transaction."""
        connection.execute("UPDATE model_tests SET payload=? WHERE id=?", (json.dumps(value), test_id))

    def pending_tests(self, connection: sqlite3.Connection) -> list[str]:
        """Find tests whose external work has not yet been started."""
        return [
            row[0]
            for row in connection.execute(
                "SELECT id FROM model_tests WHERE "
                "json_extract(payload,'$.state') IN ('queued','retrying_preview')"
            )
        ]

    def find_command_receipt(self, connection: sqlite3.Connection, command_id: str) -> tuple[str, str] | None:
        """Read a retry digest and its original durable acknowledgement."""
        row = connection.execute(
            "SELECT digest,payload FROM model_commands WHERE id=?", (command_id,)
        ).fetchone()
        return None if row is None else (row[0], row[1])

    def save_receipt(
        self, connection: sqlite3.Connection, command_id: str, digest: str, receipt: ModelReceipt
    ) -> None:
        """Commit an acknowledgement alongside its accepted mutation."""
        connection.execute(
            "INSERT INTO model_commands VALUES (?,?,?)", (command_id, digest, receipt.model_dump_json())
        )

    def receipt(self, connection: sqlite3.Connection, command_id: str) -> ModelReceipt:
        """Recover the accepted command result without repeating external work."""
        row = connection.execute("SELECT payload FROM model_commands WHERE id=?", (command_id,)).fetchone()
        if row is None:
            raise CanvasError(404, "resource_not_found", "尚未找到该请求回执。")
        return ModelReceipt.model_validate_json(row[0])
