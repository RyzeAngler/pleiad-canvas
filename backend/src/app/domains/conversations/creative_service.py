import hashlib
import json
from typing import cast

from pleiad.contracts import JsonObject

from app.agents.tools.creative_schemas import PreviewComposition, RecordReview, SaveBrief
from app.core.db.connection import Connection
from app.core.exceptions import CanvasError
from app.domains.assets.models import AssetVersion
from app.domains.conversations.a2ui_repo import surface_for_execution
from app.domains.conversations.execution_models import Execution
from app.domains.conversations.models import Message
from app.domains.conversations.task_models import AgentTask
from app.domains.deliveries.models import Artwork
from app.domains.projects.creative_models import CreativeBrief, LayoutSpec, Region, SavedBrief, VisualReview
from app.domains.projects.service import Projects
from app.domains.projects.turn_context import indexed_references
from app.integrations.imaging import fit_layer, render_artwork


def current_brief(projects: Projects, project_id: str) -> SavedBrief | None:
    """Read the latest brief without treating model-authored decisions as user facts."""
    with projects.database.connect() as connection:
        return projects.database.find(connection, f"brief_{project_id}", SavedBrief, project_id)


def candidate_digest(artwork: Artwork, brief: SavedBrief) -> str:
    """Invalidate review whenever pixels, text, layout coordinates or decisions change."""
    payload = {"artwork": artwork.model_dump(mode="json"), "brief_revision": brief.revision}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def intersects(a: Region, b: Region) -> bool:
    """Check positive-area intersections; touching edges are allowed."""
    return a.x < b.x + b.width and b.x < a.x + a.width and a.y < b.y + b.height and b.y < a.y + a.height


def contains(outer: Region, inner: Region) -> bool:
    """Check containment with the same rounding tolerance as artwork coordinates."""
    return (
        inner.x >= outer.x - 1e-6
        and inner.y >= outer.y - 1e-6
        and inner.x + inner.width <= outer.x + outer.width + 1e-6
        and inner.y + inner.height <= outer.y + outer.height + 1e-6
    )


