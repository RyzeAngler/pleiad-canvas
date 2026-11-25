import asyncio
import base64
import io
import json
from datetime import UTC, datetime
from types import SimpleNamespace

import httpx
import pytest
from canvas.agents.tools.creative import CreativeTools
from canvas.agents.tools.deliveries import delivery_tool
from canvas.agents.tools.images import ImageTools
from canvas.application.a2ui.service import SURFACE_GUIDANCE
from canvas.application.assets.resolver import ProjectImageResolver
from canvas.application.creative.service import current_brief
from canvas.application.deliveries.service import Deliveries
from canvas.contracts.http.commands import Command, SendMessage
from canvas.domain.creative import CreativeBrief
from canvas.domain.deliveries import Artwork, TextLayer
from canvas.domain.errors import CanvasError
from canvas.domain.images import PlannedImage
from canvas.domain.model_settings import ModelConfiguration
from canvas.domain.tasks import AgentTask
from canvas.runtime.collaboration import load_tool
from canvas.runtime.context import conversation_limits
from canvas.runtime.coordinator import Coordinator
from canvas.runtime.host import Owner
from PIL import Image
from pleiad.models.images.client import ImageClient
from pleiad.sessions.records import RunReceipt
from pleiad.tools.base import FunctionTool, ToolFailure
from pleiad.tools.contracts import ToolCall, ToolContext
from pleiad.tools.runtime import ToolRuntime
from pydantic import ValidationError

from tests.conftest import ModelBoundary, generated_image
from tests.test_agent_tasks import DelegatingModel
from tests.test_owner import enqueue


def png(width=800, height=800):
    output = io.BytesIO()
    Image.new("RGB", (width, height), "#e9ece5").save(output, format="PNG")
    return output.getvalue()


def upload(projects, project_id, key="reference"):
    prepared = projects.content.prepare(png(), "image/png")
    return projects.upload(project_id, key, prepared).result["asset_version"]["asset_version_id"]


def brief_data(execution, **changes):
    return {
        "status": "ready",
        "requirements": "制作商品图，保持纯商品展示",
        "source_message_ids": [execution.message_id],
        "preserve_product": False,
        **changes,
    }


def plan_item(purpose="cover", width=800, height=800, **changes):
    return {
        "purpose": purpose,
        "reason": "用户要求的商品展示",
        "channel": "商品页",
        "placement": "详情首屏",
        "width": width,
        "height": height,
        "layout": {"family": "product_only", "reading_order": "商品优先"},
        **changes,
    }


def image_tools(projects, tmp_path, execution):
    config = ModelConfiguration(
        configuration_id="creative-image",
        role="image",
        configuration_number=1,
        api_type="openai_images",
        base_url="https://images.invalid/v1",
        model_name="image-test",
        timeout_seconds=10,
        text_options=None,
        image_options={"size": "1024x1024", "quality": "auto", "max_images_per_execution": 8},
        credential_version_id="key",
        binding_fingerprint="creative-image-binding",
    )
    execution = execution.model_copy(
        update={
            "image_configuration_id": config.configuration_id,
            "image_binding_fingerprint": config.binding_fingerprint,
        }
    )
    management = SimpleNamespace(configuration=lambda key: config, credential=lambda config: "test")
    return ImageTools(management, execution, ProjectImageResolver(projects, execution.project_id))


def image_provider(monkeypatch, sizes=None):
    calls = []

    def provider(request):
        body = json.loads(request.content)
        calls.append(body)
        width, height = sizes if sizes else map(int, body["size"].split("x"))
        return httpx.Response(
            200, json={"data": [{"b64_json": base64.b64encode(png(width, height)).decode()}]}
        )

    monkeypatch.setattr(
        "canvas.application.creative.images.ImageClient",
        lambda **kwargs: ImageClient(**kwargs, transport=httpx.MockTransport(provider)),
    )
    return calls


async def save_ready(projects, execution, **changes):
    return await CreativeTools(projects, execution).save(
        ToolContext(call_id="brief", run_id="root"),
        {"brief": brief_data(execution, **changes)},
    )


async def candidate(projects):
    project_id, execution = enqueue(projects)
    reference = upload(projects, project_id)
    await save_ready(projects, execution, preserve_product=True, product_reference_ids=[reference])
    background = generated_image(projects, project_id, reference, execution.execution_id)
    artwork = Artwork(
        artwork_id="cover",
        title="商品首屏",
        asset_version_id=background.asset_version_id,
        layers=[
            TextLayer(layer_id="title", text="冬日新色", x=0.06, y=0.06, width=0.8, height=0.18, font_size=64)
        ],
    )
    layout = {
        "family": "top_text",
        "reading_order": "标题、商品",
        "text_regions": [{"x": 0.04, "y": 0.04, "width": 0.92, "height": 0.22}],
        "protected_regions": [{"x": 0.1, "y": 0.3, "width": 0.8, "height": 0.65}],
    }
    creative = CreativeTools(projects, execution)
    preview = await creative.preview(
        ToolContext(call_id="preview", run_id="root"), {"artwork": artwork.model_dump(), "layout": layout}
    )
    return creative, artwork, layout, preview


