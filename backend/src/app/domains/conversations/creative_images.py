import asyncio
import hashlib
import json
from typing import cast

from pleiad.contracts import JsonObject
from pleiad.messages.images import ImageReadScope, ImageReference, ResolvedImage, resolve_images
from pleiad.models.images.client import ImageClient
from pleiad.models.images.contracts import (
    ImageEditRequest,
    ImageGenerationRequest,
    ImageRecovery,
    ImageResult,
)
from pleiad.models.images.errors import ImageOperationError
from pleiad.sessions.store import complete_owned

from app.agents.tools.images_schemas import CreateImages
from app.core.db.connection import Connection
from app.core.exceptions import CanvasError
from app.core.types import identity
from app.domains.assets.models import AssetVersion
from app.domains.assets.resolver import ProjectImageResolver
from app.domains.conversations.creative_service import CreativeService
from app.domains.conversations.execution_models import Execution
from app.domains.conversations.task_models import AgentTask
from app.domains.model_settings.models import ModelConfiguration
from app.domains.model_settings.service import ModelManagement
from app.domains.projects.image_models import ImageOperation, ImagePlan, PlannedImage
from app.domains.projects.turn_context import indexed_references
from app.domains.system.credits_service import CreditService


class ImageOperations:
    """Apply per-execution image plans and retain durable no-resubmit boundaries."""

    def __init__(
        self,
        management: ModelManagement,
        execution: Execution,
        resolver: ProjectImageResolver,
        credits: CreditService | None = None,
    ) -> None:
        """Retain immutable execution and the original credential resolver."""
        self.management = management
        self.execution = execution
        self.resolver = resolver
        self.projects = resolver.projects
        self.credits = credits

    def guest_username(self) -> str | None:
        """Return the limited account frozen into this execution, if present."""
        actor_username = self.execution.input_snapshot.get("actor_username")
        actor_role = self.execution.input_snapshot.get("actor_role")
        if actor_role != "guest" or not isinstance(actor_username, str):
            return None
        return actor_username

    def credit_limit(self, total_count: int) -> JsonObject | None:
        """Report when a guest cannot afford every image in a proposed plan."""
        actor_username = self.guest_username()
        if self.credits is None or actor_username is None:
            return None
        summary = self.credits.summary_for_account(username=actor_username, unlimited=False)
        remaining = summary.remaining or 0
        required = self.credits.cost_image * total_count
        if required <= remaining:
            return None
        return {
            "status": "limited",
            "code": "insufficient_credits",
            "reason": (
                f"当前账号剩余模型积分（{remaining} 积分）不足以生成计划中的 {total_count} 张图片"
                f"（每张 {self.credits.cost_image} 积分），请减少出图张数或联系管理员补充额度。"
            ),
            "remaining_credits": remaining,
            "required_credits": required,
        }

    def plan(self, request: ImagePlan) -> JsonObject:
        """Persist a single immutable per-turn plan before any image submissions."""
        brief = CreativeService(self.projects, self.execution).ready()
        request = request.model_copy(update={"brief_revision": brief.revision})
        if brief.brief.preserve_product and not brief.brief.product_reference_ids:
            return {"status": "reference_required", "reason": "保留商品外观需要精确的商品参考图。"}
        if any(item.person_mode not in {"none", brief.brief.person_mode} for item in request.images):
            return {"status": "person_direction_required", "reason": "图片人物方式超出了已确认的创作简报。"}
        if any(item.width * item.height > 20_000_000 for item in request.images):
            return {"status": "invalid_request", "reason": "画幅不能超过 2000 万像素。"}
        intent = self.execution.input_snapshot.get("creative_intent")
        ratio = intent.get("aspect_ratio") if isinstance(intent, dict) else None
        if isinstance(ratio, str):
            width, height = (int(part) for part in ratio.split(":"))
            if any(item.width * height != item.height * width for item in request.images):
                return {"status": "invalid_request", "reason": f"图片尺寸须符合本轮选择的 {ratio} 比例。"}
        if self.execution.image_configuration_id is None:
            return {"status": "unavailable"}
        configuration = self.management.configuration(self.execution.image_configuration_id)
        if configuration.api_type == "volcengine_images" and any(
            not 921_600 <= item.width * item.height <= 4_624_220
            or max(item.width, item.height) > 16 * min(item.width, item.height)
            for item in request.images
        ):
            return {
                "status": "invalid_request",
                "reason": "Seedream 画幅需为 921600–4624220 像素，宽高比不超过 16。",
            }
        budget = cast(int, (configuration.image_options or {}).get("max_images_per_execution", 8))
        total_count = sum(image.count for image in request.images)
        purposes = [image.purpose for image in request.images]
        if len(set(purposes)) != len(purposes):
            return {"status": "invalid_request", "reason": "计划用途需唯一。"}
        key = f"image_plan_{self.execution.execution_id}"
        value = request.model_dump(mode="json")
        with self.projects.database.connect() as connection:
            plan = self.projects.database.find(connection, key, ImagePlan)
        if plan is not None:
            if plan != request:
                return {"status": "plan_exists", "plan": plan.model_dump(mode="json"), "image_budget": budget}
            return {"status": "planned", "plan": value, "image_budget": budget}
        if credit_limit := self.credit_limit(total_count):
            return credit_limit
        if total_count > budget:
            return {"status": "limited", "image_budget": budget}
        with self.projects.database.connect(write=True) as connection:
            plan = self.projects.database.find(connection, key, ImagePlan)
            if plan is None:
                self.projects.database.put(
                    connection, "image_plan", key, request, project_id=self.execution.project_id
                )
            elif plan != request:
                return {"status": "plan_exists", "plan": plan.model_dump(mode="json"), "image_budget": budget}
        return {"status": "planned", "plan": value, "image_budget": budget}

    async def create(self, request: CreateImages, run_id: str | None) -> JsonObject:
        """Submit once and persist the original SDK response before downloading its outputs."""
        if run_id is None:
            return {"status": "unavailable", "reason": "图片模型尚未配置"}
        admission = await complete_owned(asyncio.to_thread(self.admit, request))
        if isinstance(admission, dict):
            return admission
        operation, allocation, configuration = admission
        client = None
        try:
            native, scope = await asyncio.to_thread(
                self.request_input, request, allocation, configuration, operation.operation_id, run_id
            )
            key = (
                "download-only"
                if operation.recovery_hash is not None
                else await asyncio.to_thread(self.management.credential, configuration)
            )
            client = ImageClient(
                provider="volcengine" if configuration.api_type == "volcengine_images" else "openai",
                model=configuration.model_name,
                api_key=key,
                base_url=configuration.base_url,
                timeout_seconds=configuration.timeout_seconds,
            )
            if operation.recovery_hash is not None:
                raw = await asyncio.to_thread(self.projects.content.read_blob, operation.recovery_hash)
                recovery = ImageRecovery.model_validate_json(raw)
                if (
                    recovery.operation_id != operation.operation_id
                    or recovery.request_digest != native.payload_digest()
                ):
                    raise ValueError("Image recovery does not match the original request")
                result = await client.recover(recovery)
            else:
                client.validate_capabilities(native)
                try:
                    client.adapter.validate(client.model, native)
                except ValueError:
                    return await complete_owned(
                        asyncio.to_thread(self.fail, operation.operation_id, "invalid_request")
                    )
                images: tuple[ResolvedImage, ...] = ()
                if isinstance(native, ImageEditRequest):
                    assert scope is not None
                    images = await resolve_images(
                        native.references, self.resolver, scope, client.image_limits
                    )
                recovery = await client.send(native, images, scope=scope)
                # Finish this storage boundary even if cancellation arrives after provider acceptance.
                await complete_owned(asyncio.to_thread(self.save_recovery, operation.operation_id, recovery))
                result = await client.materialize(recovery)
            return await complete_owned(
                asyncio.to_thread(self.install_result, operation.operation_id, request, allocation, result)
            )
        except asyncio.CancelledError:
            await complete_owned(asyncio.to_thread(self.fail, operation.operation_id, "cancelled"))
            raise
        except (ImageOperationError, CanvasError, ValueError) as error:
            reason = error.code if isinstance(error, (CanvasError, ImageOperationError)) else "invalid_output"
            return await complete_owned(asyncio.to_thread(self.fail, operation.operation_id, reason))
        finally:
            if client is not None:
                await complete_owned(client.aclose())

    def admit(
        self, request: CreateImages
    ) -> tuple[ImageOperation, PlannedImage, ModelConfiguration] | JsonObject:
        """Reserve the business budget once, or reuse the exact durable operation."""
        configuration_id = self.execution.image_configuration_id
        if configuration_id is None:
            return {"status": "unavailable", "reason": "图片模型尚未配置"}
        configuration = self.management.configuration(configuration_id)
        if configuration.binding_fingerprint != self.execution.image_binding_fingerprint:
            raise ValueError("Image model binding changed")
        if configuration.api_type == "volcengine_images" and (
            request.count != 1 or len(request.reference_version_ids) > 10
        ):
            return {"status": "invalid_request", "reason": "Seedream 每次生成一张图，最多使用十张参考图。"}
        options = configuration.image_options or {}
        with self.projects.database.connect() as connection:
            plan = self.projects.database.find(
                connection, f"image_plan_{self.execution.execution_id}", ImagePlan
            )
        if plan is None:
            return {"status": "plan_required", "reason": "请先保存简报并规划图片用途、尺寸、人物与版式。"}
        allocation = next((item for item in plan.images if item.purpose == request.purpose), None)
        if allocation is None:
            return {"status": "invalid_request", "reason": "用途不在本轮图片计划中。"}
        effective_options = {
            "size": f"{allocation.width}x{allocation.height}",
            "quality": options.get("quality", "auto"),
            "provider_options": {"watermark": options.get("watermark", False)}
            if configuration.api_type == "volcengine_images"
            else {},
        }
        digest = hashlib.sha256(
            json.dumps(
                {
                    "configuration": configuration_id,
                    "operation_version": 3,
                    "effective_options": effective_options,
                    **request.model_dump(),
                },
                sort_keys=True,
                ensure_ascii=False,
            ).encode()
        ).hexdigest()
        operation_id = (
            "image_" + hashlib.sha256(f"{self.execution.execution_id}:{digest}".encode()).hexdigest()
        )
        database = self.projects.database
        with database.connect(write=True) as connection:
            existing = database.find(connection, operation_id, ImageOperation)
            if existing is not None:
                if existing.state == "succeeded" or existing.recovery_hash is None:
                    return self.operation_result(connection, existing)
                return existing, allocation, configuration
            brief = CreativeService(self.projects, self.execution).ready()
            if plan.brief_revision != brief.revision:
                return {"status": "stale_plan", "reason": "需求已更新，请在下一轮按新简报重新规划。"}
            if brief.brief.preserve_product and (
                not brief.brief.product_reference_ids
                or not set(brief.brief.product_reference_ids).issubset(request.reference_version_ids)
            ):
                return {
                    "status": "reference_required",
                    "reason": "保留商品必须传入简报中的商品原图，不可仅凭文字重画。",
                }
            plan = self.projects.database.find(
                connection, f"image_plan_{self.execution.execution_id}", ImagePlan
            )
            if plan is None:
                return {"status": "plan_required", "reason": "请先规划图片用途与张数。"}
            allocation = next((item for item in plan.images if item.purpose == request.purpose), None)
            if allocation is None:
                return {"status": "invalid_request", "reason": "用途不在本轮图片计划中。"}
            previous = database.records(
                connection, self.execution.project_id, "image_operation", ImageOperation
            )
            budget = cast(int, (configuration.image_options or {}).get("max_images_per_execution", 8))
            used = sum(
                op.requested_count for op in previous if op.execution_id == self.execution.execution_id
            )
            if used + request.count > budget:
                return {
                    "status": "limited",
                    "reason": "本轮图片预算已用尽。",
                    "image_budget": budget,
                    "used": used,
                }
            purpose_used = sum(
                op.requested_count
                for op in previous
                if op.execution_id == self.execution.execution_id and op.purpose == request.purpose
            )
            if purpose_used + request.count > allocation.count + allocation.max_revisions:
                return {"status": "limited", "reason": "该用途的计划张数已用尽。"}
            revised = None
            if request.revises_version_id is not None:
                revised = self.projects.version(
                    connection, self.execution.project_id, request.revises_version_id
                )
                if (
                    revised.role != "generated"
                    or request.revises_version_id not in request.reference_version_ids
                    or request.count != 1
                ):
                    return {
                        "status": "invalid_request",
                        "reason": "修改版本需引用一张已有作品，且每次仅修改一张。",
                    }
            project = self.projects.project(connection, self.execution.project_id, writable=True)
            versions = [
                self.projects.version(connection, project.project_id, key)
                for key in request.reference_version_ids
            ]
            if any(version.role == "preview" for version in versions):
                return {
                    "status": "invalid_request",
                    "reason": "带字排版预览仅用于审稿，不能替代商品或底图参考。",
                }
            labeled = indexed_references(self.execution.input_snapshot)
            person_assets = {
                str(image["asset_id"])
                for image in labeled.values()
                if image.get("reference_kind") == "person" and isinstance(image.get("asset_id"), str)
            }
            if allocation.person_mode == "none" and any(
                version.reference_kind == "person" or version.asset_id in person_assets
                for version in versions
            ):
                return {"status": "invalid_request", "reason": "无人物图片不能使用人物参考照。"}
            if configuration.api_type == "volcengine_images" and any(
                min(version.width, version.height) <= 14
                or max(version.width, version.height) > 16 * min(version.width, version.height)
                for version in versions
            ):
                return {"status": "invalid_request", "reason": "参考图不满足 Seedream 最小边长或宽高比限制。"}
            references = [
                version.asset_version_id
                for version in versions
                if version.role in {"reference", "normalized_reference"}
            ]
            if references:
                tasks = database.records(connection, project.project_id, "agent_task", AgentTask)
                covered = set().union(
                    *(
                        set(task.image_version_ids)
                        for task in tasks
                        if task.execution_id == self.execution.execution_id
                        and task.role == "vision"
                        and task.state == "succeeded"
                        and task.output is not None
                        and task.output.strip()
                    )
                )
                if not set(references).issubset(covered):
                    return {
                        "status": "vision_required",
                        "reason": "请先安排视觉专员读取本轮商品参考图，取得有效分析后再生成图片。",
                        "reference_version_ids": [key for key in references],
                    }
            if self.credits is not None and (actor_username := self.guest_username()) is not None:
                try:
                    self.credits.charge_in_tx(
                        connection,
                        username=actor_username,
                        unlimited=False,
                        entry_id=f"image:{operation_id}",
                        cost=self.credits.cost_image * request.count,
                        reason="image_generation",
                        project_id=self.execution.project_id,
                        execution_id=self.execution.execution_id,
                    )
                except CanvasError as error:
                    if error.code != "insufficient_credits":
                        raise
                    remaining = error.details.get("remaining", 0)
                    required = error.details.get("required", 0)
                    return {
                        "status": "limited",
                        "code": "insufficient_credits",
                        "reason": error.message,
                        "remaining_credits": remaining if isinstance(remaining, int) else 0,
                        "required_credits": required if isinstance(required, int) else 0,
                    }
            operation = ImageOperation(
                operation_id=operation_id,
                project_id=project.project_id,
                execution_id=self.execution.execution_id,
                configuration_id=configuration_id,
                digest=digest,
                state="submitted",
                requested_count=request.count,
                purpose=request.purpose,
            )
            database.put(connection, "image_operation", operation_id, operation)
        return operation, allocation, configuration

    def request_input(
        self,
        request: CreateImages,
        allocation: PlannedImage,
        configuration: ModelConfiguration,
        operation_id: str,
        run_id: str,
    ) -> tuple[ImageGenerationRequest, ImageReadScope | None]:
        """Reconstruct the original SDK request from the immutable plan and version metadata."""
        options = configuration.image_options or {}
        common = {
            "operation_id": operation_id,
            "prompt": self.generation_prompt(request, allocation),
            "count": request.count,
            "size": f"{allocation.width}x{allocation.height}",
            "quality": options.get("quality", "auto"),
            "provider_options": {"watermark": options.get("watermark", False)}
            if configuration.api_type == "volcengine_images"
            else {},
        }
        if not request.reference_version_ids:
            return ImageGenerationRequest.model_validate(common), None
        with self.projects.database.connect() as connection:
            project = self.projects.project(connection, self.execution.project_id)
            versions = [
                self.projects.version(connection, project.project_id, key)
                for key in request.reference_version_ids
            ]
        references = tuple(
            ImageReference(
                reference=version.asset_version_id,
                sha256=version.content_hash,
                mime=version.mime,
                width=version.width,
                height=version.height,
            )
            for version in versions
        )
        return (
            ImageEditRequest.model_validate(
                {**common, "references": references, "base_reference": references[0]}
            ),
            ImageReadScope(session_id=project.main_session_id, run_id=run_id),
        )

    def save_recovery(self, operation_id: str, recovery: ImageRecovery) -> None:
        """Durably retain the SDK response before downloading any generated bytes."""
        digest = self.projects.content.install(recovery.model_dump_json().encode())
        database = self.projects.database
        with database.connect(write=True) as connection:
            current = database.get(connection, operation_id, ImageOperation)
            if current.state == "succeeded" or current.recovery_hash is not None:
                return
            database.put(
                connection,
                "image_operation",
                operation_id,
                current.model_copy(update={"recovery_hash": digest}),
            )

    def install_result(
        self,
        operation_id: str,
        request: CreateImages,
        allocation: PlannedImage,
        result: ImageResult,
    ) -> JsonObject:
        """Prepare bytes outside the transaction, then install one set of immutable versions."""
        prepared = [self.projects.content.prepare(image.data, image.mime) for image in result.images]
        database = self.projects.database
        with database.connect(write=True) as connection:
            current = database.get(connection, operation_id, ImageOperation)
            if current.state == "succeeded":
                return self.operation_result(connection, current)
            revised = (
                None
                if request.revises_version_id is None
                else self.projects.version(connection, current.project_id, request.revises_version_id)
            )
            outputs = [
                AssetVersion(
                    asset_version_id=identity("av"),
                    asset_id=revised.asset_id if revised else identity("asset"),
                    project_id=current.project_id,
                    parent_version_id=revised.asset_version_id if revised else None,
                    content_hash=content.normalized_hash,
                    mime="image/png",
                    width=content.normalized_size[0],
                    height=content.normalized_size[1],
                    role="generated",
                    provenance={
                        "source": "image_model",
                        "execution_id": self.execution.execution_id,
                        "operation_id": operation_id,
                        "configuration_id": current.configuration_id,
                        "provider_request_id": result.provider_request_id,
                        "prompt": request.prompt,
                        "purpose": request.purpose,
                        "reference_version_ids": list(request.reference_version_ids),
                        "expected_width": allocation.width,
                        "expected_height": allocation.height,
                        "person_mode": allocation.person_mode,
                        "layout": allocation.layout.model_dump(mode="json"),
                        "effective_prompt": self.generation_prompt(request, allocation),
                        "revised_prompt": image.revised_prompt,
                    },
                )
                for content, image in zip(prepared, result.images, strict=True)
            ]
            for version in outputs:
                database.put(connection, "asset_version", version.asset_version_id, version)
                database.emit(
                    connection, current.project_id, "asset.version.created", version.asset_version_id, 1, {}
                )
            saved = current.model_copy(
                update={
                    "state": "succeeded",
                    "reason": "size_mismatch"
                    if any(v.width != allocation.width or v.height != allocation.height for v in outputs)
                    else None,
                    "asset_version_ids": [version.asset_version_id for version in outputs],
                    "provider_request_id": result.provider_request_id,
                    "usage": None if result.usage is None else result.usage.model_dump(mode="json"),
                }
            )
            database.put(connection, "image_operation", operation_id, saved)
            return self.operation_result(connection, saved)

    def fail(self, operation_id: str, reason: str) -> JsonObject:
        """Retain recovery data and a concurrent success when recording a failed attempt."""
        database = self.projects.database
        with database.connect(write=True) as connection:
            current = database.get(connection, operation_id, ImageOperation)
            if current.state == "succeeded":
                return self.operation_result(connection, current)
            state = (
                "failed"
                if reason in {"authentication", "unsupported_capability", "invalid_request"}
                else "unknown"
            )
            saved = current.model_copy(update={"state": state, "reason": reason})
            database.put(connection, "image_operation", operation_id, saved)
            return {
                **self.operation_result(connection, saved),
                "message": "原图片结果已保存，可使用完全相同的参数重取，不会再次生成。"
                if saved.recovery_hash is not None
                else "图片调用结果待核实，请勿再次提交生成。",
            }

    def generation_prompt(self, request: CreateImages, allocation: PlannedImage) -> str:
        """Attach explicit visual constraints instead of leaving scene completion implicit."""
        people = {
            "none": "画面仅展示商品和环境，不出现人物、脸、手、人体或背景路人。",
            "hands_only": "人物仅限演示所需的手部，不出现脸或完整人物。",
            "body_without_face": "允许不露脸上身展示，脸部不得出现在画面中。",
            "model_with_face": "允许简报指定的模特上身展示。",
        }
        empty_regions = "；".join(
            f"横向 {area.x:.0%}–{area.x + area.width:.0%}、纵向 {area.y:.0%}–{area.y + area.height:.0%}"
            for area in allocation.layout.text_regions
        )
        subject_regions = "；".join(
            f"横向 {area.x:.0%}–{area.x + area.width:.0%}、纵向 {area.y:.0%}–{area.y + area.height:.0%}"
            for area in allocation.layout.protected_regions
        )
        descriptions = {
            "product": "以商品外观、颜色和结构为准",
            "person": "仅参考获准的人物外观，不从图中替换商品或升级人物范围",
            "style": "仅参考构图、光影和场景，不从图中替换商品或加入人物",
        }
        references = indexed_references(self.execution.input_snapshot)
        roles = []
        for index, version_id in enumerate(request.reference_version_ids, start=1):
            purpose = references.get(version_id, {}).get("reference_kind")
            if isinstance(purpose, str) and purpose in descriptions:
                roles.append(f"第 {index} 张参考图：{descriptions[purpose]}。")
        return (
            "根据参考商品重新设计构图，不能直接照搬参考图的主体占比。\n"
            f"{people[allocation.person_mode]}\n"
            f"用途：{allocation.channel} / {allocation.placement}；"
            f"画幅 {allocation.width}x{allocation.height}。\n"
            f"预留空白的具体区域（左上角为原点）：{empty_regions or '无需专用文字区'}。"
            f"商品整体的目标位置：{subject_regions or '按用户要求安排'}。"
            "若有文字区，完整商品必须放在该区域之外，包含帽子、袖子、包装等所有突出部分。"
            "商品不能越过目标区域边界；如果放不下，整体等比缩小，宁可让商品小一些也不要侵占留白。"
            "保留商品外观、颜色与结构，但不必保留参考图的主体大小和位置；"
            "可以整体等比缩小并移动商品以实现构图，不能裁掉或压缩商品。"
            "底图不烧入营销标题、副标题或卖点，保留商品自身真实印字。\n"
            + ("\n".join(roles) + "\n" if roles else "")
            + f"内容与风格要求：{request.prompt}"
        )

    def operation_result(self, connection: Connection, saved: ImageOperation) -> JsonObject:
        """Distinguish safe download recovery from unknown provider acceptance."""
        versions = [
            self.projects.version(connection, saved.project_id, key) for key in saved.asset_version_ids
        ]
        if saved.state == "succeeded":
            status = "needs_revision" if saved.reason == "size_mismatch" else "succeeded"
        elif saved.recovery_hash is not None:
            status = "download_pending"
        else:
            status = "unknown" if saved.state == "submitted" else saved.state
        return {
            "status": status,
            "can_recover": status == "download_pending",
            "asset_version_ids": list(saved.asset_version_ids),
            "reason": saved.reason,
            "images": [
                {"asset_version_id": v.asset_version_id, "width": v.width, "height": v.height}
                for v in versions
            ],
        }
