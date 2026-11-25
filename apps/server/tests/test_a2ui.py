import asyncio
import json
from collections.abc import AsyncIterator, Mapping
from datetime import UTC, datetime

import pytest
from canvas.agents.tools.creative import CreativeTools
from canvas.application.a2ui.service import SURFACE_GUIDANCE, Clarifications
from canvas.contracts.http.commands import SaveProjectSetup, SendMessage, SubmitSurfaceAction
from canvas.domain.a2ui import SurfaceDefinition
from canvas.domain.errors import CanvasError
from canvas.runtime.coordinator import Coordinator
from canvas.runtime.host import Owner
from pleiad.models.openai.request import OpenAIRequest
from pleiad.models.openai.response import (
    OpenAIStreamChoice,
    OpenAIStreamChunk,
    OpenAIStreamDelta,
    OpenAIStreamFunction,
    OpenAIStreamToolCall,
    OpenAIUsage,
)
from pleiad.sessions.records import RunReceipt
from pleiad.tools.contracts import ToolContext
from pydantic import ValidationError

from tests.conftest import ModelBoundary, image_bytes
from tests.test_owner import enqueue


def definition_data() -> dict:
    return {
        "title": "确认创作方向",
        "root_id": "root",
        "data_model": {"answers": {"person_mode": "none", "channels": ["detail_hero"], "extra_note": ""}},
        "components": [
            {
                "id": "root",
                "type": "Column",
                "children": ["person", "channels", "asset", "notes", "movement", "submit", "defaults"],
            },
            {
                "id": "person",
                "type": "ChoicePicker",
                "label": "人物方式",
                "selectionMode": "single",
                "bind": "/answers/person_mode",
                "required": True,
                "options": [
                    {"value": "none", "label": "无人物", "recommended": True},
                    {"value": "model_with_face", "label": "露脸模特"},
                ],
            },
            {
                "id": "channels",
                "type": "ChoicePicker",
                "label": "渠道",
                "selectionMode": "multiple",
                "bind": "/answers/channels",
                "allowCustom": True,
                "options": [{"value": "detail_hero", "label": "详情首屏", "recommended": True}],
            },
            {
                "id": "asset",
                "type": "AssetSlotPicker",
                "label": "人物参考图",
                "referenceKind": "person",
                "bind": "/answers/person_images",
            },
            {
                "id": "notes",
                "type": "TextField",
                "label": "补充商品事实",
                "bind": "/answers/product_notes",
                "placeholder": "填写已核实的商品信息",
                "multiline": True,
            },
            {
                "id": "movement",
                "type": "Toggle",
                "label": "偏好更有动感的构图",
                "bind": "/answers/dynamic_composition",
            },
            {
                "id": "submit",
                "type": "Button",
                "label": "确认并继续",
                "variant": "primary",
                "actionId": "submit_clarification",
            },
            {
                "id": "defaults",
                "type": "Button",
                "label": "按推荐开始",
                "variant": "secondary",
                "actionId": "use_defaults",
            },
        ],
    }


def needs_input(message_id: str) -> dict:
    return {
        "brief": {
            "status": "needs_input",
            "requirements": "制作商品图",
            "source_message_ids": [message_id],
            "preserve_product": False,
            "open_questions": ["确认人物及渠道"],
        }
    }