async def review_candidate(creative, preview, **checks):
    verdict = dict.fromkeys(
        [
            "person_matches",
            "product_matches",
            "layout_matches",
            "text_legible",
            "copy_grounded",
            "overall_quality",
        ],
        True,
    )
    verdict.update(checks)
    context = ToolContext(call_id="review", run_id="vision-run")
    result = await creative.review_tool(preview["review_image_version_ids"], "vision-session").execute(
        context,
        {
            "preview_version_id": preview["preview_version_id"],
            "checks": verdict,
            "findings": "逐项核对实际图像。",
        },
    )
    task = AgentTask(
        task_id="visual-review",
        project_id=creative.execution.project_id,
        execution_id=creative.execution.execution_id,
        title="审稿",
        instructions="检查合成成品",
        role="vision",
        state="succeeded",
        session_id="vision-session",
        run_id=context.run_id,
        output="已检查商品、人物和排版。",
        image_version_ids=preview["review_image_version_ids"],
    )
    with creative.projects.database.connect(write=True) as connection:
        creative.projects.database.put(connection, "agent_task", task.task_id, task)
    return result, task


def test_brief_defaults_to_product_only_and_requires_explicit_person_source(projects):
    _, execution = enqueue(projects)
    brief = CreativeBrief.model_validate(brief_data(execution))
    assert brief.person_mode == "none"
    assert PlannedImage.model_validate(plan_item()).person_mode == "none"
    with pytest.raises(ValidationError, match="quoted user request"):
        CreativeBrief.model_validate(brief_data(execution, person_mode="model_with_face"))


@pytest.mark.parametrize("status,questions", [("ready", ["是否上身？"]), ("needs_input", [])])
def test_brief_status_and_unanswered_questions_cannot_contradict(projects, status, questions):
    _, execution = enqueue(projects)
    with pytest.raises(ValidationError, match="needs_input requires"):
        CreativeBrief.model_validate(brief_data(execution, status=status, open_questions=questions))


async def test_pending_brief_blocks_image_planning_and_existing_plan_generation(
    projects, tmp_path, monkeypatch
):
    _, execution = enqueue(projects)
    tool = image_tools(projects, tmp_path, execution)
    calls = image_provider(monkeypatch)
    await save_ready(projects, execution)
    context = ToolContext(call_id="plan", run_id="root")
    await tool.plan(context, {"images": [plan_item()]})
    await CreativeTools(projects, execution).save(
        context,
        {
            "expected_revision": 1,
            "brief": brief_data(execution, status="needs_input", open_questions=["用于主图还是详情页？"]),
        },
    )
    for operation, arguments in [
        (tool.plan, {"images": [plan_item()]}),
        (tool.create, {"purpose": "cover", "prompt": "城市氛围"}),
    ]:
        with pytest.raises(CanvasError) as error:
            await operation(context, arguments)
        assert error.value.code == "needs_input"
    assert calls == []


async def test_preserve_product_requires_original_reference_and_visual_coverage(
    projects, tmp_path, monkeypatch
):
    project_id, execution = enqueue(projects)
    reference = upload(projects, project_id)
    await save_ready(projects, execution, preserve_product=True, product_reference_ids=[reference])
    tool = image_tools(projects, tmp_path, execution)
    calls = image_provider(monkeypatch)
    context = ToolContext(call_id="image", run_id="root")
    await tool.plan(context, {"images": [plan_item()]})
    assert (await tool.create(context, {"purpose": "cover", "prompt": "衣服"}))[
        "status"
    ] == "reference_required"
    other_reference = upload(projects, project_id, "unseen-reference")
    task = AgentTask(
        task_id="analysis",
        project_id=project_id,
        execution_id=execution.execution_id,
        title="看图",
        instructions="看图",
        role="vision",
        state="succeeded",
        output="看过其他图片",
        image_version_ids=[other_reference],
    )
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "agent_task", task.task_id, task)
    result = await tool.create(
        context, {"purpose": "cover", "prompt": "衣服", "reference_version_ids": [reference]}
    )
    assert result["status"] == "vision_required"
    assert result["reference_version_ids"] == [reference]
    assert calls == []


async def test_image_plan_cannot_add_people_beyond_saved_direction(projects, tmp_path):
    _, execution = enqueue(projects)
    await save_ready(projects, execution)
    tool = image_tools(projects, tmp_path, execution)
    result = await tool.plan(
        ToolContext(call_id="plan", run_id="root"),
        {
            "images": [plan_item(person_mode="model_with_face")],
        },
    )
    assert result["status"] == "person_direction_required"


async def test_person_evidence_must_quote_project_user_message(projects):
    project_id, execution = enqueue(projects)
    with pytest.raises(CanvasError) as error:
        await save_ready(
            projects,
            execution,
            person_mode="model_with_face",
            person_evidence="请用露脸模特",
            person_source_message_id=execution.message_id,
        )
    assert error.value.code == "invalid_source"
    projects.send(
        project_id,
        SendMessage(command_id="model-request", text="请用不露脸模特展示", attachment_version_ids=[]),
    )
    new_execution = projects.snapshot(project_id).executions[-1]
    saved = await CreativeTools(projects, new_execution).save(
        ToolContext(call_id="save", run_id="root"),
        {
            "brief": brief_data(
                new_execution,
                person_mode="body_without_face",
                person_evidence="不露脸模特展示",
                person_source_message_id=new_execution.message_id,
            ),
        },
    )
    assert saved["brief"]["person_mode"] == "body_without_face"
    assert (
        CreativeTools(projects, new_execution).service.ready().brief.person_source_message_id
        == new_execution.message_id
    )


