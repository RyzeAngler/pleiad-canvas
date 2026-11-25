from typing import Annotated

from fastapi import APIRouter, Query

from canvas.application.projects.service import Projects
from canvas.contracts.http.commands import CreateProject, ReviseProduct, SaveProjectSetup, UpdateProject
from canvas.contracts.http.responses import Receipt, Snapshot
from canvas.domain.common import Identifier, JsonMap


def projects_router(projects: Projects) -> APIRouter:
    """Expose projects operations through the shared application services."""
    router = APIRouter()

    @router.post("/api/v1/projects", status_code=201)
    def create_project(command: CreateProject) -> Receipt:
        """Create a product workspace and its permanent conversation identity."""
        return projects.create(command)

    @router.get("/api/v1/projects")
    def list_projects(cursor: str | None = None, limit: Annotated[int, Query(ge=1, le=200)] = 50) -> JsonMap:
        """Read a stable project page with an opaque exclusive cursor."""
        return projects.list(cursor, limit)

    @router.patch("/api/v1/projects/{project_id}")
    def update_project(project_id: Identifier, command: UpdateProject) -> Receipt:
        """Rename, archive, or restore an existing project under CAS."""
        return projects.update(project_id, command)

    @router.get("/api/v1/projects/{project_id}/snapshot")
    def snapshot(project_id: Identifier) -> Snapshot:
        """Read project facts and the global event watermark in one transaction."""
        return projects.snapshot(project_id)

    @router.post("/api/v1/projects/{project_id}/product-revisions", status_code=201)
    def revise_product(project_id: Identifier, command: ReviseProduct) -> Receipt:
        """Save a sourced, immutable product revision."""
        return projects.revise(project_id, command)

    @router.put("/api/v1/projects/{project_id}/setup")
    def save_setup(project_id: Identifier, command: SaveProjectSetup) -> Receipt:
        """Save the project's user-confirmed defaults under setup revision control."""
        return projects.save_setup(project_id, command)

    return router