class ClarifyingModel(ModelBoundary):
    """Exercise two real SDK tool calls and a held-open source execution."""

    def __init__(self) -> None:
        super().__init__()
        self.presented = asyncio.Event()
        self.finish_source = asyncio.Event()

    async def stream(self, request: OpenAIRequest | Mapping[str, object]) -> AsyncIterator[OpenAIStreamChunk]:
        """Provide a controlled provider stream while using the actual runner and tool registry."""
        parsed = OpenAIRequest.model_validate(request)
        self.requests.append(parsed)
        user = next(message for message in reversed(parsed.messages) if message.role == "user")
        content = user.content if isinstance(user.content, str) else user.content[0]["text"]
        envelope = json.loads(content.partition("<request>")[2].partition("</request>")[0] or content)
        frozen = json.loads(envelope["content"])
        calls: tuple[OpenAIStreamToolCall, ...] = ()
        text = ""
        current_tools = [message for message in parsed.messages if message.role == "tool"]
        if frozen["message"]["a2ui_submission"]:
            text = "确认内容已用于继续原任务。"
        elif not current_tools:
            calls = (self.tool("save_creative_brief", needs_input(frozen["message"]["message_id"])),)
        elif len(current_tools) == 1:
            calls = (self.tool("present_clarification_ui", {"surface": definition_data()}),)
        else:
            result = json.loads(current_tools[-1].content)
            assert result["output"]["status"] == "open"
            self.presented.set()
            await self.finish_source.wait()
            text = "1. 模型返回了冗余的 Markdown 追问"
        yield OpenAIStreamChunk(
            model=self.model,
            choices=(OpenAIStreamChoice(delta=OpenAIStreamDelta(content=text, tool_calls=calls)),),
        )
        yield OpenAIStreamChunk(
            model=self.model,
            choices=(
                OpenAIStreamChoice(
                    delta=OpenAIStreamDelta(), finish_reason="tool_calls" if calls else "stop"
                ),
            ),
            usage=OpenAIUsage(prompt_tokens=10, completion_tokens=6, total_tokens=16),
        )

    @staticmethod
    def tool(name: str, arguments: dict) -> OpenAIStreamToolCall:
        """Create the provider's serialized call format."""
        return OpenAIStreamToolCall(
            index=0,
            id=f"call-{name}",
            function=OpenAIStreamFunction(name=name, arguments=json.dumps(arguments, ensure_ascii=False)),
        )


@pytest.fixture
async def open_card(projects):
    project_id, source = enqueue(projects)
    owner = Owner(projects, Coordinator(projects, None))
    owner.change(source.execution_id, "running")
    await CreativeTools(projects, source).save(
        ToolContext(call_id="save-brief", run_id="run-origin"),
        needs_input(source.message_id),
    )
    surface = Clarifications(projects).open(source, SurfaceDefinition.model_validate(definition_data()))
    yield project_id, source, owner, surface
    await owner.coordinator.close()


@pytest.mark.parametrize(
    ("component", "patch"),
    [
        (0, {"children": ["root", "person", "channels", "asset", "submit", "defaults"]}),
        (0, {"children": ["unknown"]}),
        (1, {"bind": "/answers/../person_mode"}),
        (1, {"bind": "/answers/__proto__"}),
        (1, {"options": [{"value": "model_with_face", "label": "仅看商品"}]}),
        (1, {"options": [{"value": "person_from_style", "label": "沿用风格"}]}),
        (2, {"bind": "/answers/person_mode"}),
        (3, {"maxFiles": 12}),
        (6, {"type": "RawHTML"}),
    ],
)
def test_catalog_rejects_unsafe_or_ambiguous_components(component, patch):
    definition = definition_data()
    definition["components"][component].update(patch)
    with pytest.raises(ValidationError):
        SurfaceDefinition.model_validate(definition)


async def test_surface_accepts_early_reply_through_real_runner_and_keeps_original_input(projects):
    project_id, source = enqueue(projects)
    model = ClarifyingModel()
    owner = Owner(projects, Coordinator(projects, model))
    running = asyncio.create_task(owner.execute(source))
    try:
        presented = asyncio.create_task(model.presented.wait())
        try:
            done, _ = await asyncio.wait({presented, running}, return_when=asyncio.FIRST_COMPLETED, timeout=5)
            assert presented in done, projects.snapshot(project_id).executions
        finally:
            presented.cancel()
        surface = projects.snapshot(project_id).a2ui_surfaces[0]
        command = SubmitSurfaceAction(
            command_id="confirm-clarification",
            expected_revision=surface.revision,
            action_id="use_defaults",
        )
        accepted = Clarifications(projects).submit(project_id, surface.surface_id, command)

        snapshot = projects.snapshot(project_id)
        assert [item.state for item in snapshot.executions] == ["running", "queued"]
        assert snapshot.messages[-1].message_id == accepted.result["message_id"]
        assert snapshot.messages[-1].a2ui_submission.surface_id == surface.surface_id
        assert snapshot.messages[-1].a2ui_submission.values == {
            "answers": {"person_mode": "none", "channels": ["detail_hero"]}
        }
        assert "详情首屏" in snapshot.messages[-1].text
        assert snapshot.executions[-1].input_snapshot["clarification_context"]["original_message"][
            "text"
        ] == (snapshot.messages[0].text)
        assert snapshot.executions[-1].input_snapshot["creative_intent_sources"]["person_mode"]["kind"] == (
            "a2ui_submission"
        )
        model.finish_source.set()
        await running
        snapshot = projects.snapshot(project_id)
        assert snapshot.executions[0].state == "succeeded"
        assert snapshot.executions[0].reason == "user_replied"
        assert snapshot.a2ui_surfaces[0].state == "submitted"
        assert [message.role for message in snapshot.messages] == ["user", "user"]
        await owner.execute(snapshot.executions[-1])
        assert projects.snapshot(project_id).messages[-1].text == "确认内容已用于继续原任务。"
    finally:
        model.finish_source.set()
        await asyncio.gather(running, return_exceptions=True)
        await owner.coordinator.close()


