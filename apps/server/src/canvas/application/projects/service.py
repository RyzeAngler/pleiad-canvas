import base64
import binascii
import sqlite3
from collections.abc import Callable
from typing import cast

from pydantic import JsonValue, ValidationError

from canvas.application.a2ui.persistence import supersede_open_surfaces
from canvas.application.credits.service import CreditService
from canvas.application.projects.turn_context import creative_context, image_descriptor, reference_descriptor
from canvas.contracts.http.commands import (
    CreateProject,
    ReviseProduct,
    SaveProjectSetup,
    SendMessage,
    UpdateProject,
)
from canvas.contracts.http.responses import Receipt, Snapshot
from canvas.domain.a2ui import A2UISurface, SurfaceSubmission
from canvas.domain.assets import AnnotationSet, AssetSelection, AssetVersion, ReferenceKind, ReferenceSlot
from canvas.domain.common import JsonMap, identity, now
from canvas.domain.conversations import Message
from canvas.domain.creative import SavedBrief, UserDecisionSource
from canvas.domain.deliveries import Delivery
from canvas.domain.errors import CanvasError
from canvas.domain.executions import Execution
from canvas.domain.projects import REFERENCE_FIELDS, ProductRevision, Project, ProjectSetup
from canvas.domain.tasks import AgentTask
from canvas.infrastructure.content.store import ContentStore, PreparedImage
from canvas.infrastructure.persistence.database import Database

type ModelBinding = Callable[[sqlite3.Connection], tuple[str, str]]
type OptionalModelBinding = Callable[[sqlite3.Connection], tuple[str, str] | None]


