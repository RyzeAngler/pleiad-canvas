import hashlib
import json
import sqlite3
from collections.abc import Callable, Iterator
from contextlib import closing, contextmanager
from pathlib import Path

from pydantic import BaseModel

from canvas.contracts.http.commands import TaskControlRecord
from canvas.contracts.http.responses import Receipt
from canvas.domain.a2ui import A2UISurface
from canvas.domain.assets import AnnotationSet, AssetSelection, AssetVersion, ExportArchive
from canvas.domain.common import JsonMap, identity
from canvas.domain.conversations import Message
from canvas.domain.creative import SavedBrief, VisualReview
from canvas.domain.deliveries import Delivery
from canvas.domain.errors import CanvasError
from canvas.domain.events import ProductEvent
from canvas.domain.executions import Execution
from canvas.domain.images import ImageOperation, ImagePlan
from canvas.domain.projects import ProductRevision, Project, ProjectSetup
from canvas.domain.tasks import AgentTask

SCHEMA = """
CREATE TABLE projects (id TEXT PRIMARY KEY, payload TEXT NOT NULL);
CREATE TABLE records (
    ordinal INTEGER PRIMARY KEY AUTOINCREMENT,
    id TEXT UNIQUE NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id),
    kind TEXT NOT NULL, payload TEXT NOT NULL
);
CREATE INDEX project_records ON records(project_id, kind, ordinal);
CREATE TABLE commands (id TEXT PRIMARY KEY, digest TEXT NOT NULL, payload TEXT NOT NULL);
CREATE TABLE events (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL REFERENCES projects(id),
    payload TEXT NOT NULL
);
PRAGMA user_version=1;
"""

CREDIT_LEDGER_SCHEMA = """
CREATE TABLE IF NOT EXISTS account_credit_ledger (
    entry_id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    delta INTEGER NOT NULL,
    reason TEXT NOT NULL,
    project_id TEXT,
    execution_id TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_credit_ledger_user
ON account_credit_ledger(username, created_at);
"""