class CreativeService:
    """Apply creative decisions, layout validation and visual publication policy."""

    def __init__(self, projects: Projects, execution: Execution) -> None:
        self.projects = projects
        self.execution = execution

    def ready(self) -> SavedBrief:
        """Require resolved creative direction before spending or delivering images."""
        saved = current_brief(self.projects, self.execution.project_id)
        if saved is None:
            raise CanvasError(409, "brief_required", "先保存创作简报，明确用途、素材及人物方式。")
        if saved.brief.status != "ready":
            raise CanvasError(409, "needs_input", "关键需求仍待补充，请先询问用户并等待回答。")
        if saved.execution_id != self.execution.execution_id:
            raise CanvasError(409, "brief_required", "请结合本轮要求沿用或更新已保存的简报。")
        return saved

    def save(self, request: SaveBrief) -> JsonObject:
        """Validate provenance and keep completed replay calls idempotent."""
        project_id = self.execution.project_id
        with self.projects.database.connect() as connection:
            self.projects.project(connection, project_id, writable=True)
            prior = self.projects.database.find(connection, f"brief_{project_id}", SavedBrief, project_id)
            if (
                prior is not None
                and prior.brief == request.brief
                and prior.execution_id == self.execution.execution_id
            ):
                return prior.model_dump(mode="json")
            references = [
                self.projects.version(connection, project_id, key)
                for key in request.brief.product_reference_ids
            ]
        for version in references:
            self.projects.content.read(version)
        with self.projects.database.connect(write=True) as connection:
            self.projects.project(connection, project_id, writable=True)
            key = f"brief_{project_id}"
            prior = self.projects.database.find(connection, key, SavedBrief, project_id)
            if (
                prior is not None
                and prior.brief == request.brief
                and prior.execution_id == self.execution.execution_id
            ):
                return prior.model_dump(mode="json")
            if (
                surface_for_execution(
                    self.projects.database, connection, project_id, self.execution.execution_id
                )
                is not None
            ):
                raise CanvasError(409, "needs_input", "追问卡片已发布，请等待用户确认后继续。")
            if request.expected_revision != (0 if prior is None else prior.revision):
                raise CanvasError(
                    409,
                    "revision_conflict",
                    "创作简报已更新，请按最新版本合并。",
                    {"current_brief": None if prior is None else prior.model_dump(mode="json")},
                )
            for message_id in request.brief.source_message_ids:
                message = self.projects.database.get(connection, message_id, Message)
                if message.project_id != project_id or message.role != "user":
                    raise CanvasError(422, "invalid_source", "简报来源必须是本项目用户消息。")
            self.validate_person_source(connection, request.brief)
            self.validate_product_references(request.brief, references)
            saved = SavedBrief(
                brief_id=key,
                project_id=project_id,
                execution_id=self.execution.execution_id,
                revision=1 if prior is None else prior.revision + 1,
                brief=request.brief,
            )
            self.projects.database.put(connection, "creative_brief", key, saved)
        return saved.model_dump(mode="json")

    def validate_person_source(self, connection: Connection, brief: CreativeBrief) -> None:
        """Check a person decision against the confirmed snapshot or a real user quote."""
        snapshot = self.execution.input_snapshot
        intent = snapshot.get("creative_intent")
        sources = snapshot.get("creative_intent_sources")
        mode = intent.get("person_mode") if isinstance(intent, dict) else None
        source = sources.get("person_mode") if isinstance(sources, dict) else None
        if brief.person_source is not None:
            if source != brief.person_source.model_dump(mode="json") or mode != brief.person_mode:
                raise CanvasError(422, "invalid_source", "人物模式必须与本轮已确认的用户选择一致。")
            return
        changed_confirmed_mode = isinstance(source, dict) and mode != brief.person_mode
        if changed_confirmed_mode and isinstance(source, dict) and source.get("setup_id") is None:
            raise CanvasError(422, "invalid_source", "本轮人物模式必须遵循用户确认。")
        if brief.person_mode == "none" and not changed_confirmed_mode:
            return
        message = (
            self.projects.database.find(
                connection, brief.person_source_message_id, Message, self.execution.project_id
            )
            if brief.person_source_message_id is not None
            else None
        )
        if (
            message is None
            or message.role != "user"
            or not brief.person_evidence.strip()
            or brief.person_evidence not in message.text
            or message.message_id not in brief.source_message_ids
            or (changed_confirmed_mode and message.message_id != self.execution.message_id)
        ):
            raise CanvasError(422, "invalid_source", "人物依据必须逐字引用本项目用户要求。")

    def validate_product_references(self, brief: CreativeBrief, versions: list[AssetVersion]) -> None:
        """Preserve locked originals and prevent person/style images from becoming product facts."""
        references = indexed_references(self.execution.input_snapshot)
        non_product_assets = {
            str(image["asset_id"])
            for image in references.values()
            if image.get("reference_kind") in {"person", "style"} and "asset_id" in image
        }
        if any(
            version.role == "preview"
            or version.reference_kind in {"person", "style"}
            or version.asset_id in non_product_assets
            for version in versions
        ):
            raise CanvasError(422, "invalid_reference", "人物、风格图和排版预览不能作为商品保真参考。")
        locked = {
            key
            for key, image in references.items()
            if image.get("reference_kind") == "product" and image.get("source") == "project_setup"
        }
        if (
            locked
            and brief.status == "ready"
            and (not brief.preserve_product or not locked.issubset(brief.product_reference_ids))
        ):
            raise CanvasError(422, "invalid_reference", "创作简报必须保留已锁定的商品原图。")

    def validate_layout(self, artwork: Artwork, layout: LayoutSpec, version: AssetVersion) -> None:
        """Reject unreadable or colliding text without silently shrinking it into place."""
        occupied: list[Region] = []
        intent = self.execution.input_snapshot.get("creative_intent")
        clean = isinstance(intent, dict) and intent.get("text_overlay_preference") == "clean_no_text"
        if (clean or layout.family == "product_only") and any(layer.text for layer in artwork.layers):
            raise CanvasError(422, "layout_invalid", "纯商品无字版式不能添加文字。")
        for layer in artwork.layers:
            if not layer.text:
                continue
            region = Region(x=layer.x, y=layer.y, width=layer.width, height=layer.height)
            margin_x = 0.05 * min(version.width, version.height) / version.width
            margin_y = 0.05 * min(version.width, version.height) / version.height
            safe_area = Region(x=margin_x, y=margin_y, width=1 - 2 * margin_x, height=1 - 2 * margin_y)
            if not contains(safe_area, region):
                raise CanvasError(
                    422,
                    "layout_invalid",
                    "文字需要短边至少5%的外边距；空间不足请重构底图，不把标题挤到画布边缘。",
                )
            if not any(contains(area, region) for area in layout.text_regions):
                raise CanvasError(422, "layout_invalid", "文字必须放在预先指定的文字区域内。")
            if any(intersects(region, area) for area in layout.protected_regions + occupied):
                raise CanvasError(422, "layout_collision", "文字区域重叠或覆盖主体保留区域。")
            if layer.align != layout.alignment:
                raise CanvasError(422, "layout_invalid", "同一版式的文字需沿统一轴线对齐。")
            font, lines, _ = fit_layer(layer, version.width, version.height)
            minimum = 24 if layer.kind == "title" else 14
            if font.size * 390 / version.width < minimum or len(lines) > (2 if layer.kind == "title" else 3):
                raise CanvasError(
                    422, "text_unreadable", "手机预览文字过小或行数过多，请精简文案或调整版式。"
                )
            occupied.append(region)

    def preview(self, request: PreviewComposition) -> JsonObject:
        """Persist an immutable render that can be supplied to a visual specialist."""
        brief = self.ready()
        with self.projects.database.connect() as connection:
            self.projects.project(connection, self.execution.project_id, writable=True)
            version = self.projects.version(
                connection, self.execution.project_id, request.artwork.asset_version_id
            )
        if version.role != "generated":
            raise CanvasError(422, "invalid_reference", "排版底图必须是本项目生成作品。")
        if (
            version.provenance.get("expected_width", version.width) != version.width
            or version.provenance.get("expected_height", version.height) != version.height
        ):
            raise CanvasError(422, "image_size_mismatch", "底图实际尺寸与计划不符，不能以目标尺寸交付。")
        self.validate_layout(request.artwork, request.layout, version)
        background = self.projects.content.read(version)
        data = render_artwork(background, request.artwork)
        digest = candidate_digest(request.artwork, brief)
        preview_id = (
            "preview_"
            + hashlib.sha256(
                f"{self.execution.execution_id}:{digest}:{request.layout.model_dump_json()}".encode()
            ).hexdigest()[:32]
        )
        content_hash = self.projects.content.install(data)
        preview = AssetVersion(
            asset_version_id=preview_id,
            asset_id=preview_id,
            parent_version_id=version.asset_version_id,
            project_id=self.execution.project_id,
            content_hash=content_hash,
            mime="image/png",
            width=version.width,
            height=version.height,
            role="preview",
            provenance={
                "execution_id": self.execution.execution_id,
                "candidate_digest": digest,
                "brief_revision": brief.revision,
                "artwork": request.artwork.model_dump(mode="json"),
                "layout": request.layout.model_dump(mode="json"),
                "product_reference_ids": list(brief.brief.product_reference_ids),
            },
        )
        with self.projects.database.connect(write=True) as connection:
            self.projects.database.put(connection, "asset_version", preview_id, preview)
        return {
            "status": "review_required",
            "preview_version_id": preview_id,
            "width": version.width,
            "height": version.height,
            "artwork": request.artwork.model_dump(mode="json"),
            "submission": {"reviewed_preview_ids": [preview_id]},
            "review_image_version_ids": [
                *brief.brief.product_reference_ids,
                version.asset_version_id,
                preview_id,
            ],
            "instruction": "将这些图片 ID 传入 vision 的 image_version_ids，检查后 record_artwork_review。",
        }

    def validate_delivery(self, artworks: list[Artwork]) -> None:
        """Allow only reviewed exact candidates from completed visual Runs to publish."""
        if not artworks:
            return
        brief = self.ready()
        with self.projects.database.connect() as connection:
            reviews = self.projects.database.records(
                connection, self.execution.project_id, "visual_review", VisualReview
            )
            tasks = self.projects.database.records(
                connection, self.execution.project_id, "agent_task", AgentTask
            )
        for artwork in artworks:
            with self.projects.database.connect() as connection:
                background = self.projects.version(
                    connection, self.execution.project_id, artwork.asset_version_id
                )
            if background.role == "preview":
                raise CanvasError(
                    422,
                    "preview_as_background",
                    "预览图已经包含文字。请用 reviewed_preview_ids 提交该预览，不能把它当作底图。",
                    {"reviewed_preview_ids": [background.asset_version_id]},
                )
            digest = candidate_digest(artwork, brief)
            completed = [
                review
                for review in reviews
                if review.execution_id == self.execution.execution_id
                and review.candidate_digest == digest
                and any(
                    task.execution_id == self.execution.execution_id
                    and task.role == "vision"
                    and task.session_id == review.session_id
                    and task.run_id == review.run_id
                    and task.state == "succeeded"
                    and bool(task.output and task.output.strip())
                    and review.preview_version_id in task.image_version_ids
                    for task in tasks
                )
            ]
            if not completed or not all(completed[-1].checks.model_dump().values()):
                raise CanvasError(
                    409, "visual_review_required", "这版作品尚未完成视觉审稿，修改后需重新预览检查。"
                )

    def review(
        self, request: RecordReview, run_id: str | None, image_version_ids: list[str], session_id: str
    ) -> JsonObject:
        """Record evidence only for the images supplied to an authorized visual run."""
        if not run_id or not session_id:
            raise CanvasError(403, "review_denied", "视觉审稿必须来自有效的专员执行。")
        with self.projects.database.connect(write=True) as connection:
            preview = self.projects.version(connection, self.execution.project_id, request.preview_version_id)
            required = {preview.asset_version_id, preview.parent_version_id}
            required.update(cast(list[str], preview.provenance.get("product_reference_ids", [])))
            if (
                preview.role != "preview"
                or not required.issubset(image_version_ids)
                or preview.provenance.get("execution_id") != self.execution.execution_id
            ):
                raise CanvasError(403, "review_denied", "审稿输入必须包含这版预览、底图及商品参考。")
            key = f"review_{preview.asset_version_id}_{run_id}"
            saved = VisualReview(
                review_id=key,
                project_id=self.execution.project_id,
                execution_id=self.execution.execution_id,
                preview_version_id=preview.asset_version_id,
                candidate_digest=str(preview.provenance["candidate_digest"]),
                session_id=session_id,
                run_id=run_id,
                checks=request.checks,
                findings=request.findings,
            )
            self.projects.database.put(connection, "visual_review", key, saved)
        return {"passed": all(request.checks.model_dump().values()), "findings": request.findings}