async def test_surface_confirmation_receipt_replays_and_syncs_typed_references(projects, open_card):
    project_id, source, _, surface = open_card
    projects.save_setup(
        project_id,
        SaveProjectSetup(command_id="verified-facts", expected_revision=0, product_notes="容量 350 毫升"),
    )
    version_id = projects.upload(
        project_id, "person-upload", projects.content.prepare(image_bytes(), "image/png"), "person"
    ).result["asset_version"]["asset_version_id"]
    command = SubmitSurfaceAction(
        command_id="confirm-images",
        action_id="submit_clarification",
        expected_revision=surface.revision,
        values={
            "answers": {
                "person_mode": "model_with_face",
                "channels": ["detail_hero", "自定义频道"],
                "person_images": [version_id],
                "product_notes": "可拆卸杯盖",
                "dynamic_composition": True,
            }
        },
        attachment_version_ids=[version_id],
    )
    service = Clarifications(projects)
    accepted = service.submit(project_id, surface.surface_id, command)
    replay = service.submit(project_id, surface.surface_id, command)

    assert replay.duplicate and replay.result == accepted.result
    assert replay.event_sequence == accepted.event_sequence
    snapshot = projects.snapshot(project_id)
    assert len(snapshot.executions) == 2 and len(snapshot.messages) == 2
    assert snapshot.project_setup.person_reference_ids == [version_id]
    assert snapshot.project_setup.default_person_mode == "model_with_face"
    assert snapshot.project_setup.product_notes == "容量 350 毫升"
    assert snapshot.project_setup.sources["product_notes"].command_id == "verified-facts"
    assert snapshot.project_setup.sources["default_person_mode"].surface_id == surface.surface_id
    assert snapshot.messages[-1].attachment_version_ids == [version_id]
    assert snapshot.messages[-1].a2ui_submission.execution_id == source.execution_id
    assert "露脸模特" in snapshot.messages[-1].text and "自定义频道" in snapshot.messages[-1].text
    assert "可拆卸杯盖" in snapshot.messages[-1].text
    assert "偏好更有动感的构图：是" in snapshot.messages[-1].text
    assert snapshot.a2ui_surfaces[0].submitted_values == command.values

    new_command = command.model_copy(update={"command_id": "opposite-tab"})
    with pytest.raises(CanvasError) as stale:
        service.submit(project_id, surface.surface_id, new_command)
    assert stale.value.code == "revision_conflict"


async def test_failed_turn_acceptance_rolls_back_setup_surface_messages_and_events(projects, open_card):
    project_id, _, _, surface = open_card
    before = projects.snapshot(project_id)
    command = SubmitSurfaceAction(
        command_id="resume-after-binding",
        action_id="use_defaults",
        expected_revision=surface.revision,
    )

    def unavailable(_connection):
        raise CanvasError(503, "model_not_configured", "Unavailable")

    service = Clarifications(projects)
    with pytest.raises(CanvasError) as error:
        service.submit(project_id, surface.surface_id, command, bind_model=unavailable)
    assert error.value.code == "model_not_configured"
    assert projects.snapshot(project_id) == before
    assert not service.submit(project_id, surface.surface_id, command).duplicate


async def test_new_composer_message_supersedes_open_card_before_source_finishes(projects, open_card):
    project_id, _, _, surface = open_card
    projects.send(
        project_id, SendMessage(command_id="free-answer", text="详情首屏", attachment_version_ids=[])
    )
    assert projects.snapshot(project_id).a2ui_surfaces[0].state == "superseded"

    command = SubmitSurfaceAction(
        command_id="old-card",
        action_id="use_defaults",
        expected_revision=surface.revision,
    )
    with pytest.raises(CanvasError) as stale:
        Clarifications(projects).submit(project_id, surface.surface_id, command)
    assert stale.value.code == "revision_conflict"


