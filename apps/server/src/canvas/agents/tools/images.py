import asyncio

from pleiad.contracts import JsonObject
from pleiad.tools.base import FunctionTool
from pleiad.tools.contracts import ToolContext, ToolDescriptor, ToolPolicy

from canvas.application.assets.resolver import ProjectImageResolver
from canvas.application.creative.images import ImageOperations
from canvas.application.credits.service import CreditService
from canvas.application.model_settings.service import ModelManagement
from canvas.contracts.tools.images import CreateImages
from canvas.domain.executions import Execution
from canvas.domain.images import ImagePlan


class ImageTools:
    """Register SDK image tools and adapt their validated inputs to application operations."""

    def __init__(
        self,
        management: ModelManagement,
        execution: Execution,
        resolver: ProjectImageResolver,
        credits: CreditService | None = None,
    ) -> None:
        """Retain immutable execution and the original credential resolver."""
        self.execution = execution
        self.service = ImageOperations(management, execution, resolver, credits)

    def plan_tool(self) -> FunctionTool:
        """Let the coordinator declare the actual deliverables within the configured budget."""
        return FunctionTool(
            ToolDescriptor(
                name="plan_images",
                code="canvas_plan_images_v1",
                description="After saving a ready brief, plan each image's purpose, channel, placement, "
                "pixel width/height, person_mode and layout. Seedream supports 921600–4624220 pixels "
                "and aspect ratios up to 16. Count is intended deliverables; max_revisions allows bounded "
                "corrections within the shared budget. Reuse each purpose in create_images.",
            ),
            self.plan,
            ImagePlan,
            policy=ToolPolicy(idempotent=True),
        )

    def tool(self) -> FunctionTool:
        """Expose the binding fingerprint as part of the SDK recovery identity."""
        return FunctionTool(
            ToolDescriptor(
                name="create_images",
                code=f"create_images:v2:{self.execution.image_binding_fingerprint}",
                description="Generate or edit product images only when requested by the user. "
                "Use exact reference_version_ids to preserve the product or edit an existing image. "
                "Include the user's annotation requirements in the prompt. Creates new immutable versions. "
                "Use count=1 for Seedream; at most ten reference images. "
                "When can_recover is true, repeat with completely identical arguments to fetch the original "
                "result without generating again. Never change arguments to recover an existing result. "
                "Never retry an unknown operation without can_recover, or claim an image exists without "
                "returned asset IDs.",
            ),
            self.create,
            CreateImages,
            policy=ToolPolicy(timeout_seconds=600, max_retries=0, idempotent=True),
        )

    async def plan(self, context: ToolContext, arguments: JsonObject) -> JsonObject:
        """Validate the SDK tool payload for a per-turn image plan."""
        return await asyncio.to_thread(self.service.plan, ImagePlan.model_validate(arguments))

    async def create(self, context: ToolContext, arguments: JsonObject) -> JsonObject:
        """Carry the actual SDK run identity into a guarded image operation."""
        return await self.service.create(CreateImages.model_validate(arguments), context.run_id)