async def test_image_plan_uses_per_image_dimensions_and_reports_actual_pixels(
    projects, tmp_path, monkeypatch
):
    _, execution = enqueue(projects)
    await save_ready(projects, execution)
    tool = image_tools(projects, tmp_path, execution)
    calls = image_provider(monkeypatch)
    context = ToolContext(call_id="plan", run_id="root")
    await tool.plan(context, {"images": [plan_item("square", 800, 800), plan_item("portrait", 800, 1200)]})
    for purpose, size in [("square", (800, 800)), ("portrait", (800, 1200))]:
        result = await tool.create(context, {"purpose": purpose, "prompt": "冬日城市商品"})
        assert result["status"] == "succeeded"
        assert (result["images"][0]["width"], result["images"][0]["height"]) == size
        assert calls[-1]["size"] == f"{size[0]}x{size[1]}"
        assert "不出现人物、脸、手、人体或背景路人" in calls[-1]["prompt"]
    assert len(calls) == 2


async def test_mismatched_generation_size_reports_revision_and_replays_without_charge(
    projects, tmp_path, monkeypatch
):
    _, execution = enqueue(projects)
    await save_ready(projects, execution)
    tool = image_tools(projects, tmp_path, execution)
    calls = image_provider(monkeypatch, sizes=(800, 800))
    context = ToolContext(call_id="image", run_id="root")
    await tool.plan(context, {"images": [plan_item(width=800, height=1200)]})
    args = {"purpose": "cover", "prompt": "商品图"}
    first = await tool.create(context, args)
    second = await tool.create(context, args)
    assert first == second
    assert first["status"] == "needs_revision" and first["reason"] == "size_mismatch"
    assert first["images"][0]["height"] == 800
    assert len(calls) == 1


async def test_followup_inherits_saved_brief_without_reupload(projects):
    project_id, execution = enqueue(projects)
    reference = upload(projects, project_id)
    saved = await save_ready(projects, execution, preserve_product=True, product_reference_ids=[reference])
    projects.send(project_id, SendMessage(command_id="retry", text="重试", attachment_version_ids=[]))
    followup = projects.snapshot(project_id).executions[-1]
    assert followup.input_snapshot["creative_brief"] == saved
    creative = CreativeTools(projects, followup)
    await creative.save(
        ToolContext(call_id="continue", run_id="root"),
        {
            "expected_revision": saved["revision"],
            "brief": saved["brief"],
        },
    )
    assert creative.service.ready().brief.product_reference_ids == [reference]
    assert current_brief(projects, project_id).revision == 2


async def test_brief_revision_conflict_and_foreign_sources_leave_saved_decisions_unchanged(projects):
    project_id, execution = enqueue(projects)
    foreign_project, foreign_execution = enqueue(projects, "foreign")
    foreign_reference = upload(projects, foreign_project, "foreign-reference")
    await save_ready(projects, execution)
    creative = CreativeTools(projects, execution)
    for changes in [
        {"source_message_ids": [foreign_execution.message_id]},
        {"product_reference_ids": [foreign_reference]},
    ]:
        with pytest.raises(CanvasError):
            await creative.save(
                ToolContext(call_id="foreign", run_id="root"),
                {
                    "expected_revision": 1,
                    "brief": brief_data(execution, **changes),
                },
            )
    with pytest.raises(CanvasError) as error:
        await creative.save(
            ToolContext(call_id="stale", run_id="root"),
            {
                "expected_revision": 0,
                "brief": brief_data(execution, requirements="新需求"),
            },
        )
    assert error.value.code == "revision_conflict"
    assert current_brief(projects, project_id).revision == 1


async def test_delivery_requires_exact_preview_from_completed_visual_run(projects):
    creative, artwork, _, preview = await candidate(projects)
    with pytest.raises(CanvasError) as error:
        creative.service.validate_delivery([artwork])
    assert error.value.code == "visual_review_required"
    result, task = await review_candidate(creative, preview)
    assert result["passed"] is True
    creative.service.validate_delivery([artwork])
    for changes in [
        {"role": "text"},
        {"state": "running"},
        {"run_id": "other-run"},
        {"image_version_ids": []},
    ]:
        with projects.database.connect(write=True) as connection:
            projects.database.put(connection, "agent_task", task.task_id, task.model_copy(update=changes))
        with pytest.raises(CanvasError, match="视觉审稿"):
            creative.service.validate_delivery([artwork])


