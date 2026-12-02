import hashlib

from canvas.application.creative.service import CreativeService
from canvas.application.projects.service import Projects
from canvas.contracts.http.commands import SaveDelivery
from canvas.contracts.http.responses import Receipt
from canvas.contracts.tools.deliveries import SubmitDelivery
from canvas.domain.common import JsonMap
from canvas.domain.deliveries import Artwork, Delivery
from canvas.domain.errors import CanvasError
from canvas.domain.executions import Execution
from canvas.domain.tasks import AgentTask
from canvas.infrastructure.imaging.composition import fit_layer, render_artwork
from canvas.infrastructure.persistence.connection import Connection


class Deliveries:
    """Own consolidated coordinator submissions and revision-protected human edits."""

    def __init__(self, projects: Projects) -> None:
        """Reuse project ownership, transactional commands, and verified image bytes."""
        self.projects = projects
        self.database = projects.database

    def validate_artworks(self, connection: Connection, project_id: str, artworks: list[Artwork]) -> None:
        """Require unique deliverables backed by generated images from their own project."""
        if len({artwork.artwork_id for artwork in artworks}) != len(artworks):
            raise CanvasError(422, "invalid_request", "作品标识不能重复。")
        for artwork in artworks:
            version = self.projects.version(connection, project_id, artwork.asset_version_id)
            if version.role != "generated":
                raise CanvasError(409, "state_conflict", "请使用生成作品作为排版底图。")
            # Existing project images may intentionally be reused in a later turn.
            self.projects.content.read(version)
            for layer in artwork.layers:
                if layer.text:
                    fit_layer(layer, version.width, version.height)

    def get(self, connection: Connection, project_id: str, delivery_id: str) -> Delivery:
        """Resolve one project-owned portfolio."""
        delivery = self.database.get(connection, delivery_id, Delivery)
        if delivery.project_id != project_id:
            raise CanvasError(404, "resource_not_found", "作品集不属于这个项目。")
        return delivery

    def submit(
        self,
        execution: Execution,
        command_id: str,
        title: str,
        publication_text: str,
        artworks: list[Artwork],
    ) -> Receipt:
        """Accept a single consolidated submission while preserving subsequent user edits."""
        delivery_id = f"delivery_{execution.execution_id}"
        payload: JsonMap = {
            "title": title,
            "publication_text": publication_text,
            "artworks": [artwork.model_dump(mode="json") for artwork in artworks],
        }

        def mutate(connection: Connection) -> JsonMap:
            self.projects.project(connection, execution.project_id, writable=True)
            current_execution = self.database.get(connection, execution.execution_id, Execution)
            if current_execution.state in {"cancelling", "cancelled", "failed"}:
                raise CanvasError(409, "state_conflict", "任务已停止，无法提交新成果。")
            existing = self.database.records(connection, execution.project_id, "delivery", Delivery)
            prior = next((item for item in existing if item.execution_id == execution.execution_id), None)
            if prior is not None:
                return {"status": "already_submitted", "delivery": prior.model_dump(mode="json")}
            tasks = self.database.records(connection, execution.project_id, "agent_task", AgentTask)
            if any(
                task.execution_id == execution.execution_id
                and task.state in {"accepted", "running", "stopping"}
                for task in tasks
            ):
                raise CanvasError(409, "state_conflict", "请等待子任务结束并检查结果后提交作品集。")
            self.validate_artworks(connection, execution.project_id, artworks)
            if not publication_text.strip() and not artworks:
                raise CanvasError(422, "invalid_request", "请提交文案或效果图。")
            saved = Delivery(
                delivery_id=delivery_id,
                project_id=execution.project_id,
                execution_id=execution.execution_id,
                title=title,
                publication_text=publication_text,
                artworks=artworks,
            )
            self.database.put(connection, "delivery", delivery_id, saved)
            self.database.emit(connection, execution.project_id, "delivery.created", delivery_id, 1, {})
            return saved.model_dump(mode="json")

        return self.database.command(command_id, f"submit_delivery/{execution.execution_id}", payload, mutate)

    def save(self, project_id: str, delivery_id: str, command: SaveDelivery) -> Receipt:
        """Atomically save a complete human-edited revision with transport retry protection."""

        def mutate(connection: Connection) -> JsonMap:
            self.projects.project(connection, project_id, writable=True)
            prior = self.get(connection, project_id, delivery_id)
            if prior.revision != command.expected_revision:
                raise CanvasError(409, "revision_conflict", "作品集已更新，请保留当前草稿后重新载入。")
            self.validate_artworks(connection, project_id, command.artworks)
            saved = Delivery.model_validate(
                {
                    **prior.model_dump(),
                    "title": command.title,
                    "publication_text": command.publication_text,
                    "publication_format": command.publication_format,
                    "artworks": command.artworks,
                    "revision": prior.revision + 1,
                    "edited_by_user": True,
                }
            )
            self.database.put(connection, "delivery", delivery_id, saved)
            self.database.emit(connection, project_id, "delivery.updated", delivery_id, saved.revision, {})
            return saved.model_dump(mode="json")

        return self.database.command(
            command.command_id,
            f"POST /projects/{project_id}/deliveries/{delivery_id}",
            command.model_dump(
                mode="json",
                exclude={"publication_format"} if command.publication_format is None else set(),
            ),
            mutate,
        )

    def render_content(
        self, project_id: str, delivery_id: str, artwork_id: str, draft: Artwork | None = None
    ) -> tuple[bytes, Artwork]:
        """Render either a saved image or a validated draft and return its resolved artwork."""
        with self.database.connect() as connection:
            delivery = self.get(connection, project_id, delivery_id)
            artwork = next((item for item in delivery.artworks if item.artwork_id == artwork_id), None)
            if artwork is None or (draft is not None and draft.artwork_id != artwork_id):
                raise CanvasError(404, "resource_not_found", "作品不属于这个作品集。")
            artwork = artwork if draft is None else draft
            self.validate_artworks(connection, project_id, [artwork])
            version = self.projects.version(connection, project_id, artwork.asset_version_id)
        return render_artwork(self.projects.content.read(version), artwork), artwork

    def render(
        self, project_id: str, delivery_id: str, artwork_id: str, draft: Artwork | None = None
    ) -> bytes:
        """Render either a saved image or a validated unsaved editing preview."""
        content, _ = self.render_content(project_id, delivery_id, artwork_id, draft)
        return content

    def submit_reviewed(self, execution: Execution, run_id: str | None, request: SubmitDelivery) -> JsonMap:
        """Publish exact reviewed compositions with retry-safe execution authority."""
        artworks = list(request.artworks)
        if request.reviewed_preview_ids:
            if artworks:
                raise CanvasError(422, "invalid_request", "请用已审稿预览提交，不能同时重填 artworks。")
            with self.projects.database.connect() as connection:
                for key in request.reviewed_preview_ids:
                    preview = self.projects.version(connection, execution.project_id, key)
                    if (
                        preview.role != "preview"
                        or preview.provenance.get("execution_id") != execution.execution_id
                    ):
                        raise CanvasError(422, "invalid_request", "请引用本轮真实合成预览。")
                    artworks.append(Artwork.model_validate(preview.provenance["artwork"]))
        CreativeService(self.projects, execution).validate_delivery(artworks)
        command_id = (
            "submit_"
            + hashlib.sha256(
                f"{execution.execution_id}:{run_id}:{request.model_dump_json()}".encode()
            ).hexdigest()
        )
        return self.submit(execution, command_id, request.title, request.publication_text, artworks).result
