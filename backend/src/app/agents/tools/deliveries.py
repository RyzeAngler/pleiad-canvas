from pleiad.contracts import JsonObject
from pleiad.tools.base import FunctionTool
from pleiad.tools.contracts import ToolContext, ToolDescriptor, ToolPolicy

from app.agents.tools.deliveries_schemas import SubmitDelivery
from app.domains.conversations.execution_models import Execution
from app.domains.deliveries.service import Deliveries


def delivery_tool(service: Deliveries, execution: Execution) -> FunctionTool:
    """Give only the coordinator authority to publish one consolidated portfolio."""

    async def submit(context: ToolContext, arguments: JsonObject) -> JsonObject:
        request = SubmitDelivery.model_validate(arguments)
        return service.submit_reviewed(execution, context.run_id, request)

    return FunctionTool(
        ToolDescriptor(
            name="submit_delivery",
            code="canvas_submit_delivery_v1",
            description="Publish the final editable portfolio after reviewing all child outputs. "
            "Call once with the actual publication_text and artworks, never infer copy from task titles. "
            "publication_text must be ready-to-publish plain text with paragraphs, emoji and hashtags, "
            "without Markdown headings, bold/italic markers, decorative rules, tables or code fences. "
            "For images prefer reviewed_preview_ids and omit artworks: the host restores the exact reviewed "
            "editable composition. Never use a preview ID as artwork.asset_version_id. "
            "Use only returned generated asset_version_id values. Each artwork has a unique artwork_id, "
            "a purpose title, and editable text layers using normalized x/y/width/height (0..1), "
            "font_size in image pixels, font_family sans/serif, #rrggbb color and left/center/right align. "
            "Use kind title/subtitle/selling_point. Keep regions within the image. Background generation "
            "must omit final marketing lettering, which belongs in these layers. Text-only requests may "
            "submit no artworks. A published portfolio is protected from late AI replacement.",
        ),
        submit,
        SubmitDelivery,
        policy=ToolPolicy(timeout_seconds=30, max_retries=0, idempotent=True),
    )