async def test_changed_layers_and_brief_revision_invalidate_visual_review(projects):
    creative, artwork, _, preview = await candidate(projects)
    await review_candidate(creative, preview)
    changed = artwork.model_copy(
        update={"layers": [artwork.layers[0].model_copy(update={"text": "另一个标题"})]}
    )
    with pytest.raises(CanvasError, match="修改后"):
        creative.service.validate_delivery([changed])
    prior = creative.service.ready()
    await creative.save(
        ToolContext(call_id="new-direction", run_id="root"),
        {
            "expected_revision": prior.revision,
            "brief": {**prior.brief.model_dump(), "requirements": "更改用途后的新需求"},
        },
    )
    with pytest.raises(CanvasError, match="修改后"):
        creative.service.validate_delivery([artwork])


async def test_failed_visual_check_never_allows_delivery(projects):
    creative, artwork, _, preview = await candidate(projects)
    result, _ = await review_candidate(creative, preview, person_matches=False)
    assert result["passed"] is False
    with pytest.raises(CanvasError) as error:
        creative.service.validate_delivery([artwork])
    assert error.value.code == "visual_review_required"


async def test_latest_completed_failed_review_overrides_older_pass_for_same_candidate(projects):
    creative, artwork, _, preview = await candidate(projects)
    passed, first_task = await review_candidate(creative, preview)
    assert passed["passed"] is True
    creative.service.validate_delivery([artwork])

    context = ToolContext(call_id="second-review", run_id="second-vision-run")
    failed = await creative.review_tool(preview["review_image_version_ids"], "vision-session").execute(
        context,
        {
            "preview_version_id": preview["preview_version_id"],
            "checks": {
                "person_matches": True,
                "product_matches": True,
                "layout_matches": False,
                "text_legible": True,
                "copy_grounded": True,
                "overall_quality": True,
            },
            "findings": "再次检查发现标题覆盖了商品关键部位。",
        },
    )
    second_task = first_task.model_copy(
        update={
            "task_id": "second-visual-review",
            "run_id": context.run_id,
            "output": "审稿已完成，版式需要修改。",
        }
    )
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "agent_task", second_task.task_id, second_task)
        assert (
            connection.execute("SELECT COUNT(*) FROM records WHERE kind='visual_review'").fetchone()[0] == 2
        )
    assert failed["passed"] is False
    assert second_task.state == first_task.state == "succeeded"

    with pytest.raises(CanvasError) as error:
        creative.service.validate_delivery([artwork])

    assert error.value.code == "visual_review_required"


async def test_review_requires_all_reference_background_and_preview_inputs(projects):
    creative, _, _, preview = await candidate(projects)
    complete = preview["review_image_version_ids"]
    for omitted in complete:
        tool = creative.review_tool([key for key in complete if key != omitted], "vision-session")
        with pytest.raises(CanvasError) as error:
            await tool.execute(
                ToolContext(call_id="review", run_id="vision"),
                {
                    "preview_version_id": preview["preview_version_id"],
                    "checks": dict.fromkeys(
                        [
                            "person_matches",
                            "product_matches",
                            "layout_matches",
                            "text_legible",
                            "copy_grounded",
                            "overall_quality",
                        ],
                        True,
                    ),
                    "findings": "尝试遗漏一张输入图",
                },
            )
        assert error.value.code == "review_denied"


@pytest.mark.parametrize(
    "changes,code",
    [
        ({"font_size": 20}, "text_unreadable"),
        ({"y": 0.4}, "layout_invalid"),
        ({"align": "center"}, "layout_invalid"),
    ],
)
async def test_preview_rejects_unreadable_unreserved_or_misaligned_text(projects, changes, code):
    creative, artwork, layout, _ = await candidate(projects)
    modified = artwork.model_copy(update={"layers": [artwork.layers[0].model_copy(update=changes)]})
    with pytest.raises(CanvasError) as error:
        await creative.preview(
            ToolContext(call_id="bad", run_id="root"), {"artwork": modified.model_dump(), "layout": layout}
        )
    assert error.value.code == code


@pytest.mark.parametrize(
    "changes",
    [
        {"y": 0.02},
        {"x": 0.049},
        {"y": 0.049},
        {"x": 0.151},
        {"y": 0.771},
    ],
    ids=["top-regression", "left-edge", "top-edge", "right-box-edge", "bottom-box-edge"],
)
async def test_preview_rejects_title_box_entering_five_percent_safe_margin(projects, changes):
    creative, artwork, layout, _ = await candidate(projects)
    unrestricted = {
        **layout,
        "text_regions": [{"x": 0, "y": 0, "width": 1, "height": 1}],
        "protected_regions": [],
    }
    modified = artwork.model_copy(update={"layers": [artwork.layers[0].model_copy(update=changes)]})

    with pytest.raises(CanvasError, match="5%") as error:
        await creative.preview(
            ToolContext(call_id="unsafe-edge", run_id="root"),
            {"artwork": modified.model_dump(), "layout": unrestricted},
        )

    assert error.value.code == "layout_invalid"


async def test_preview_accepts_title_box_exactly_on_all_five_percent_boundaries(projects):
    creative, artwork, layout, _ = await candidate(projects)
    boundary = {"x": 0.05, "y": 0.05, "width": 0.9, "height": 0.9}
    modified = artwork.model_copy(update={"layers": [artwork.layers[0].model_copy(update=boundary)]})

    result = await creative.preview(
        ToolContext(call_id="safe-boundary", run_id="root"),
        {
            "artwork": modified.model_dump(),
            "layout": {**layout, "text_regions": [boundary], "protected_regions": []},
        },
    )

    assert result["status"] == "review_required"
    assert result["width"] == result["height"] == 800