@pytest.mark.parametrize(
    ("action", "values", "attachments", "code"),
    [
        ("dismiss", {}, [], "invalid_surface_action"),
        (
            "submit_clarification",
            {"answers": {"person_mode": "none", "bad": True}},
            [],
            "invalid_surface_values",
        ),
        ("submit_clarification", {"answers": {"person_mode": "none"}}, ["unbound"], "invalid_surface_values"),
        ("submit_clarification", {"answers": {"person_mode": True}}, [], "invalid_surface_values"),
        ("submit_clarification", {"answers": {"person_mode": "invalid"}}, [], "invalid_surface_values"),
    ],
)
async def test_undeclared_and_invalid_surface_inputs_leave_no_effect(
    projects, open_card, action, values, attachments, code
):
    project_id, _, _, surface = open_card
    snapshot = projects.snapshot(project_id)
    command = SubmitSurfaceAction(
        command_id="invalid-input",
        expected_revision=surface.revision,
        action_id=action,
        values=values,
        attachment_version_ids=attachments,
    )
    with pytest.raises(CanvasError) as invalid:
        Clarifications(projects).submit(project_id, surface.surface_id, command)
    assert invalid.value.code == code
    assert projects.snapshot(project_id) == snapshot


async def test_surface_action_api_checks_origin_and_owner(projects, client, open_card):
    project_id, _, _, surface = open_card
    other_project = client.post("/api/v1/projects", json={"command_id": "other", "title": "Other"})
    command = {
        "command_id": "submit-card",
        "action_id": "use_defaults",
        "expected_revision": surface.revision,
    }
    path = f"/api/v1/projects/{project_id}/surfaces/{surface.surface_id}/actions"
    assert client.post(path, json=command, headers={"Origin": "https://elsewhere.invalid"}).status_code == 403

    unrelated = other_project.json()["result"]["project_id"]
    other_path = f"/api/v1/projects/{unrelated}/surfaces/{surface.surface_id}/actions"
    assert client.post(other_path, json=command).status_code == 404
    response = client.post(path, json=command)
    assert response.status_code == 202
    assert response.json()["result"]["state"] == "submitted"


async def test_sdk_success_with_card_projects_only_guidance(projects, open_card):
    project_id, source, owner, surface = open_card
    owner.finish(
        source.execution_id,
        RunReceipt(
            run_id="clarification",
            input_ids=(source.message_id,),
            state="succeeded",
            final_output="1. Markdown question\n2. Another question",
            completed_at=datetime.now(UTC),
        ),
    )
    snapshot = projects.snapshot(project_id)
    assert snapshot.executions[0].state == "waiting_input"
    assert snapshot.messages[-1].text == SURFACE_GUIDANCE
    assert snapshot.a2ui_surfaces[0] == surface


async def test_surface_rejects_an_image_from_the_wrong_slot_without_setup_changes(projects, open_card):
    project_id, _, _, surface = open_card
    wrong_kind = projects.upload(
        project_id, "style-upload", projects.content.prepare(image_bytes(), "image/png"), "style"
    ).result["asset_version"]["asset_version_id"]
    before = projects.snapshot(project_id)
    command = SubmitSurfaceAction(
        command_id="wrong-slot",
        action_id="submit_clarification",
        expected_revision=surface.revision,
        values={"answers": {"person_mode": "none", "person_images": [wrong_kind]}},
        attachment_version_ids=[wrong_kind],
    )
    with pytest.raises(CanvasError) as invalid:
        Clarifications(projects).submit(project_id, surface.surface_id, command)
    assert invalid.value.code == "invalid_reference"
    assert projects.snapshot(project_id) == before


async def test_dismissal_settles_waiting_turn_without_a_confirmation_message(projects):
    project_id, source = enqueue(projects)
    owner = Owner(projects, Coordinator(projects, None))
    owner.change(source.execution_id, "running")
    await CreativeTools(projects, source).save(
        ToolContext(call_id="save-brief", run_id="run-origin"), needs_input(source.message_id)
    )
    declaration = definition_data()
    declaration["components"][0]["children"].append("dismiss")
    declaration["components"].append(
        {"id": "dismiss", "type": "Button", "label": "关闭", "variant": "ghost", "actionId": "dismiss"}
    )
    service = Clarifications(projects)
    surface = service.open(source, SurfaceDefinition.model_validate(declaration))
    owner.finish(
        source.execution_id,
        RunReceipt(
            run_id="clarification",
            input_ids=(source.message_id,),
            state="succeeded",
            final_output=SURFACE_GUIDANCE,
            completed_at=datetime.now(UTC),
        ),
    )
    baseline = projects.snapshot(project_id)
    command = SubmitSurfaceAction(
        command_id="dismiss-clarification", action_id="dismiss", expected_revision=surface.revision
    )
    result = service.submit(project_id, surface.surface_id, command)
    after = projects.snapshot(project_id)
    assert result.result["state"] == "dismissed"
    assert after.a2ui_surfaces[0].state == "dismissed"
    assert after.messages == baseline.messages
    assert len(after.executions) == 1 and after.executions[0].state == "succeeded"
    assert after.executions[0].reason == "clarification_dismissed"
    assert service.submit(project_id, surface.surface_id, command).duplicate
    await owner.coordinator.close()


