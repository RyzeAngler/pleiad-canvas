"""Table definitions shared by the product database engines."""

from typing import LiteralString

from canvas.infrastructure.persistence.connection import Connection

SCHEMA_VERSION = 1


def create_product_tables(
    connection: Connection, *, identity_column: LiteralString, project_collation: LiteralString = ""
) -> None:
    """Install the base product schema with the engine's identity definition."""
    connection.execute(
        f"CREATE TABLE projects (id TEXT{project_collation} PRIMARY KEY, payload TEXT NOT NULL)"
    )
    connection.execute(
        f"""CREATE TABLE records (
            ordinal {identity_column},
            id TEXT UNIQUE NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id),
            kind TEXT NOT NULL, payload TEXT NOT NULL
        )"""
    )
    connection.execute("CREATE INDEX project_records ON records(project_id, kind, ordinal)")
    connection.execute(
        "CREATE TABLE commands (id TEXT PRIMARY KEY, digest TEXT NOT NULL, payload TEXT NOT NULL)"
    )
    connection.execute(
        f"""CREATE TABLE events (
            sequence {identity_column}, project_id TEXT NOT NULL REFERENCES projects(id),
            payload TEXT NOT NULL
        )"""
    )


def create_additive_tables(connection: Connection, *, model_test_ordinal: LiteralString = "") -> None:
    """Install credit and model tables, including on existing SQLite workspaces."""
    connection.execute(
        """CREATE TABLE IF NOT EXISTS account_credit_ledger (
            entry_id TEXT PRIMARY KEY,
            username TEXT NOT NULL,
            delta BIGINT NOT NULL,
            reason TEXT NOT NULL,
            project_id TEXT,
            execution_id TEXT,
            created_at TEXT NOT NULL
        )"""
    )
    connection.execute(
        "CREATE INDEX IF NOT EXISTS idx_credit_ledger_user ON account_credit_ledger(username, created_at)"
    )
    connection.execute(
        "CREATE TABLE IF NOT EXISTS model_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
    )
    connection.execute(
        """CREATE TABLE IF NOT EXISTS model_slots (
            role TEXT PRIMARY KEY, revision BIGINT NOT NULL, draft TEXT, active TEXT
        )"""
    )
    connection.execute(
        "CREATE TABLE IF NOT EXISTS model_configurations "
        "(id TEXT PRIMARY KEY, role TEXT NOT NULL, payload TEXT NOT NULL)"
    )
    connection.execute(
        "CREATE TABLE IF NOT EXISTS model_commands "
        "(id TEXT PRIMARY KEY, digest TEXT NOT NULL, payload TEXT NOT NULL)"
    )
    connection.execute(
        "CREATE TABLE IF NOT EXISTS model_tests "
        f"(id TEXT PRIMARY KEY, role TEXT NOT NULL, payload TEXT NOT NULL{model_test_ordinal})"
    )