@pytest.mark.parametrize(
    "width,height,region,font_size,long_axis",
    [
        (800, 1600, {"x": 0.05, "y": 0.025, "width": 0.9, "height": 0.95}, 64, "y"),
        (1600, 800, {"x": 0.025, "y": 0.05, "width": 0.95, "height": 0.9}, 128, "x"),
    ],
    ids=["portrait-forty-pixel-margin", "landscape-forty-pixel-margin"],
)
async def test_preview_scales_both_safe_margin_axes_from_short_image_side(
    projects, width, height, region, font_size, long_axis
):
    project_id, execution = enqueue(projects)
    await save_ready(projects, execution)
    prepared = projects.content.prepare(png(width, height), "image/png")
    reference = projects.upload(project_id, "non-square", prepared).result["asset_version"][
        "asset_version_id"
    ]
    background = generated_image(projects, project_id, reference, execution.execution_id)
    artwork = Artwork(
        artwork_id="non-square-cover",
        title="非方图封面",
        asset_version_id=background.asset_version_id,
        layers=[TextLayer(layer_id="title", text="冬日新色", font_size=font_size, **region)],
    )
    layout = {
        "family": "top_text",
        "reading_order": "标题、商品",
        "text_regions": [{"x": 0, "y": 0, "width": 1, "height": 1}],
    }
    creative = CreativeTools(projects, execution)
    context = ToolContext(call_id="non-square-margin", run_id="root")

    result = await creative.preview(context, {"artwork": artwork.model_dump(), "layout": layout})

    assert result["status"] == "review_required"
    assert (result["width"], result["height"]) == (width, height)
    too_close = artwork.model_copy(
        update={"layers": [artwork.layers[0].model_copy(update={long_axis: region[long_axis] - 0.001})]}
    )
    with pytest.raises(CanvasError, match="5%") as error:
        await creative.preview(context, {"artwork": too_close.model_dump(), "layout": layout})
    assert error.value.code == "layout_invalid"


async def test_preview_rejects_subject_overlap_and_accepts_textless_product_image(projects):
    creative, artwork, layout, _ = await candidate(projects)
    overlapping = {**layout, "protected_regions": [{"x": 0.1, "y": 0.1, "width": 0.8, "height": 0.7}]}
    with pytest.raises(CanvasError) as error:
        await creative.preview(
            ToolContext(call_id="overlap", run_id="root"),
            {"artwork": artwork.model_dump(), "layout": overlapping},
        )
    assert error.value.code == "layout_collision"
    no_text = artwork.model_copy(update={"layers": []})
    result = await creative.preview(
        ToolContext(call_id="no-text", run_id="root"),
        {
            "artwork": no_text.model_dump(),
            "layout": {"family": "product_only", "reading_order": "商品"},
        },
    )
    assert result["status"] == "review_required"
    assert result["preview_version_id"]


async def test_preview_rejects_foreign_project_background(projects):
    creative, artwork, layout, _ = await candidate(projects)
    foreign, foreign_execution = enqueue(projects, "foreign")
    reference = upload(projects, foreign, "foreign-upload")
    background = generated_image(projects, foreign, reference, foreign_execution.execution_id)
    with pytest.raises(CanvasError, match="not part of the project"):
        await creative.preview(
            ToolContext(call_id="foreign", run_id="root"),
            {
                "artwork": artwork.model_copy(
                    update={"asset_version_id": background.asset_version_id}
                ).model_dump(),
                "layout": layout,
            },
        )


