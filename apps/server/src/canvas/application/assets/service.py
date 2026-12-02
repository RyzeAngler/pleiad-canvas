import io
import json
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile

from canvas.application.deliveries.service import Deliveries
from canvas.application.projects.service import Projects
from canvas.contracts.http.commands import CreateExport, SaveAnnotations, SelectAsset
from canvas.contracts.http.responses import Receipt
from canvas.domain.assets import AnnotationSet, AssetSelection, ExportArchive
from canvas.domain.common import JsonMap, identity
from canvas.domain.errors import CanvasError
from canvas.domain.executions import Execution
from canvas.domain.projects import ProductRevision
from canvas.domain.publication import plain_publication
from canvas.domain.tasks import AgentTask
from canvas.infrastructure.imaging.composition import render_artwork
from canvas.infrastructure.persistence.connection import Connection


class Assets:
    """Own version-bound annotation drafts, selections, and immutable ZIP exports."""

    def __init__(self, projects: Projects) -> None:
        """Reuse the project's transaction and verified content boundaries."""
        self.projects = projects
        self.database = projects.database
        self.content = projects.content

    def annotate(self, project_id: str, version_id: str, command: SaveAnnotations) -> Receipt:
        """Save normalized notes for one exact version using a revision check.

        Args:
            project_id: Owning project identity.
            version_id: Immutable target image version.
            command: Notes and expected draft revision, zero for the first save.

        Returns:
            The durable command receipt containing the saved annotation set.

        Raises:
            CanvasError: If ownership, project state, or revision validation fails.
        """

        def mutate(connection: Connection) -> JsonMap:
            self.projects.project(connection, project_id, writable=True)
            version = self.projects.version(connection, project_id, version_id)
            if version.role != "generated":
                raise CanvasError(409, "state_conflict", "参考图仅用于创作输入，请在生成作品后添加批注。")
            records = self.database.records(connection, project_id, "annotation_set", AnnotationSet)
            prior = next((record for record in records if record.asset_version_id == version_id), None)
            revision = 0 if prior is None else prior.revision
            self.check_revision(revision, command.expected_revision)
            saved = AnnotationSet(
                annotation_set_id=identity("notes") if prior is None else prior.annotation_set_id,
                project_id=project_id,
                asset_version_id=version_id,
                revision=revision + 1,
                notes=command.notes,
            )
            self.database.put(connection, "annotation_set", saved.annotation_set_id, saved)
            self.database.emit(
                connection, project_id, "asset.annotations.updated", version_id, saved.revision, {}
            )
            return saved.model_dump(mode="json")

        return self.database.command(
            command.command_id,
            f"POST /projects/{project_id}/asset-versions/{version_id}/annotations",
            command.model_dump(mode="json"),
            mutate,
        )

    def select(self, project_id: str, asset_id: str, command: SelectAsset) -> Receipt:
        """Adopt an exact version without replacing a concurrent selection.

        Args:
            project_id: Owning project identity.
            asset_id: Image identity shared by its versions.
            command: Target version and expected selection revision.

        Returns:
            The durable receipt containing the adopted version.

        Raises:
            CanvasError: If the version belongs elsewhere or the selection changed.
        """

        def mutate(connection: Connection) -> JsonMap:
            self.projects.project(connection, project_id, writable=True)
            version = self.projects.version(connection, project_id, command.asset_version_id)
            if version.asset_id != asset_id:
                raise CanvasError(404, "resource_not_found", "图片版本不属于这张图片。")
            if version.role != "generated":
                raise CanvasError(409, "state_conflict", "参考图不能选为作品，请先生成图片。")
            self.content.read(version)
            records = self.database.records(connection, project_id, "asset_selection", AssetSelection)
            prior = next((record for record in records if record.asset_id == asset_id), None)
            revision = 0 if prior is None else prior.revision
            self.check_revision(revision, command.expected_revision)
            saved = AssetSelection(
                selection_id=identity("selection") if prior is None else prior.selection_id,
                project_id=project_id,
                asset_id=asset_id,
                asset_version_id=version.asset_version_id,
                revision=revision + 1,
            )
            self.database.put(connection, "asset_selection", saved.selection_id, saved)
            self.database.emit(
                connection,
                project_id,
                "asset.selection.updated",
                asset_id,
                saved.revision,
                {"asset_version_id": version.asset_version_id},
            )
            return saved.model_dump(mode="json")

        return self.database.command(
            command.command_id,
            f"POST /projects/{project_id}/assets/{asset_id}/selection",
            command.model_dump(mode="json"),
            mutate,
        )

    def check_revision(self, actual: int, expected: int) -> None:
        """Reject a stale annotation or adoption command with the current revision."""
        if actual != expected:
            raise CanvasError(
                409, "revision_conflict", "内容已更新，请核对后重新保存。", {"current_revision": actual}
            )

    def export(self, project_id: str, command: CreateExport) -> Receipt:
        """Build and commit an archive of explicit versions and their manifest.

        Args:
            project_id: Project containing every requested image.
            command: Ordered exact version identities and idempotency identity.

        Returns:
            A receipt with a project-scoped download URL.

        Raises:
            CanvasError: If any image is missing, corrupt, or outside the project.
        """
        payload = command.model_dump(mode="json")
        scope = f"POST /projects/{project_id}/exports"
        digest = self.database.command_digest(scope, payload)
        with self.database.connect() as connection:
            replay = self.database.replay(connection, command.command_id, digest)
            if replay is not None:
                return replay
            project = self.projects.project(connection, project_id)
            delivery = None
            if command.delivery_id is not None:
                delivery = Deliveries(self.projects).get(connection, project_id, command.delivery_id)
                if command.execution_id is not None and delivery.execution_id != command.execution_id:
                    raise CanvasError(409, "state_conflict", "作品集不属于这一轮对话。")
            versions = [
                self.projects.version(connection, project_id, key) for key in command.asset_version_ids
            ]
            tasks = [self.database.get(connection, key, AgentTask) for key in command.task_ids]
            for task in tasks:
                if task.project_id != project_id or task.execution_id != command.execution_id:
                    raise CanvasError(404, "resource_not_found", "任务不属于这一轮对话。")
                if task.state != "succeeded" or not task.output:
                    raise CanvasError(409, "state_conflict", "只能下载已完成的任务结果。")
            if command.execution_id is not None:
                execution = self.database.get(connection, command.execution_id, Execution)
                if execution.project_id != project_id:
                    raise CanvasError(404, "resource_not_found", "对话不属于这个项目。")
                if any(
                    version.role != "generated"
                    or version.provenance.get("execution_id") != command.execution_id
                    for version in versions
                ):
                    raise CanvasError(409, "state_conflict", "请选择本轮生成的作品，参考图不属于成果。")
            delivery_versions = (
                []
                if delivery is None
                else [
                    self.projects.version(connection, project_id, artwork.asset_version_id)
                    for artwork in delivery.artworks
                ]
            )
            revisions = self.database.records(
                connection, project_id, "product_revision", ProductRevision, limit=1
            )
        total_bytes = 0
        for version in [*versions, *delivery_versions]:
            total_bytes += self.content.size(version.content_hash)
        if total_bytes > 256 * 1024 * 1024:
            raise CanvasError(413, "export_too_large", "本次导出超过 256 MiB，请分批下载。")
        buffer = io.BytesIO()
        manifest: JsonMap = {
            "project_id": project_id,
            "project_title": project.title,
            "asset_versions": [version.model_dump(mode="json") for version in versions],
            "product_revision": revisions[-1].model_dump(mode="json") if revisions else None,
            "execution_id": command.execution_id,
            "tasks": [task.model_dump(mode="json") for task in tasks],
            "delivery": None if delivery is None else delivery.model_dump(mode="json"),
        }
        with ZipFile(buffer, "w", ZIP_DEFLATED) as archive:
            for version in versions:
                extension = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}[version.mime]
                archive.writestr(f"images/{version.asset_version_id}.{extension}", self.content.read(version))
            for task in tasks:
                archive.writestr(f"copy/{task.task_id}.md", f"# {task.title}\n\n{task.output}\n")
            if delivery is not None:
                for artwork, version in zip(delivery.artworks, delivery_versions, strict=True):
                    archive.writestr(
                        f"images/{artwork.artwork_id}.png",
                        render_artwork(self.content.read(version), artwork),
                    )
                archive.writestr(
                    "copy/publication.txt",
                    f"{plain_publication(delivery.title)}\n\n{delivery.publication_text}\n",
                )
            archive.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))
        exported = ExportArchive(
            export_id=identity("export"),
            project_id=project_id,
            asset_version_ids=command.asset_version_ids,
            task_ids=command.task_ids,
            execution_id=command.execution_id,
            content_hash=self.content.install(buffer.getvalue()),
        )

        def mutate(connection: Connection) -> JsonMap:
            self.projects.project(connection, project_id)
            self.database.put(connection, "export_archive", exported.export_id, exported)
            self.database.emit(connection, project_id, "export.created", exported.export_id, 1, {})
            return {
                **exported.model_dump(mode="json"),
                "download_url": f"/api/v1/projects/{project_id}/exports/{exported.export_id}/content",
            }

        return self.database.command(
            command.command_id,
            scope,
            payload,
            mutate,
        )

    def archive(self, project_id: str, export_id: str) -> bytes:
        """Read a project-scoped archive after verifying its digest and ZIP integrity.

        Raises:
            CanvasError: If the archive belongs elsewhere or its bytes are unavailable.
        """
        with self.database.connect() as connection:
            exported = self.database.get(connection, export_id, ExportArchive)
            if exported.project_id != project_id:
                raise CanvasError(404, "resource_not_found", "导出文件不属于这个项目。")
        data = self.content.read_blob(exported.content_hash)
        try:
            with ZipFile(io.BytesIO(data)) as archive:
                if archive.testzip() is not None:
                    raise CanvasError(409, "content_unavailable", "导出文件已损坏。")
        except (OSError, BadZipFile) as error:
            raise CanvasError(409, "content_unavailable", "无法读取导出文件。") from error
        return data