class Database:
    """Own short SQLite transactions for product state, receipts, and events."""

    def __init__(self, path: Path) -> None:
        """Select the product database path without opening a connection."""
        self.path = path

    def initialize(self) -> None:
        """Initialize a fresh database or reject an unsupported schema."""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.path, isolation_level=None)) as connection:
            connection.execute("PRAGMA journal_mode=WAL")
            version = connection.execute("PRAGMA user_version").fetchone()[0]
            if version == 0:
                connection.executescript("BEGIN IMMEDIATE;" + SCHEMA + "COMMIT;")
            elif version != 1:
                raise RuntimeError(f"Unsupported product schema version {version}")
            connection.executescript("BEGIN IMMEDIATE;" + CREDIT_LEDGER_SCHEMA + "COMMIT;")

    @contextmanager
    def connect(self, *, write: bool = False) -> Iterator[sqlite3.Connection]:
        """Open an owned transaction and close its connection on every exit."""
        connection = sqlite3.connect(self.path, timeout=10, isolation_level=None)
        connection.row_factory = sqlite3.Row
        try:
            connection.execute("PRAGMA foreign_keys=ON")
            connection.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield connection
            connection.commit()
        except BaseException:
            connection.rollback()
            raise
        finally:
            connection.close()

    def put(
        self,
        connection: sqlite3.Connection,
        kind: str,
        key: str,
        record: Project
        | Delivery
        | AssetVersion
        | Message
        | Execution
        | ProductRevision
        | ProjectSetup
        | AnnotationSet
        | AssetSelection
        | ExportArchive
        | AgentTask
        | TaskControlRecord
        | SavedBrief
        | VisualReview
        | ImageOperation
        | ImagePlan
        | A2UISurface,
        *,
        project_id: str | None = None,
    ) -> None:
        """Store a validated entity inside the caller's product transaction."""
        if kind == "project":
            connection.execute(
                "INSERT INTO projects VALUES (?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
                (key, record.model_dump_json()),
            )
            return
        owner = project_id if isinstance(record, ImagePlan) else record.project_id
        if owner is None:
            raise ValueError("An image plan requires its owning project")
        connection.execute(
            "INSERT INTO records(id,project_id,kind,payload) VALUES (?,?,?,?) "
            "ON CONFLICT(id) DO UPDATE SET payload=excluded.payload",
            (key, owner, kind, record.model_dump_json()),
        )

    def find[T: BaseModel](
        self, connection: sqlite3.Connection, key: str, model: type[T], project_id: str | None = None
    ) -> T | None:
        """Read an optional typed record, with ownership filtering when requested."""
        if model is Project:
            row = connection.execute("SELECT payload FROM projects WHERE id=?", (key,)).fetchone()
        else:
            kinds = {
                Delivery: "delivery",
                AgentTask: "agent_task",
                TaskControlRecord: "task_control",
                AssetVersion: "asset_version",
                Message: "message",
                Execution: "execution",
                ProductRevision: "product_revision",
                ProjectSetup: "project_setup",
                AnnotationSet: "annotation_set",
                AssetSelection: "asset_selection",
                ExportArchive: "export_archive",
                SavedBrief: "creative_brief",
                VisualReview: "visual_review",
                ImageOperation: "image_operation",
                ImagePlan: "image_plan",
                A2UISurface: "a2ui_surface",
            }
            row = connection.execute(
                "SELECT payload FROM records WHERE id=? AND kind=? AND (? IS NULL OR project_id=?)",
                (key, kinds[model], project_id, project_id),
            ).fetchone()
        return None if row is None else model.model_validate_json(row[0])

    def get[T: BaseModel](self, connection: sqlite3.Connection, key: str, model: type[T]) -> T:
        """Require one typed entity or report an explicit missing resource."""
        record = self.find(connection, key, model)
        if record is None:
            raise CanvasError(404, "resource_not_found", "The requested resource does not exist.")
        return record

    def records[T: BaseModel](
        self,
        connection: sqlite3.Connection,
        project_id: str,
        kind: str,
        model: type[T],
        limit: int | None = None,
    ) -> list[T]:
        """Load a bounded project's validated records in stable insertion order."""
        if limit is None:
            rows = connection.execute(
                "SELECT payload FROM records WHERE project_id=? AND kind=? ORDER BY ordinal",
                (project_id, kind),
            ).fetchall()
        else:
            rows = connection.execute(
                "SELECT payload FROM records WHERE project_id=? AND kind=? ORDER BY ordinal DESC LIMIT ?",
                (project_id, kind, limit),
            ).fetchall()[::-1]
        return [model.model_validate_json(row[0]) for row in rows]

    def watermark(self, connection: sqlite3.Connection) -> int:
        """Read the global committed product event watermark."""
        return connection.execute("SELECT COALESCE(MAX(sequence),0) FROM events").fetchone()[0]

    def emit(
        self,
        connection: sqlite3.Connection,
        project_id: str,
        kind: str,
        entity_id: str,
        revision: int,
        data: JsonMap,
    ) -> None:
        """Append a product event in the same transaction as its owning facts."""
        cursor = connection.execute("INSERT INTO events(project_id,payload) VALUES (?,?)", (project_id, ""))
        if cursor.lastrowid is None:
            raise RuntimeError("Event insertion did not allocate a sequence")
        event = ProductEvent(
            event_id=identity("ev"),
            sequence=cursor.lastrowid,
            project_id=project_id,
            type=kind,
            entity_id=entity_id,
            revision=revision,
            data=data,
        )
        connection.execute(
            "UPDATE events SET payload=? WHERE sequence=?", (event.model_dump_json(), event.sequence)
        )

    def command(
        self,
        command_id: str,
        scope: str,
        payload: JsonMap,
        mutation: Callable[[sqlite3.Connection], JsonMap],
    ) -> Receipt:
        """Commit command effects and their receipt atomically.

        Args:
            command_id: Stable workspace-wide command identity.
            scope: HTTP target and operation name.
            payload: Full semantic input, including file digests where applicable.
            mutation: Short local mutation without network side effects.

        Returns:
            The original receipt on an identical retry.

        Raises:
            CanvasError: If the same identity is reused with different input.
        """
        digest = self.command_digest(scope, payload)
        with self.connect(write=True) as connection:
            replay = self.replay(connection, command_id, digest)
            if replay is not None:
                return replay
            result = mutation(connection)
            receipt = Receipt(command_id=command_id, event_sequence=self.watermark(connection), result=result)
            connection.execute(
                "INSERT INTO commands VALUES (?,?,?)", (command_id, digest, receipt.model_dump_json())
            )
            return receipt

    def command_digest(self, scope: str, payload: JsonMap) -> str:
        """Hash the complete semantic command before any expensive preparation."""
        return hashlib.sha256(
            json.dumps([scope, payload], sort_keys=True, ensure_ascii=False, allow_nan=False).encode()
        ).hexdigest()

    def replay(self, connection: sqlite3.Connection, command_id: str, digest: str) -> Receipt | None:
        """Read an identical command result or reject reuse with different input.

        Args:
            connection: The caller's read or write transaction.
            command_id: Stable command identity.
            digest: Digest of the proposed scope and semantic input.

        Returns:
            The original receipt marked duplicate, or None before acceptance.

        Raises:
            CanvasError: If the identity already belongs to different input.
        """
        row = connection.execute("SELECT digest,payload FROM commands WHERE id=?", (command_id,)).fetchone()
        if row is None:
            return None
        if row[0] != digest:
            raise CanvasError(409, "command_conflict", "Command identity was reused with different input.")
        return Receipt.model_validate_json(row[1]).model_copy(update={"duplicate": True})

    def receipt(self, command_id: str) -> Receipt:
        """Read the committed result after a lost HTTP acknowledgement."""
        with self.connect() as connection:
            row = connection.execute("SELECT payload FROM commands WHERE id=?", (command_id,)).fetchone()
            if row is None:
                raise CanvasError(404, "resource_not_found", "Command has not been accepted.")
            return Receipt.model_validate_json(row[0])

    def events(self, after: int, project_id: str | None, limit: int = 200) -> list[ProductEvent] | None:
        """Read a bounded replay window, returning None when a resync is required."""
        with self.connect() as connection:
            maximum = self.watermark(connection)
            minimum = max(0, maximum - 10000)
            if after < minimum or after > maximum:
                return None
            rows = connection.execute(
                "SELECT payload FROM events WHERE sequence>? AND (? IS NULL OR project_id=?) "
                "ORDER BY sequence LIMIT ?",
                (after, project_id, project_id, limit + 1),
            ).fetchall()
            if len(rows) > limit:
                return None
            return [ProductEvent.model_validate_json(row[0]) for row in rows]

    def entity(self, connection: sqlite3.Connection, key: str) -> JsonMap | None:
        """Read the current entity payload for a committed event projection."""
        row = connection.execute(
            "SELECT payload FROM projects WHERE id=? UNION ALL "
            "SELECT payload FROM records WHERE id=? LIMIT 1",
            (key, key),
        ).fetchone()
        return None if row is None else json.loads(row[0])

    def project_page(self, connection: sqlite3.Connection, after: str, limit: int) -> list[Project]:
        """Read projects in stable identity order after an exclusive cursor."""
        rows = connection.execute(
            "SELECT payload FROM projects WHERE id>? ORDER BY id LIMIT ?", (after, limit)
        )
        return [Project.model_validate_json(row[0]) for row in rows]

    def all_projects(self, connection: sqlite3.Connection) -> list[Project]:
        """Read all project owners for scheduling and workspace recovery."""
        return [
            Project.model_validate_json(row[0])
            for row in connection.execute("SELECT payload FROM projects ORDER BY id")
        ]

    def message_page(
        self,
        connection: sqlite3.Connection,
        project_id: str,
        after: int,
        limit: int,
    ) -> list[Message]:
        """Read an ordered conversation page without exposing persistence details."""
        rows = connection.execute(
            "SELECT payload FROM records WHERE project_id=? AND kind='message' "
            "AND json_extract(payload,'$.chat_sequence')>? ORDER BY ordinal LIMIT ?",
            (project_id, after, limit),
        )
        return [Message.model_validate_json(row[0]) for row in rows]

    def queued_execution_count(self, connection: sqlite3.Connection) -> int:
        """Count workspace admissions waiting for their owner."""
        return connection.execute(
            "SELECT COUNT(*) FROM records WHERE kind='execution' AND json_extract(payload,'$.state')='queued'"
        ).fetchone()[0]

    def all_executions(self, connection: sqlite3.Connection) -> list[Execution]:
        """Read execution state for workspace ownership recovery."""
        return [
            Execution.model_validate_json(row[0])
            for row in connection.execute(
                "SELECT payload FROM records WHERE kind='execution' ORDER BY ordinal"
            )
        ]

    def all_tasks(self, connection: sqlite3.Connection) -> list[AgentTask]:
        """Read temporary task state for workspace ownership recovery."""
        return [
            AgentTask.model_validate_json(row[0])
            for row in connection.execute(
                "SELECT payload FROM records WHERE kind='agent_task' ORDER BY ordinal"
            )
        ]