async def test_vision_assignment_reads_selected_new_background_and_composed_preview_pixels(
    projects, tmp_path
):
    creative, _, _, preview = await candidate(projects)
    requested = preview["review_image_version_ids"]

    class VisualDelegator(DelegatingModel):
        async def stream(self, request):
            async for chunk in super().stream(request):
                choices = []
                for choice in chunk.choices:
                    calls = []
                    for call in choice.delta.tool_calls or ():
                        if call.function and call.function.name == "spawn_agent" and call.index == 0:
                            arguments = json.loads(call.function.arguments)
                            call = call.model_copy(
                                update={
                                    "function": call.function.model_copy(
                                        update={
                                            "arguments": json.dumps(
                                                {
                                                    **arguments,
                                                    "role": "vision",
                                                    "image_version_ids": requested,
                                                }
                                            ),
                                        }
                                    )
                                }
                            )
                        calls.append(call)
                    if calls:
                        choice = choice.model_copy(
                            update={"delta": choice.delta.model_copy(update={"tool_calls": tuple(calls)})}
                        )
                    choices.append(choice)
                yield chunk.model_copy(update={"choices": tuple(choices)})

    execution = creative.execution.model_copy(
        update={
            "model_configuration_id": "text-config",
            "model_binding_fingerprint": "text-fingerprint",
            "vision_configuration_id": "vision-config",
            "vision_binding_fingerprint": "vision-fingerprint",
        }
    )
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "execution", execution.execution_id, execution)
    text = VisualDelegator()
    text.release.set()
    vision = ModelBoundary()

    def lookup(frozen):
        return (vision if frozen.model_configuration_id == "vision-config" else text), conversation_limits()

    coordinator = Coordinator(projects, None, lookup)
    try:
        project = projects.snapshot(execution.project_id).project
        handle = await coordinator.start(project, execution)
        assert (await handle.result()).receipt.state == "succeeded"
        await coordinator.task_records.sync(execution.project_id)
        tasks = projects.snapshot(execution.project_id).agent_tasks
        visual = next(task for task in tasks if task.role == "vision")
        assert visual.state == "succeeded"
        assert visual.image_version_ids == requested
        assert vision.requests and all(
            "data:image/png;base64" not in str(request) for request in text.requests
        )
        with projects.database.connect() as connection:
            for key in requested:
                version = projects.version(connection, execution.project_id, key)
                encoded = base64.b64encode(projects.content.read(version)).decode()
                assert any(encoded in str(request) for request in vision.requests)
        foreign_project, foreign_execution = enqueue(projects, "foreign-vision")
        foreign_reference = upload(projects, foreign_project, "foreign-vision-reference")
        foreign = generated_image(
            projects, foreign_project, foreign_reference, foreign_execution.execution_id
        )
        scope = await coordinator.scope(project)
        with pytest.raises(CanvasError, match="not part of the project"):
            scope.work_input(execution, "vision", "读取图片", [foreign.asset_version_id])
        with pytest.raises(CanvasError, match="视觉专员"):
            scope.work_input(execution, "text", "误用图片", requested)
    finally:
        await coordinator.close()


async def test_clarification_waits_without_busy_run_and_user_reply_continues_brief(projects, tmp_path):
    project_id, execution = enqueue(projects)
    reference = upload(projects, project_id)
    saved = await save_ready(
        projects,
        execution,
        status="needs_input",
        open_questions=["主图还是详情页？"],
        preserve_product=True,
        product_reference_ids=[reference],
    )
    owner = Owner(projects, Coordinator(projects, None))
    owner.change(execution.execution_id, "running")
    receipt = RunReceipt(
        run_id="root",
        input_ids=(execution.message_id,),
        state="succeeded",
        final_output="图片用于商品主图还是详情页？",
        completed_at=datetime.now(UTC),
    )
    owner.finish(execution.execution_id, receipt)
    owner.finish(execution.execution_id, receipt)
    waiting = projects.snapshot(project_id)
    assert waiting.executions[0].state == "waiting_input"
    assert waiting.executions[0].reason == "user_information_required"
    assert [message.text for message in waiting.messages if message.role == "assistant"] == [SURFACE_GUIDANCE]
    assert waiting.a2ui_surfaces[0].state == "open"
    assert waiting.a2ui_surfaces[0].inputs[("answers", "question_1")].label == "主图还是详情页？"
    projects.send(
        project_id, SendMessage(command_id="answer", text="详情页，纯商品", attachment_version_ids=[])
    )
    snapshot = projects.snapshot(project_id)
    old, current = snapshot.executions
    assert old.state == "succeeded" and old.reason == "user_replied"
    assert current.state == "queued"
    assert current.input_snapshot["creative_brief"] == saved
    creative = CreativeTools(projects, current)
    await creative.save(
        ToolContext(call_id="resolve", run_id="next-root"),
        {
            "expected_revision": saved["revision"],
            "brief": {
                **saved["brief"],
                "status": "ready",
                "open_questions": [],
                "source_message_ids": [execution.message_id, current.message_id],
            },
        },
    )
    ready = creative.service.ready()
    assert ready.brief.product_reference_ids == [reference]
    assert ready.brief.person_mode == "none"
    assert ready.revision == 2


async def test_cancelling_waiting_input_finishes_immediately_without_active_run(projects, tmp_path):
    project_id, execution = enqueue(projects)
    await save_ready(projects, execution, status="needs_input", open_questions=["主图还是详情页？"])
    owner = Owner(projects, Coordinator(projects, None))
    owner.change(execution.execution_id, "running")
    owner.finish(
        execution.execution_id,
        RunReceipt(
            run_id="clarification",
            input_ids=(execution.message_id,),
            state="succeeded",
            final_output="图片用于主图还是详情页？",
            completed_at=datetime.now(UTC),
        ),
    )
    assert projects.snapshot(project_id).executions[0].state == "waiting_input"
    assert owner.handles == {} and owner.cancellations == {}

    command = Command(command_id="stop-waiting")
    result = owner.cancel(project_id, execution.execution_id, command)

    assert result.result["state"] == "cancelled"
    cancelled = projects.snapshot(project_id).executions[0]
    assert cancelled.state == "cancelled" and cancelled.reason == "user_cancelled"
    assert owner.cancel(project_id, execution.execution_id, command).duplicate