class Projects:
    """Apply project commands with ownership checks and atomic command receipts."""

    def __init__(
        self, database: Database, content: ContentStore, credits: CreditService | None = None
    ) -> None:
        """Bind the product transaction store and verified image content store."""
        self.database = database
        self.content = content
        self.credits = credits

    def project(self, connection: sqlite3.Connection, project_id: str, *, writable: bool = False) -> Project:
        """Load a workspace and reject writes to an archived project."""
        project = self.database.get(connection, project_id, Project)
        if writable and project.archived_at is not None:
            raise CanvasError(409, "state_conflict", "项目已归档，请先恢复项目再继续编辑。")
        return project

    def revision(self, project: Project, expected: int) -> None:
        """Compare the expected project revision without overwriting concurrent edits."""
        if project.revision != expected:
            raise CanvasError(
                409,
                "revision_conflict",
                "项目已被其他操作更新，请核对最新版本后重试。",
                {
                    "current_revision": project.revision,
                },
            )

    def version(self, connection: sqlite3.Connection, project_id: str, version_id: str) -> AssetVersion:
        """Validate exact image ownership before a read or cross-entity reference."""
        version = self.database.get(connection, version_id, AssetVersion)
        if version.project_id != project_id:
            raise CanvasError(404, "resource_not_found", "This image is not part of the project.")
        return version

    def create(self, command: CreateProject) -> Receipt:
        """Create a project with one stable main Session identity."""

        def mutate(connection: sqlite3.Connection) -> JsonMap:
            project = Project(
                project_id=identity("project"), title=command.title, main_session_id=identity("session")
            )
            self.database.put(connection, "project", project.project_id, project)
            self.database.emit(connection, project.project_id, "project.created", project.project_id, 1, {})
            return project.model_dump(mode="json")

        return self.database.command(
            command.command_id, "POST /projects", command.model_dump(mode="json"), mutate
        )

    def update(self, project_id: str, command: UpdateProject) -> Receipt:
        """Rename or archive a project, preserving all history."""

        def mutate(connection: sqlite3.Connection) -> JsonMap:
            project = self.project(connection, project_id)
            self.revision(project, command.expected_revision)
            executions = self.database.records(connection, project_id, "execution", Execution)
            if command.archived and any(
                e.state not in {"succeeded", "failed", "partial", "cancelled", "waiting_input"}
                for e in executions
            ):
                raise CanvasError(
                    409,
                    "state_conflict",
                    "项目仍有进行中的任务，请等待完成或停止任务后再归档。",
                )
            updated = project.model_copy(
                update={
                    "title": command.title,
                    "archived_at": now() if command.archived else None,
                    "revision": project.revision + 1,
                }
            )
            self.database.put(connection, "project", project_id, updated)
            self.database.emit(connection, project_id, "project.updated", project_id, updated.revision, {})
            return updated.model_dump(mode="json")

        return self.database.command(
            command.command_id, f"PATCH /projects/{project_id}", command.model_dump(mode="json"), mutate
        )

    def upload(
        self,
        project_id: str,
        command_id: str,
        prepared: PreparedImage,
        reference_kind: ReferenceKind = "general",
    ) -> Receipt:
        """Reference both original bytes and an EXIF-normalized immutable derivative."""
        payload: JsonMap = {
            "original_hash": prepared.original_hash,
            "mime": prepared.mime,
            "role": "reference",
        }
        if reference_kind != "general":
            payload["reference_kind"] = reference_kind

        def mutate(connection: sqlite3.Connection) -> JsonMap:
            self.project(connection, project_id, writable=True)
            asset_id = identity("asset")
            original = AssetVersion(
                asset_version_id=identity("av"),
                asset_id=asset_id,
                project_id=project_id,
                parent_version_id=None,
                content_hash=prepared.original_hash,
                mime=prepared.mime,
                width=prepared.original_size[0],
                height=prepared.original_size[1],
                role="reference",
                reference_kind=reference_kind,
                provenance={"source": "user_upload"},
            )
            normalized = AssetVersion(
                asset_version_id=identity("av"),
                asset_id=asset_id,
                project_id=project_id,
                parent_version_id=original.asset_version_id,
                content_hash=prepared.normalized_hash,
                mime="image/png",
                width=prepared.normalized_size[0],
                height=prepared.normalized_size[1],
                role="normalized_reference",
                reference_kind=reference_kind,
                provenance={"source": "exif_normalization", "source_version_id": original.asset_version_id},
            )
            for version in (original, normalized):
                self.database.put(connection, "asset_version", version.asset_version_id, version)
                self.database.emit(
                    connection, project_id, "asset.version.created", version.asset_version_id, 1, {}
                )
            return {
                "asset_version": normalized.model_dump(mode="json"),
                "original_version_id": original.asset_version_id,
            }

        return self.database.command(command_id, f"POST /projects/{project_id}/uploads", payload, mutate)

    def setup(self, connection: sqlite3.Connection, project_id: str) -> ProjectSetup | None:
        """Read the current setup from the caller's project transaction."""
        return self.database.find(connection, f"setup_{project_id}", ProjectSetup, project_id)

    def reference_version(
        self,
        connection: sqlite3.Connection,
        project_id: str,
        version_id: str,
        reference_kind: ReferenceSlot,
        *,
        allow_untyped: bool = False,
    ) -> AssetVersion:
        """Require a ready project image with a role compatible with the selected slot."""
        version = self.version(connection, project_id, version_id)
        if version.role not in {"reference", "normalized_reference"} or version.availability != "ready":
            raise CanvasError(422, "invalid_reference", "设定引用必须是当前项目可用的上传图片。")
        if version.reference_kind != reference_kind and not (
            allow_untyped and version.reference_kind in {None, "general"}
        ):
            raise CanvasError(422, "invalid_reference", "图片类型与参考图槽位不匹配。")
        self.content.read(version)
        return version

    def write_setup(
        self,
        connection: sqlite3.Connection,
        project_id: str,
        changes: JsonMap,
        *,
        command_id: str,
        surface_id: str | None = None,
        expected_revision: int | None = None,
    ) -> ProjectSetup:
        """Apply confirmed settings in the enclosing user command transaction."""
        self.project(connection, project_id, writable=True)
        setup_id = f"setup_{project_id}"
        current = self.setup(connection, project_id)
        revision = 0 if current is None else current.revision
        if expected_revision is not None and expected_revision != revision:
            raise CanvasError(
                409,
                "revision_conflict",
                "项目设定已更新，请核对最新版本。",
                {"current_revision": revision},
            )
        source = UserDecisionSource(
            kind="project_setup" if surface_id is None else "a2ui_submission",
            command_id=command_id,
            setup_id=setup_id,
            setup_revision=revision + 1,
            surface_id=surface_id,
        )
        initial = {} if current is None else current.model_dump(mode="json")
        sources = {} if current is None else dict(current.sources)
        sources.update({key: source for key in changes})
        try:
            updated = ProjectSetup.model_validate(
                {
                    **initial,
                    **changes,
                    "project_id": project_id,
                    "setup_id": setup_id,
                    "revision": revision + 1,
                    "sources": sources,
                    "updated_at": now(),
                }
            )
        except ValidationError as error:
            raise CanvasError(422, "invalid_setup", "项目创作设定不符合格式或数量限制。") from error
        asset_ids: set[str] = set()
        for kind, field in REFERENCE_FIELDS.items():
            for version_id in getattr(updated, field):
                version = self.reference_version(connection, project_id, version_id, kind, allow_untyped=True)
                if version.asset_id in asset_ids:
                    raise CanvasError(422, "invalid_reference", "同一张图片只能加入一个参考图槽位。")
                asset_ids.add(version.asset_id)
        self.database.put(connection, "project_setup", setup_id, updated)
        self.database.emit(connection, project_id, "project.setup.updated", setup_id, updated.revision, {})
        return updated

    def save_setup(self, project_id: str, command: SaveProjectSetup) -> Receipt:
        """Save a setup command once and return the revision it committed."""
        changes = command.model_dump(
            mode="json", exclude={"command_id", "expected_revision"}, exclude_unset=True
        )

        def mutate(connection: sqlite3.Connection) -> JsonMap:
            return self.write_setup(
                connection,
                project_id,
                changes,
                command_id=command.command_id,
                expected_revision=command.expected_revision,
            ).model_dump(mode="json")

        return self.database.command(
            command.command_id,
            f"PUT /projects/{project_id}/setup",
            command.model_dump(mode="json", exclude_unset=True),
            mutate,
        )

    def revise(self, project_id: str, command: ReviseProduct) -> Receipt:
        """Create an immutable sourced product revision under project CAS."""

        def mutate(connection: sqlite3.Connection) -> JsonMap:
            project = self.project(connection, project_id, writable=True)
            self.revision(project, command.expected_revision)
            for version_id in command.references:
                self.content.read(self.version(connection, project_id, version_id))
            revisions = self.database.records(
                connection, project_id, "product_revision", ProductRevision, limit=1
            )
            revision = ProductRevision(
                product_revision_id=identity("product"),
                project_id=project_id,
                revision_number=revisions[-1].revision_number + 1 if revisions else 1,
                facts=command.facts,
                references=command.references,
            )
            self.database.put(connection, "product_revision", revision.product_revision_id, revision)
            self.database.put(
                connection,
                "project",
                project_id,
                project.model_copy(update={"revision": project.revision + 1}),
            )
            self.database.emit(
                connection,
                project_id,
                "product.revision.created",
                revision.product_revision_id,
                revision.revision_number,
                {},
            )
            return revision.model_dump(mode="json")

        return self.database.command(
            command.command_id,
            f"POST /projects/{project_id}/product-revisions",
            command.model_dump(mode="json"),
            mutate,
        )

    def send(
        self,
        project_id: str,
        command: SendMessage,
        *,
        bind_model: ModelBinding | None = None,
        bind_image: OptionalModelBinding | None = None,
        bind_vision: OptionalModelBinding | None = None,
        actor_username: str | None = None,
        actor_role: str | None = None,
    ) -> Receipt:
        """Accept a user message once, superseding open questions in the same transaction."""
        if (actor_username is None) != (actor_role is None):
            raise ValueError("Actor username and role must be provided together")

        def mutate(connection: sqlite3.Connection) -> JsonMap:
            self.project(connection, project_id, writable=True)
            supersede_open_surfaces(self.database, connection, project_id)
            return self.append_turn(
                connection,
                project_id,
                command,
                bind_model=bind_model,
                bind_image=bind_image,
                bind_vision=bind_vision,
                actor_username=actor_username,
                actor_role=actor_role,
            )

        payload = command.model_dump(mode="json")
        if command.turn_overrides is None:
            payload.pop("turn_overrides")
        if actor_username is not None and actor_role is not None:
            payload.update(actor_username=actor_username, actor_role=actor_role)
        return self.database.command(
            command.command_id, f"POST /projects/{project_id}/messages", payload, mutate
        )

    def append_turn(
        self,
        connection: sqlite3.Connection,
        project_id: str,
        command: SendMessage,
        *,
        bind_model: ModelBinding | None = None,
        bind_image: OptionalModelBinding | None = None,
        bind_vision: OptionalModelBinding | None = None,
        original_execution: Execution | None = None,
        a2ui_submission: SurfaceSubmission | None = None,
        actor_username: str | None = None,
        actor_role: str | None = None,
        credits: CreditService | None = None,
    ) -> JsonMap:
        """Persist one accepted user turn inside its caller's command transaction."""
        if (actor_username is None) != (actor_role is None):
            raise ValueError("Actor username and role must be provided together")
        project = self.project(connection, project_id, writable=True)
        if original_execution is not None and original_execution.project_id != project_id:
            raise CanvasError(404, "resource_not_found", "原对话不属于当前项目。")
        original_snapshot = {} if original_execution is None else original_execution.input_snapshot
        original_images = original_snapshot.get("images", [])
        original_version_ids = (
            [
                cast(str, image["reference"])
                for image in original_images
                if isinstance(image, dict) and isinstance(image.get("reference"), str)
            ]
            if isinstance(original_images, list)
            else []
        )
        setup = self.setup(connection, project_id)
        images, references = self.turn_images(
            connection, project_id, setup, [*original_version_ids, *command.attachment_version_ids]
        )
        model_binding = None if bind_model is None else bind_model(connection)
        image_binding = None if bind_image is None else bind_image(connection)
        vision_binding = None if bind_vision is None else bind_vision(connection)
        prior_tasks = original_snapshot.get("referenced_tasks")
        referenced_tasks: list[JsonValue] = list(prior_tasks) if isinstance(prior_tasks, list) else []
        for task_id in command.referenced_task_ids:
            task = self.database.get(connection, task_id, AgentTask)
            if task.project_id != project_id:
                raise CanvasError(404, "resource_not_found", "任务不属于这个项目。")
            referenced_tasks.append(task.model_dump(mode="json"))
        annotations = []
        saved_notes = self.database.records(connection, project_id, "annotation_set", AnnotationSet)
        for reference in command.annotation_references:
            version = self.version(connection, project_id, reference.asset_version_id)
            if version.role != "generated":
                raise CanvasError(409, "state_conflict", "参考图不支持批注，请直接在对话中描述需求。")
            saved = next(
                (item for item in saved_notes if item.asset_version_id == reference.asset_version_id),
                None,
            )
            if saved is None or saved.revision != reference.revision:
                raise CanvasError(409, "revision_conflict", "批注已更新，请核对后重新引用。")
            annotations.append(saved)
        queued = self.database.queued_execution_count(connection)
        if queued >= 100:
            raise CanvasError(429, "queue_full", "The workspace already has 100 queued messages.")
        revisions = self.database.records(
            connection, project_id, "product_revision", ProductRevision, limit=1
        )
        execution_id = identity("exec")
        message = Message(
            message_id=identity("msg"),
            project_id=project_id,
            chat_sequence=project.chat_sequence + 1,
            role="user",
            text=command.text,
            attachment_version_ids=command.attachment_version_ids,
            execution_id=execution_id,
            referenced_task_ids=command.referenced_task_ids,
            annotation_references=annotations,
            a2ui_submission=a2ui_submission,
        )
        user_source = UserDecisionSource(
            kind="turn_override" if a2ui_submission is None else "a2ui_submission",
            command_id=command.command_id,
            message_id=message.message_id,
            surface_id=None if a2ui_submission is None else a2ui_submission.surface_id,
        )
        execution = Execution(
            execution_id=execution_id,
            project_id=project_id,
            message_id=message.message_id,
            invocation_id=identity("invocation"),
            model_configuration_id=None if model_binding is None else model_binding[0],
            model_binding_fingerprint=None if model_binding is None else model_binding[1],
            vision_configuration_id=None if vision_binding is None else vision_binding[0],
            vision_binding_fingerprint=None if vision_binding is None else vision_binding[1],
            image_configuration_id=None if image_binding is None else image_binding[0],
            image_binding_fingerprint=None if image_binding is None else image_binding[1],
            input_snapshot={
                **creative_context(setup, command.turn_overrides, user_source, original_snapshot),
                **(
                    {"actor_username": actor_username, "actor_role": actor_role}
                    if actor_username is not None and actor_role is not None
                    else {}
                ),
                "creative_brief": next(
                    (
                        item.model_dump(mode="json")
                        for item in self.database.records(
                            connection, project_id, "creative_brief", SavedBrief, limit=1
                        )
                    ),
                    None,
                ),
                "message": message.model_dump(mode="json"),
                "product_revision": revisions[-1].model_dump(mode="json") if revisions else None,
                "referenced_tasks": referenced_tasks,
                "images": images,
                "reference_images": references,
                "available_artworks": cast(
                    JsonValue,
                    [
                        {
                            "asset_version_id": version.asset_version_id,
                            "asset_id": version.asset_id,
                            "width": version.width,
                            "height": version.height,
                            "purpose": version.provenance.get("purpose", ""),
                        }
                        for version in self.database.records(
                            connection, project_id, "asset_version", AssetVersion, limit=100
                        )
                        if version.role == "generated" and version.availability == "ready"
                    ][-24:],
                ),
                "saved_deliveries": [
                    delivery.model_dump(mode="json")
                    for delivery in self.database.records(
                        connection, project_id, "delivery", Delivery, limit=4
                    )
                ],
            },
        )
        if original_execution is not None:
            prior_context = original_snapshot.get("clarification_context")
            original_message = (
                prior_context.get("original_message")
                if isinstance(prior_context, dict)
                else original_snapshot.get("message")
            )
            execution = execution.model_copy(
                update={
                    "input_snapshot": {
                        **execution.input_snapshot,
                        "clarification_context": {
                            "execution_id": original_execution.execution_id,
                            "original_message": original_message,
                            "previous_message": original_snapshot.get("message"),
                        },
                    }
                }
            )
        credit_service = credits or self.credits
        if credit_service is not None and actor_username is not None and actor_role is not None:
            credit_service.charge_in_tx(
                connection,
                username=actor_username,
                unlimited=actor_role != "guest",
                entry_id=f"turn:{project_id}:{command.command_id}",
                cost=credit_service.cost_turn,
                reason="execution_turn",
                project_id=project_id,
                execution_id=execution.execution_id,
            )
        self.database.put(connection, "message", message.message_id, message)
        for previous in self.database.records(connection, project_id, "execution", Execution):
            if previous.state == "waiting_input":
                settled = previous.transition("succeeded", reason="user_replied")
                self.database.put(connection, "execution", previous.execution_id, settled)
                self.database.emit(
                    connection,
                    project_id,
                    "execution.updated",
                    previous.execution_id,
                    settled.revision,
                    {"state": settled.state},
                )
        self.database.put(connection, "execution", execution_id, execution)
        self.database.put(
            connection,
            "project",
            project_id,
            project.model_copy(update={"chat_sequence": message.chat_sequence}),
        )
        self.database.emit(connection, project_id, "message.created", message.message_id, 1, {})
        self.database.emit(connection, project_id, "execution.updated", execution_id, 1, {"state": "queued"})
        return {
            "message_id": message.message_id,
            "chat_sequence": message.chat_sequence,
            "execution_id": execution_id,
            "state": "queued",
        }

    def turn_images(
        self,
        connection: sqlite3.Connection,
        project_id: str,
        setup: ProjectSetup | None,
        version_ids: list[str],
    ) -> tuple[list[JsonValue], list[JsonValue]]:
        """Keep attached SDK images and labeled creative references in separate lists."""
        attachments: dict[str, AssetVersion] = {}
        for version_id in dict.fromkeys(version_ids):
            version = self.version(connection, project_id, version_id)
            if version.availability != "ready":
                raise CanvasError(409, "content_unavailable", "此图片当前不可用。")
            self.content.read(version)
            attachments[version_id] = version
        references: dict[str, JsonMap] = {}
        setup_roles: dict[str, ReferenceSlot] = {}
        if setup is not None:
            for kind, field in REFERENCE_FIELDS.items():
                for version_id in getattr(setup, field):
                    version = attachments.get(version_id) or self.reference_version(
                        connection, project_id, version_id, kind, allow_untyped=True
                    )
                    references[version_id] = reference_descriptor(version, kind=kind, source="project_setup")
                    setup_roles[version.asset_id] = kind
        for version_id, version in attachments.items():
            if version_id not in references:
                kind = setup_roles.get(version.asset_id) or version.reference_kind or "general"
                references[version_id] = reference_descriptor(version, kind=kind, source="attachment")
        return [image_descriptor(version) for version in attachments.values()], list(references.values())

    def snapshot(self, project_id: str) -> Snapshot:
        """Read bounded project projections and their watermark in one read transaction."""
        with self.database.connect() as connection:
            project = self.project(connection, project_id)
            revisions = self.database.records(
                connection, project_id, "product_revision", ProductRevision, limit=1
            )
            return Snapshot(
                project=project,
                event_sequence=self.database.watermark(connection),
                messages=self.database.records(connection, project_id, "message", Message, limit=100),
                executions=self.database.records(connection, project_id, "execution", Execution, limit=100),
                asset_versions=self.database.records(connection, project_id, "asset_version", AssetVersion),
                product_revision=revisions[-1] if revisions else None,
                project_setup=self.setup(connection, project_id),
                annotation_sets=self.database.records(
                    connection, project_id, "annotation_set", AnnotationSet
                ),
                selections=self.database.records(connection, project_id, "asset_selection", AssetSelection),
                agent_tasks=self.database.records(connection, project_id, "agent_task", AgentTask),
                deliveries=self.database.records(connection, project_id, "delivery", Delivery),
                a2ui_surfaces=self.database.records(connection, project_id, "a2ui_surface", A2UISurface),
            )

    def list(self, cursor: str | None, limit: int) -> JsonMap:
        """Read a stable project page using a validated opaque cursor."""
        after = ""
        if cursor is not None:
            try:
                after = base64.b64decode(cursor, validate=True).decode("ascii")
                if not after.startswith("project_"):
                    raise ValueError("Invalid cursor")
            except (ValueError, UnicodeError, binascii.Error) as error:
                raise CanvasError(400, "invalid_cursor", "Project cursor is invalid.") from error
        with self.database.connect() as connection:
            values = self.database.project_page(connection, after, limit + 1)
        return {
            "items": [project.model_dump(mode="json") for project in values[:limit]],
            "next_cursor": base64.b64encode(values[limit - 1].project_id.encode()).decode()
            if len(values) > limit
            else None,
        }

    def messages(self, project_id: str, after: int, limit: int) -> JsonMap:
        """Read formal messages and their event watermark from one snapshot."""
        with self.database.connect() as connection:
            self.project(connection, project_id)
            selected = self.database.message_page(connection, project_id, after, limit)
            return {
                "items": [message.model_dump(mode="json") for message in selected],
                "event_sequence": self.database.watermark(connection),
            }

    def ensure_writable(self, project_id: str) -> None:
        """Reject uploads before preparing bytes for an unavailable project."""
        with self.database.connect() as connection:
            self.project(connection, project_id, writable=True)

    def image_content(self, project_id: str, version_id: str) -> tuple[bytes, str]:
        """Return verified image bytes only after checking project ownership."""
        with self.database.connect() as connection:
            version = self.version(connection, project_id, version_id)
        return self.content.read(version), version.mime

    def receipt(self, command_id: str) -> Receipt:
        """Recover a committed command after a transport interruption."""
        return self.database.receipt(command_id)

    def upload_image(
        self,
        project_id: str,
        command_id: str,
        data: bytes,
        mime: str,
        reference_kind: ReferenceKind = "general",
    ) -> Receipt:
        """Prepare bounded image bytes and persist their project-owned original and derivative."""
        prepared = self.content.prepare(data, mime)
        return self.upload(project_id, command_id, prepared, reference_kind)

    def ensure_exists(self, project_id: str) -> None:
        """Check project ownership before opening a long-lived read stream."""
        with self.database.connect() as connection:
            self.project(connection, project_id)
