import asyncio

from pleiad.contracts import JsonObject
from pleiad.tools.base import FunctionTool
from pleiad.tools.contracts import ToolContext, ToolDescriptor, ToolPolicy

from app.agents.tools.creative_schemas import (
    PresentClarificationUI,
    PreviewComposition,
    RecordReview,
    SaveBrief,
)
from app.domains.conversations.a2ui_service import SURFACE_GUIDANCE, Clarifications
from app.domains.conversations.creative_service import CreativeService
from app.domains.conversations.execution_models import Execution
from app.domains.projects.service import Projects


class CreativeTools:
    """Adapt SDK tool contracts to the creative application service."""

    def __init__(self, projects: Projects, execution: Execution) -> None:
        self.projects = projects
        self.execution = execution
        self.service = CreativeService(projects, execution)

    async def save(self, context: ToolContext, arguments: JsonObject) -> JsonObject:
        """Validate SDK arguments before saving creative decisions."""
        return await asyncio.to_thread(self.service.save, SaveBrief.model_validate(arguments))

    async def present(self, context: ToolContext, arguments: JsonObject) -> JsonObject:
        """Publish the current card and tell the coordinator to finish this turn."""
        request = PresentClarificationUI.model_validate(arguments)
        surface = await asyncio.to_thread(Clarifications(self.projects).open, self.execution, request.surface)
        return {
            "status": surface.state,
            "surface_id": surface.surface_id,
            "final_reply": SURFACE_GUIDANCE,
            "stop": True,
        }

    async def preview(self, context: ToolContext, arguments: JsonObject) -> JsonObject:
        """Validate SDK arguments before producing a reviewable composition."""
        return await asyncio.to_thread(self.service.preview, PreviewComposition.model_validate(arguments))

    def review_tool(self, image_version_ids: list[str], session_id: str) -> FunctionTool:
        """Bind review authority to the exact images in this visual Work's input."""

        async def review(context: ToolContext, arguments: JsonObject) -> JsonObject:
            return await asyncio.to_thread(
                self.service.review,
                RecordReview.model_validate(arguments),
                context.run_id,
                image_version_ids,
                session_id,
            )

        return FunctionTool(
            ToolDescriptor(
                name="record_artwork_review",
                code="canvas_visual_review_v1",
                description="After viewing ALL supplied product, background and composed images, "
                "record each visual criterion honestly. False checks require revision.",
            ),
            review,
            RecordReview,
            policy=ToolPolicy(idempotent=True),
        )

    def tools(self) -> tuple[FunctionTool, ...]:
        """Expose brief and preview operations to the coordinator only."""
        return (
            FunctionTool(
                ToolDescriptor(
                    name="save_creative_brief",
                    code="canvas_creative_brief_v1",
                    description="Save known requirements and sources before image work. "
                    "Use needs_input with 1–3 focused questions when direction is unresolved, "
                    "then call present_clarification_ui and end the turn. Default person_mode is none. "
                    "Use ready only when critical choices are resolved; reuse prior revision.",
                ),
                self.save,
                SaveBrief,
                policy=ToolPolicy(idempotent=True),
            ),
            FunctionTool(
                ToolDescriptor(
                    name="present_clarification_ui",
                    code="canvas_clarification_ui_v1",
                    description="After saving needs_input, publish one card and finish this turn with the "
                    "returned final_reply. Define a rooted flat catalog tree and bound defaults under "
                    "data_model.answers. Use /answers/person_mode, /answers/channels, "
                    "/answers/text_overlay or /answers/aspect_ratio for known intent, and title/labels "
                    "in the user's language. Person labels are 无人物, 仅手部, 不露脸, 露脸模特. "
                    "Use a submit_clarification button. Declare use_defaults only when its defaults "
                    "answer every required field. Use text fields for facts supplied by the user.",
                ),
                self.present,
                PresentClarificationUI,
                policy=ToolPolicy(idempotent=True),
            ),
            FunctionTool(
                ToolDescriptor(
                    name="preview_artwork",
                    code="canvas_preview_artwork_v1",
                    description="Render exact editable text layers with a layout specification. "
                    "Checks mobile readability, alignment and region collisions. "
                    "Send returned image IDs to a vision specialist for actual visual review.",
                ),
                self.preview,
                PreviewComposition,
                policy=ToolPolicy(idempotent=True),
            ),
        )