async def test_reply_before_clarification_run_finishes_does_not_reopen_waiting_input(projects, tmp_path):
    project_id, execution = enqueue(projects)
    await save_ready(projects, execution, status="needs_input", open_questions=["主图还是详情页？"])
    owner = Owner(projects, Coordinator(projects, None))
    owner.change(execution.execution_id, "running")
    projects.send(
        project_id, SendMessage(command_id="early-answer", text="详情页，纯商品", attachment_version_ids=[])
    )
    assert projects.snapshot(project_id).executions[0].state == "running"

    owner.finish(
        execution.execution_id,
        RunReceipt(
            run_id="clarification",
            input_ids=(execution.message_id,),
            state="succeeded",
            final_output="图片用于主图还是详情页？",
            completed_at=datetime.now(UTC),
        ),
    )

    old, continuation = projects.snapshot(project_id).executions
    assert old.state == "succeeded" and old.reason != "user_information_required"
    assert continuation.state == "queued"
    assert continuation.input_snapshot["message"]["text"] == "详情页，纯商品"


async def test_mismatched_generation_size_cannot_enter_review(projects, tmp_path, monkeypatch):
    _, execution = enqueue(projects)
    await save_ready(projects, execution)
    tool = image_tools(projects, tmp_path, execution)
    image_provider(monkeypatch, sizes=(800, 800))
    context = ToolContext(call_id="create", run_id="root")
    await tool.plan(context, {"images": [plan_item(width=800, height=1200)]})
    result = await tool.create(context, {"purpose": "cover", "prompt": "竖版商品"})
    artwork = Artwork(artwork_id="wrong-size", title="竖版", asset_version_id=result["asset_version_ids"][0])
    with pytest.raises(CanvasError) as error:
        await CreativeTools(projects, execution).preview(
            context,
            {
                "artwork": artwork.model_dump(),
                "layout": {"family": "product_only", "reading_order": "商品"},
            },
        )
    assert error.value.code == "image_size_mismatch"


async def test_final_delivery_tool_enforces_visual_review_and_text_only_remains_available(projects):
    creative, artwork, _, preview = await candidate(projects)
    tool = delivery_tool(Deliveries(projects), creative.execution)
    context = ToolContext(call_id="publish", run_id="root")
    arguments = {"title": "上新作品", "publication_text": "独立正文", "artworks": [artwork.model_dump()]}
    with pytest.raises(CanvasError) as error:
        await tool.execute(context, arguments)
    assert error.value.code == "visual_review_required"
    assert projects.snapshot(creative.execution.project_id).deliveries == []
    await review_candidate(creative, preview)
    result = await tool.execute(context, arguments)
    assert result["artworks"][0]["asset_version_id"] == artwork.asset_version_id
    assert result["publication_text"] == "独立正文"
    _, text_execution = enqueue(projects, "copy-only")
    text_tool = delivery_tool(Deliveries(projects), text_execution)
    text_result = await text_tool.execute(
        context, {"title": "文案", "publication_text": "只需正文", "artworks": []}
    )
    assert text_result["publication_text"] == "只需正文" and text_result["artworks"] == []


async def test_reviewed_preview_submission_preserves_background_editable_layers_and_single_render(projects):
    creative, artwork, _, preview = await candidate(projects)
    await review_candidate(creative, preview)
    service = Deliveries(projects)
    tool = delivery_tool(service, creative.execution)

    result = await tool.execute(
        ToolContext(call_id="publish-preview", run_id="root"),
        {"title": "审稿后的商品图", "publication_text": "正文", **preview["submission"]},
    )

    saved_artwork = Artwork.model_validate(result["artworks"][0])
    assert saved_artwork == artwork
    assert saved_artwork.asset_version_id != preview["preview_version_id"]
    assert saved_artwork.layers == artwork.layers
    with projects.database.connect() as connection:
        composed = projects.version(connection, creative.execution.project_id, preview["preview_version_id"])
        original_background = projects.version(
            connection, creative.execution.project_id, artwork.asset_version_id
        )
    preview_pixels = projects.content.read(composed)
    assert preview_pixels != projects.content.read(original_background)
    assert (
        service.render(creative.execution.project_id, result["delivery_id"], artwork.artwork_id)
        == preview_pixels
    )


async def test_preview_submission_rejects_missing_review_and_mixed_artwork_inputs(projects):
    creative, artwork, _, preview = await candidate(projects)
    tool = delivery_tool(Deliveries(projects), creative.execution)
    context = ToolContext(call_id="publish-preview", run_id="root")
    arguments = {"title": "商品图", **preview["submission"]}

    with pytest.raises(CanvasError) as unreviewed:
        await tool.execute(context, arguments)
    assert unreviewed.value.code == "visual_review_required"

    await review_candidate(creative, preview)
    with pytest.raises(CanvasError) as ambiguous:
        await tool.execute(context, {**arguments, "artworks": [artwork.model_dump()]})
    assert ambiguous.value.code == "invalid_request"
    assert projects.snapshot(creative.execution.project_id).deliveries == []


