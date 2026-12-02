"""Write surface state and product events together in the caller's transaction."""

from typing import Literal

from canvas.domain.a2ui import A2UISurface
from canvas.domain.common import JsonMap
from canvas.infrastructure.persistence.connection import Connection
from canvas.infrastructure.persistence.database import Database


def surface_for_execution(
    database: Database, connection: Connection, project_id: str, execution_id: str
) -> A2UISurface | None:
    """Load the stable surface owned by one source execution."""
    return database.find(connection, f"surface_{execution_id}", A2UISurface, project_id)


def store_surface(database: Database, connection: Connection, surface: A2UISurface) -> None:
    """Store a surface revision and announce its durable event cursor."""
    database.put(connection, "a2ui_surface", surface.surface_id, surface)
    database.emit(
        connection,
        surface.project_id,
        "a2ui_surface.changed",
        surface.surface_id,
        surface.revision,
        {"state": surface.state},
    )


def close_surface(
    database: Database,
    connection: Connection,
    surface: A2UISurface,
    *,
    state: Literal["submitted", "dismissed", "superseded"],
    values: JsonMap | None = None,
    message_id: str | None = None,
) -> A2UISurface:
    """Close an open surface and record its confirmed answers, if any."""
    if surface.state != "open":
        raise ValueError("Only an open surface can be closed")
    updated = A2UISurface.model_validate(
        {
            **surface.model_dump(),
            "state": state,
            "revision": surface.revision + 1,
            "submitted_values": values,
            "submitted_message_id": message_id,
        }
    )
    store_surface(database, connection, updated)
    return updated


def supersede_open_surfaces(database: Database, connection: Connection, project_id: str) -> None:
    """Make all unanswered cards read-only when the user sends a fresh message."""
    for surface in database.records(connection, project_id, "a2ui_surface", A2UISurface):
        if surface.state == "open":
            close_surface(database, connection, surface, state="superseded")