async def test_provider_failure_supersedes_an_open_card(projects, open_card):
    project_id, source, owner, surface = open_card
    owner.finish(
        source.execution_id,
        RunReceipt(
            run_id="clarification",
            input_ids=(source.message_id,),
            state="failed",
            reason="runtime_error",
            error_code="model.request.failed",
            completed_at=datetime.now(UTC),
        ),
    )
    after = projects.snapshot(project_id)
    assert after.executions[0].state == "failed"
    assert after.a2ui_surfaces[0].state == "superseded"
    assert after.a2ui_surfaces[0].revision == surface.revision + 1
    assert [message.role for message in after.messages] == ["user"]


def test_surface_command_rejects_non_json_numbers_before_idempotency_hashing():
    with pytest.raises(ValidationError, match="Surface values must be valid JSON"):
        SubmitSurfaceAction.model_validate_json(
            '{"command_id":"invalid-json","expected_revision":1,'
            '"action_id":"submit_clarification","values":{"nested":[NaN]}}'
        )


async def test_recovery_preserves_the_open_card_and_never_repeats_the_paid_call(projects):
    project_id, source = enqueue(projects)
    model = ClarifyingModel()
    model.finish_source.set()
    coordinator = Coordinator(projects, model)
    owner = Owner(projects, coordinator)
    owner.change(source.execution_id, "running")
    try:
        handle = await coordinator.start(projects.snapshot(project_id).project, source)
        assert (await handle.result()).state == "succeeded"
        surface = projects.snapshot(project_id).a2ui_surfaces[0]
    finally:
        await coordinator.close()

    recovered = Owner(projects, Coordinator(projects, None))
    try:
        await recovered.recover()
        await recovered.recover()
        after = projects.snapshot(project_id)
        assert after.a2ui_surfaces == [surface]
        assert after.executions[0].state == "waiting_input"
        assert [message.text for message in after.messages if message.role == "assistant"] == [
            SURFACE_GUIDANCE
        ]
        assert len(model.requests) == 3
    finally:
        await recovered.coordinator.close()


async def test_surface_confirmation_caps_reference_slots_when_existing_setup_is_near_limit(
    projects, open_card
):
    project_id, _, _, surface = open_card
    existing = [
        projects.upload(
            project_id,
            f"existing-person-{index}",
            projects.content.prepare(image_bytes(), "image/png"),
            "person",
        ).result["asset_version"]["asset_version_id"]
        for index in range(4)
    ]
    projects.save_setup(
        project_id,
        SaveProjectSetup(
            command_id="fill-person-slots",
            expected_revision=0,
            default_person_mode="model_with_face",
            person_reference_ids=existing,
        ),
    )
    newly_confirmed = projects.upload(
        project_id, "new-person-upload", projects.content.prepare(image_bytes(), "image/png"), "person"
    ).result["asset_version"]["asset_version_id"]
    command = SubmitSurfaceAction(
        command_id="confirm-at-limit",
        action_id="submit_clarification",
        expected_revision=surface.revision,
        values={"answers": {"person_mode": "model_with_face", "person_images": [newly_confirmed]}},
        attachment_version_ids=[newly_confirmed],
    )

    accepted = Clarifications(projects).submit(project_id, surface.surface_id, command)

    assert accepted.result["state"] == "submitted"
    snapshot = projects.snapshot(project_id)
    assert snapshot.project_setup is not None
    assert len(snapshot.project_setup.person_reference_ids) == 4
    assert newly_confirmed in snapshot.project_setup.person_reference_ids
    assert snapshot.project_setup.person_reference_ids == [*existing[:3], newly_confirmed]