async def test_replayed_brief_is_idempotent_but_changed_brief_invalidates_plan(
    projects, tmp_path, monkeypatch
):
    _, execution = enqueue(projects)
    saved = await save_ready(projects, execution)
    assert await save_ready(projects, execution) == saved
    tool = image_tools(projects, tmp_path, execution)
    calls = image_provider(monkeypatch)
    context = ToolContext(call_id="plan", run_id="root")
    await tool.plan(context, {"images": [plan_item()]})
    creative = CreativeTools(projects, execution)
    await creative.save(
        context, {"expected_revision": 1, "brief": brief_data(execution, requirements="修改用途")}
    )
    result = await tool.create(context, {"purpose": "cover", "prompt": "旧方案"})
    assert result["status"] == "stale_plan"
    assert calls == []


async def test_revision_allowance_stops_additional_image_spend(projects, tmp_path, monkeypatch):
    _, execution = enqueue(projects)
    await save_ready(projects, execution)
    tool = image_tools(projects, tmp_path, execution)
    calls = image_provider(monkeypatch)
    context = ToolContext(call_id="plan", run_id="root")
    await tool.plan(context, {"images": [plan_item(count=1, max_revisions=1)]})
    first = await tool.create(context, {"purpose": "cover", "prompt": "初稿"})
    second = await tool.create(context, {"purpose": "cover", "prompt": "第一次修改"})
    third = await tool.create(context, {"purpose": "cover", "prompt": "超出修订次数"})
    assert first["status"] == second["status"] == "succeeded"
    assert third["status"] == "limited"
    assert len(calls) == 2


@pytest.mark.parametrize(
    "width,height,status",
    [
        (959, 960, "invalid_request"),
        (960, 960, "planned"),
        (2150, 2150, "planned"),
        (2151, 2151, "invalid_request"),
    ],
)
async def test_seedream_plan_rejects_out_of_range_pixels_before_provider_call(
    projects, tmp_path, width, height, status
):
    _, execution = enqueue(projects)
    await save_ready(projects, execution)
    tool = image_tools(projects, tmp_path, execution)
    original = tool.service.management.configuration("creative-image")
    config = original.model_copy(update={"api_type": "volcengine_images"})
    tool.service.management = SimpleNamespace(
        configuration=lambda key: config, credential=lambda config: "test"
    )
    result = await tool.plan(
        ToolContext(call_id="plan", run_id="root"),
        {
            "images": [plan_item(width=width, height=height)],
        },
    )
    assert result["status"] == status
    with projects.database.connect() as connection:
        assert (
            connection.execute("SELECT COUNT(*) FROM records WHERE kind='image_operation'").fetchone()[0] == 0
        )


async def test_loaded_save_tool_returns_current_brief_for_revision_conflict_and_recovers(projects):
    project_id, execution = enqueue(projects)
    saved = await save_ready(projects, execution)
    original = CreativeTools(projects, execution).tools()[0]
    loaded = load_tool(original, original.descriptor)
    context = ToolContext(call_id="conflicting-save", run_id="root")
    updated_brief = brief_data(execution, requirements="改为详情页首屏，纯商品展示")

    conflict = await loaded.execute(context, {"expected_revision": 0, "brief": updated_brief})

    assert isinstance(conflict, ToolFailure)
    assert conflict.output["status"] == "revision_conflict"
    assert conflict.output["details"]["current_brief"] == saved
    assert "已更新" in conflict.output["reason"]
    observed = await ToolRuntime().execute(
        loaded,
        ToolCall(
            call_id=context.call_id,
            tool_code=loaded.descriptor.code,
            arguments={"expected_revision": 0, "brief": updated_brief},
        ),
        context,
    )
    assert observed.ok is False
    assert observed.output["status"] == "revision_conflict"
    assert current_brief(projects, project_id).model_dump(mode="json") == saved
    assert loaded.input_schema == original.input_schema
    assert loaded.policy == original.policy

    corrected = await loaded.execute(
        context.model_copy(update={"call_id": "corrected-save"}),
        {
            "expected_revision": conflict.output["details"]["current_brief"]["revision"],
            "brief": updated_brief,
        },
    )

    assert corrected["revision"] == saved["revision"] + 1
    assert corrected["brief"]["requirements"] == updated_brief["requirements"]
    assert current_brief(projects, project_id).model_dump(mode="json") == corrected


async def test_loaded_tool_does_not_swallow_unexpected_system_errors(projects):
    _, execution = enqueue(projects)
    original = CreativeTools(projects, execution).tools()[0]
    failure = RuntimeError("storage connection unexpectedly closed")

    async def failing_save(context, arguments):
        raise failure

    failing_tool = FunctionTool(original.descriptor, failing_save, original.parameters_type)
    loaded = load_tool(failing_tool, failing_tool.descriptor)

    with pytest.raises(RuntimeError) as error:
        await loaded.execute(
            ToolContext(call_id="system-failure", run_id="root"), {"brief": brief_data(execution)}
        )

    assert error.value is failure


async def test_brief_write_wait_does_not_block_event_loop(projects):
    _, execution = enqueue(projects)
    with projects.database.connect(write=True):
        saving = asyncio.create_task(save_ready(projects, execution))
        await asyncio.sleep(0.01)
        assert not saving.done()
    saved = await asyncio.wait_for(saving, timeout=2)
    assert saved["brief"]["status"] == "ready"
    assert current_brief(projects, execution.project_id).execution_id == execution.execution_id
