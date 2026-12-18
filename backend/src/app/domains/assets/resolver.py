"""Authorize project-owned image references using the shared application services."""

import asyncio

from pleiad.messages.images import ImageReadScope, ImageReference, ResolvedImage

from app.domains.conversations.task_models import AgentTask
from app.domains.projects.models import Project
from app.domains.projects.service import Projects


class ProjectImageResolver:
    """Authorize retained image references for the actual project Session on each read."""

    def __init__(self, projects: Projects, project_id: str) -> None:
        """Bind the product store without retaining raw image bytes."""
        self.projects = projects
        self.project_id = project_id

    async def __call__(self, reference: ImageReference, scope: ImageReadScope) -> ResolvedImage:
        """Recheck scope, content digest and decoded metadata before any provider request."""
        return await asyncio.to_thread(self.resolve, reference, scope)

    def resolve(self, reference: ImageReference, scope: ImageReadScope) -> ResolvedImage:
        """Resolve an owned main or temporary child Session's immutable image."""
        with self.projects.database.connect() as connection:
            project = self.projects.database.get(connection, self.project_id, Project)
            if scope.session_id != project.main_session_id:
                tasks = self.projects.database.records(connection, self.project_id, "agent_task", AgentTask)
                if not any(task.session_id == scope.session_id for task in tasks):
                    raise PermissionError("Image task is outside this project")
            version = self.projects.version(connection, self.project_id, reference.reference)
        expected = ImageReference(
            reference=version.asset_version_id,
            sha256=version.content_hash,
            mime=version.mime,
            width=version.width,
            height=version.height,
        )
        if expected != reference:
            raise ValueError("Image reference metadata changed")
        return ResolvedImage(image=reference, data=self.projects.content.read(version))
