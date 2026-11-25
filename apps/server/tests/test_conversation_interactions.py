import asyncio
import base64
import io
import json
from types import SimpleNamespace
from zipfile import ZipFile

import httpx
import pytest
from canvas.agents.tools.creative import CreativeTools
from canvas.agents.tools.images import ImageTools
from canvas.application.assets.resolver import ProjectImageResolver
from canvas.application.assets.service import Assets
from canvas.application.projects.service import Projects
from canvas.contracts.http.commands import (
    AnnotationReference,
    CreateExport,
    CreateProject,
    SaveAnnotations,
    SendMessage,
)
from canvas.domain.assets import ImageNote
from canvas.domain.errors import CanvasError
from canvas.domain.model_settings import ModelConfiguration
from canvas.domain.tasks import AgentTask
from canvas.infrastructure.content.store import ContentStore
from canvas.runtime.context import conversation_limits
from canvas.runtime.coordinator import Coordinator
from PIL import Image
from pleiad.messages.images import ImageReadScope, ImageReference
from pleiad.models.images.client import ImageClient
from pleiad.models.openai.request import OpenAIRequest
from pleiad.models.openai.response import (
    OpenAIStreamChoice,
    OpenAIStreamChunk,
    OpenAIStreamDelta,
    OpenAIStreamFunction,
    OpenAIStreamToolCall,
    OpenAIUsage,
)
from pleiad.tools.contracts import ToolContext

from tests.conftest import ModelBoundary, generated_image, image_bytes
from tests.test_agent_tasks import DelegatingModel
from tests.test_owner import enqueue


def uploaded(projects, project_id):
    return projects.upload(
        project_id, "upload-test", projects.content.prepare(image_bytes(), "image/png")
    ).result["asset_version"]["asset_version_id"]


def planned_image(purpose, reason, count=1, width=40, height=20):
    return {
        "purpose": purpose,
        "reason": reason,
        "count": count,
        "width": width,
        "height": height,
        "channel": "test",
        "placement": "cover",
        "layout": {"family": "product_only", "reading_order": "product"},
        "max_revisions": 0,
    }


async def ready_image_brief(projects, execution, references=None):
    return await CreativeTools(projects, execution).save(
        ToolContext(call_id="brief", run_id="run"),
        {
            "brief": {
                "status": "ready",
                "requirements": "生成商品图",
                "preserve_product": bool(references),
                "product_reference_ids": references or [],
                "source_message_ids": [execution.message_id],
            }
        },
    )


def test_message_freezes_task_and_annotation_revision(projects):
    project_id, execution = enqueue(projects)
    version = uploaded(projects, project_id)
    version = generated_image(projects, project_id, version, execution.execution_id).asset_version_id
    assets = Assets(projects)
    note = ImageNote(note_id="one", kind="point", x=0.2, y=0.4, text="背景调暖")
    assets.annotate(
        project_id, version, SaveAnnotations(command_id="note-1", expected_revision=0, notes=[note])
    )
    task = AgentTask(
        task_id="child",
        project_id=project_id,
        execution_id=execution.execution_id,
        title="文案",
        instructions="整理文案",
        state="succeeded",
        output="原文案",
    )
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "agent_task", task.task_id, task)
    command = SendMessage(
        command_id="followup",
        text="按批注修改",
        attachment_version_ids=[version],
        referenced_task_ids=[task.task_id],
        annotation_references=[AnnotationReference(asset_version_id=version, revision=1)],
    )
    receipt = projects.send(project_id, command)
    assets.annotate(
        project_id,
        version,
        SaveAnnotations(
            command_id="note-2", expected_revision=1, notes=[note.model_copy(update={"text": "新的意见"})]
        ),
    )
    assert projects.send(project_id, command).duplicate
    message = projects.snapshot(project_id).messages[-1]
    assert message.annotation_references[0].notes[0].text == "背景调暖"
    assert message.referenced_task_ids == [task.task_id]
    with pytest.raises(CanvasError, match="批注已更新"):
        projects.send(project_id, command.model_copy(update={"command_id": "stale-note"}))
    assert receipt.result["execution_id"] == message.execution_id


def test_followup_rejects_cross_project_task(projects):
    project_id, execution = enqueue(projects)
    other = projects.create(CreateProject(command_id="other", title="other")).result["project_id"]
    task = AgentTask(
        task_id="foreign",
        project_id=other,
        execution_id=execution.execution_id,
        title="other",
        instructions="other",
    )
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "agent_task", task.task_id, task)
    with pytest.raises(CanvasError, match="任务不属于"):
        projects.send(
            project_id,
            SendMessage(
                command_id="invalid-ref",
                text="修改",
                attachment_version_ids=[],
                referenced_task_ids=[task.task_id],
            ),
        )


def test_reference_cannot_be_sent_as_an_annotated_work(projects):
    project_id, _ = enqueue(projects)
    version = uploaded(projects, project_id)
    with pytest.raises(CanvasError, match="参考图不支持批注"):
        projects.send(
            project_id,
            SendMessage(
                command_id="invalid-reference-note",
                text="修改",
                attachment_version_ids=[version],
                annotation_references=[AnnotationReference(asset_version_id=version, revision=1)],
            ),
        )


def test_turn_export_contains_exact_copy_and_images(projects):
    project_id, _ = enqueue(projects)
    version = uploaded(projects, project_id)
    projects.send(
        project_id, SendMessage(command_id="image-message", text="文案", attachment_version_ids=[version])
    )
    execution = projects.snapshot(project_id).executions[-1]
    reference = version
    version = generated_image(projects, project_id, reference, execution.execution_id).asset_version_id
    task = AgentTask(
        task_id="copy",
        project_id=project_id,
        execution_id=execution.execution_id,
        title="商品文案",
        instructions="文案",
        state="succeeded",
        output="随手带上好心情。",
    )
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "agent_task", task.task_id, task)
    assets = Assets(projects)
    command = CreateExport(
        command_id="turn-export",
        execution_id=execution.execution_id,
        asset_version_ids=[version],
        task_ids=[task.task_id],
    )
    receipt = assets.export(project_id, command)
    with ZipFile(io.BytesIO(assets.archive(project_id, receipt.result["export_id"]))) as archive:
        assert archive.read("copy/copy.md").decode().endswith("随手带上好心情。\n")
        assert f"images/{version}.png" in archive.namelist()
    assert assets.export(project_id, command).duplicate
    with pytest.raises(CanvasError, match="本轮生成的作品"):
        assets.export(
            project_id,
            command.model_copy(update={"command_id": "reference-export", "asset_version_ids": [reference]}),
        )
    next_turn = projects.send(
        project_id, SendMessage(command_id="reuse-result", text="复用", attachment_version_ids=[version])
    ).result["execution_id"]
    with pytest.raises(CanvasError, match="本轮生成的作品"):
        assets.export(
            project_id,
            CreateExport(command_id="old-work-export", execution_id=next_turn, asset_version_ids=[version]),
        )
    with pytest.raises(CanvasError, match="任务不属于"):
        assets.export(
            project_id, command.model_copy(update={"command_id": "wrong-turn", "execution_id": "other"})
        )


async def test_text_coordinator_receives_references_and_reauthorizes_history(projects, tmp_path):
    project_id, _ = enqueue(projects)
    version_id = uploaded(projects, project_id)
    projects.send(
        project_id, SendMessage(command_id="vision", text="读图", attachment_version_ids=[version_id])
    )
    snapshot = projects.snapshot(project_id)
    model = ModelBoundary()
    coordinator = Coordinator(projects, model)
    from canvas.runtime.collaboration import bind_tools
    from canvas.runtime.images import input_blocks
    from pleiad.agent.agent import Agent
    from pleiad.runtime.limits import RunLimits
    from pleiad.sessions.input import InputEnvelope

    legacy_model = ModelBoundary()
    legacy_agent, legacy_runner = bind_tools(
        Agent(name="legacy", model=legacy_model, prompt="Legacy visual coordinator"),
        (),
        ProjectImageResolver(projects, project_id),
        vision=True,
    )
    session = coordinator.session(snapshot.project)
    await session.enqueue(
        InputEnvelope(
            input_id="legacy-image",
            kind="user",
            source="canvas",
            content=input_blocks("Legacy image", snapshot.executions[-1]),
        )
    )
    legacy = await legacy_runner.start(
        legacy_agent,
        session=session,
        invocation_id="legacy-invocation",
        limits=RunLimits(max_model_steps=4, max_output_tokens=1024),
        input_ids=("legacy-image",),
        input_mode="batch",
    )
    await legacy.result()
    assert "data:image/png;base64" in str(legacy_model.requests[-1])
    handle = await coordinator.start(snapshot.project, snapshot.executions[-1])
    await handle.result()
    assert "data:image/png;base64" not in str(model.requests[-1])
    assert version_id in str(model.requests[-1])
    version = next(v for v in snapshot.asset_versions if v.asset_version_id == version_id)
    resolver = ProjectImageResolver(projects, project_id)
    ref = ImageReference(
        reference=version_id,
        sha256=version.content_hash,
        mime=version.mime,
        width=version.width,
        height=version.height,
    )
    with pytest.raises(PermissionError):
        await resolver(ref, ImageReadScope(session_id="foreign", run_id="run"))
    await coordinator.close()
    await legacy_model.aclose()


@pytest.mark.parametrize("failure", [False, True])
@pytest.mark.parametrize("api_type", ["openai_images", "volcengine_images"])
async def test_sdk_image_tool_never_resubmits_and_installs_real_versions(
    projects, tmp_path, monkeypatch, failure, api_type
):
    project_id, execution = enqueue(projects)
    config = ModelConfiguration(
        configuration_id="image-config",
        role="image",
        configuration_number=1,
        api_type=api_type,
        base_url="https://image.invalid/v1",
        model_name="doubao-seedream-5-0-flash-260915" if api_type == "volcengine_images" else "image-test",
        timeout_seconds=10,
        text_options=None,
        image_options={"size": "1024x1024", "quality": "auto"},
        credential_version_id="key",
        binding_fingerprint="image-fingerprint",
    )
    execution = execution.model_copy(
        update={
            "image_configuration_id": config.configuration_id,
            "image_binding_fingerprint": config.binding_fingerprint,
        }
    )
    calls = []
    dimensions = (1024, 1024) if api_type == "volcengine_images" else (40, 20)
    output = io.BytesIO()
    Image.new("RGB", dimensions, "red").save(output, format="PNG")
    provider_pixels = output.getvalue()

    def provider(request):
        if request.method == "GET":
            return httpx.Response(200, content=provider_pixels, headers={"content-type": "image/png"})
        calls.append(request)
        assert request.url.path == "/v1/images/generations"
        if api_type == "volcengine_images":
            assert "quality" not in json.loads(request.content)
            assert json.loads(request.content)["watermark"] is config.image_options.get("watermark", False)
        if failure:
            raise httpx.ReadTimeout("ambiguous acceptance")
        image = (
            {"url": "https://image.invalid/result.png"}
            if api_type == "volcengine_images"
            else {"b64_json": base64.b64encode(provider_pixels).decode()}
        )
        return httpx.Response(200, json={"data": [image]})

    monkeypatch.setattr(
        "canvas.application.creative.images.ImageClient",
        lambda **kwargs: ImageClient(
            **kwargs,
            transport=httpx.MockTransport(provider),
            download_transport=httpx.MockTransport(provider),
        ),
    )
    management = SimpleNamespace(configuration=lambda key: config, credential=lambda config: "test")
    tool = ImageTools(management, execution, ProjectImageResolver(projects, project_id))
    context = ToolContext(call_id="one", run_id="run")
    assert (await tool.create(context, {"prompt": "unplanned"}))["status"] == "plan_required"
    await ready_image_brief(projects, execution)
    await tool.plan(context, {"images": [planned_image("cover", "requested cover", 2, *dimensions)]})
    arguments = {"purpose": "cover", "prompt": "A cup", "count": 1, "reference_version_ids": []}
    first = await tool.create(context, arguments)
    second = await tool.create(context.model_copy(update={"call_id": "retry"}), arguments)
    assert len(calls) == 1
    assert second["status"] == first["status"] == ("unknown" if failure else "succeeded")
    assert first["can_recover"] is False and second["can_recover"] is False
    if not failure:
        version = projects.snapshot(project_id).asset_versions[-1]
        assert version.role == "generated"
        assert version.provenance["execution_id"] == execution.execution_id
        assert projects.content.read(version)
        if api_type == "volcengine_images":
            config = config.model_copy(update={"image_options": {**config.image_options, "watermark": True}})
            changed = await tool.create(context.model_copy(update={"call_id": "watermark-change"}), arguments)
            assert changed["status"] == "succeeded"
            assert len(calls) == 2
            assert changed["asset_version_ids"] != first["asset_version_ids"]


async def test_text_child_sessions_receive_references_without_pixels(projects, tmp_path):
    project_id, _ = enqueue(projects)
    version_id = uploaded(projects, project_id)
    projects.send(
        project_id,
        SendMessage(
            command_id="delegate-vision", text="分别看图核对资料和写文案", attachment_version_ids=[version_id]
        ),
    )
    snapshot = projects.snapshot(project_id)
    model = DelegatingModel()
    model.release.set()
    coordinator = Coordinator(projects, model)
    handle = await coordinator.start(snapshot.project, snapshot.executions[-1])
    result = await handle.result()
    assert result.receipt.state == "succeeded"
    child_requests = [
        request
        for request in model.requests
        if str(request.messages[0].content).startswith("Complete the delegated")
    ]
    assert len(child_requests) == 2
    assert all("data:image/png;base64" not in str(request) for request in child_requests)
    assert all(version_id in str(request) for request in child_requests)
    await coordinator.close()


async def test_reference_edit_preserves_original_and_uses_native_sdk_edit(projects, tmp_path, monkeypatch):
    project_id, execution = enqueue(projects)
    version_id = uploaded(projects, project_id)
    config = ModelConfiguration(
        configuration_id="edit-config",
        role="image",
        configuration_number=1,
        api_type="openai_images",
        base_url="https://image.invalid/v1",
        model_name="image-test",
        timeout_seconds=10,
        text_options=None,
        image_options=None,
        credential_version_id="key",
        binding_fingerprint="edit-fingerprint",
    )
    execution = execution.model_copy(
        update={
            "image_configuration_id": config.configuration_id,
            "image_binding_fingerprint": config.binding_fingerprint,
        }
    )
    calls = []

    def provider(request):
        calls.append(request)
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(image_bytes()).decode()}]})

    monkeypatch.setattr(
        "canvas.application.creative.images.ImageClient",
        lambda **kwargs: ImageClient(**kwargs, transport=httpx.MockTransport(provider)),
    )
    management = SimpleNamespace(configuration=lambda key: config, credential=lambda config: "test")
    tool = ImageTools(management, execution, ProjectImageResolver(projects, project_id))
    await ready_image_brief(projects, execution, [version_id])
    await tool.plan(
        ToolContext(call_id="plan", run_id="run"),
        {"images": [planned_image("warm", "warm scene", 3)]},
    )
    context = ToolContext(call_id="guard", run_id="run")
    arguments = {"purpose": "warm", "prompt": "背景变暖", "reference_version_ids": [version_id]}
    missing = await tool.create(context, arguments)
    assert missing["status"] == "vision_required"
    assert missing["reference_version_ids"] == [version_id]
    assert not calls
    evidence = AgentTask(
        task_id="vision-evidence",
        project_id=project_id,
        execution_id=execution.execution_id,
        title="识别商品",
        instructions="识别参考图",
        role="vision",
        state="succeeded",
        output="浅绿色杯身，黑色杯盖",
        image_version_ids=[version_id],
    )
    assert AgentTask.model_validate(evidence.model_dump(exclude={"role"})).role == "text"
    for changes in ({"role": "text"}, {"state": "failed"}, {"output": "  "}, {"execution_id": "old"}):
        with projects.database.connect(write=True) as connection:
            projects.database.put(
                connection, "agent_task", evidence.task_id, evidence.model_copy(update=changes)
            )
        assert (await tool.create(context, arguments))["status"] == "vision_required"
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "agent_task", evidence.task_id, evidence)
    result = await tool.create(
        ToolContext(call_id="edit", run_id="run"),
        {"purpose": "warm", "prompt": "背景变暖", "reference_version_ids": [version_id]},
    )
    assert result["status"] == "succeeded"
    assert calls[0].url.path == "/v1/images/edits"
    assert b"image" in calls[0].content
    snapshot = projects.snapshot(project_id)
    new = snapshot.asset_versions[-1]
    old = next(v for v in snapshot.asset_versions if v.asset_version_id == version_id)
    assert new.parent_version_id is None
    assert new.asset_id != old.asset_id
    assert new.provenance["reference_version_ids"] == [version_id]
    assert new.asset_version_id != version_id
    assert projects.content.read(old)
    with projects.database.connect(write=True) as connection:
        projects.database.put(
            connection, "agent_task", evidence.task_id, evidence.model_copy(update={"state": "failed"})
        )
    replay = await tool.create(
        context.model_copy(update={"call_id": "replay-after-evidence-change"}), arguments
    )
    assert replay["status"] == "succeeded"
    assert replay["asset_version_ids"] == result["asset_version_ids"]
    assert len(calls) == 1
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "agent_task", evidence.task_id, evidence)
    second = await tool.create(
        ToolContext(call_id="scene-2", run_id="run"),
        {
            "purpose": "warm",
            "prompt": "第二个构图",
            "reference_version_ids": [version_id],
        },
    )
    second_version = projects.snapshot(project_id).asset_versions[-1]
    assert second["status"] == "succeeded"
    assert second_version.asset_id != new.asset_id
    revision = await tool.create(
        ToolContext(call_id="revision", run_id="run"),
        {
            "purpose": "warm",
            "prompt": "修改第一张",
            "reference_version_ids": [new.asset_version_id, version_id],
            "revises_version_id": new.asset_version_id,
        },
    )
    revised = projects.snapshot(project_id).asset_versions[-1]
    assert revision["status"] == "succeeded"
    assert revised.asset_id == new.asset_id
    assert revised.parent_version_id == new.asset_version_id
    exhausted = await tool.create(
        ToolContext(call_id="exhausted", run_id="run"),
        {
            "purpose": "warm",
            "prompt": "超过计划",
            "reference_version_ids": [version_id],
        },
    )
    assert exhausted["status"] == "limited"
    assert len(calls) == 3


async def test_image_tool_runs_inside_real_child_runners(projects, tmp_path, monkeypatch):
    project_id, execution = enqueue(projects)
    config = ModelConfiguration(
        configuration_id="child-image",
        role="image",
        configuration_number=1,
        api_type="openai_images",
        base_url="https://image.invalid/v1",
        model_name="image-test",
        timeout_seconds=10,
        text_options=None,
        image_options=None,
        credential_version_id="key",
        binding_fingerprint="child-image",
    )
    execution = execution.model_copy(
        update={
            "image_configuration_id": config.configuration_id,
            "image_binding_fingerprint": config.binding_fingerprint,
        }
    )
    calls = []

    def provider(request):
        calls.append(request)
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(image_bytes()).decode()}]})

    monkeypatch.setattr(
        "canvas.application.creative.images.ImageClient",
        lambda **kwargs: ImageClient(**kwargs, transport=httpx.MockTransport(provider)),
    )
    management = SimpleNamespace(configuration=lambda key: config, credential=lambda config: "test")
    model = ImageDelegatingModel()
    model.release.set()
    image_tools = ImageTools(management, execution, ProjectImageResolver(projects, project_id))
    await ready_image_brief(projects, execution)
    await image_tools.plan(
        ToolContext(call_id="plan", run_id="run"),
        {"images": [planned_image("cover", "requested cover")]},
    )
    coordinator = Coordinator(
        projects,
        model,
        image_tool=lambda execution: (image_tools.plan_tool(), image_tools.tool()),
    )
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "execution", execution.execution_id, execution)
    handle = await coordinator.start(projects.snapshot(project_id).project, execution)
    result = await handle.result()
    assert result.receipt.state == "succeeded"
    assert len(calls) == 1  # Same image request from two specialists reuses the durable operation.
    await coordinator.task_records.sync(project_id)
    snapshot = projects.snapshot(project_id)
    assert len(snapshot.agent_tasks) == 2
    assert all(task.state == "succeeded" for task in snapshot.agent_tasks), [
        (task.state, task.reason) for task in snapshot.agent_tasks
    ]
    assert snapshot.asset_versions[-1].role == "generated"
    await coordinator.close()


class ImageDelegatingModel(DelegatingModel):
    async def stream(self, request):
        request = OpenAIRequest.model_validate(request)
        child = str(request.messages[0].content).startswith("Complete the delegated")
        if child and not any(message.role == "tool" for message in request.messages):
            yield OpenAIStreamChunk(
                id="generate",
                model=self.model,
                usage=OpenAIUsage(prompt_tokens=12, completion_tokens=10, total_tokens=22),
                choices=(
                    OpenAIStreamChoice(
                        delta=OpenAIStreamDelta(
                            tool_calls=(
                                OpenAIStreamToolCall(
                                    index=0,
                                    id="create-cup",
                                    function=OpenAIStreamFunction(
                                        name="create_images",
                                        arguments='{"purpose":"cover","prompt":"A product cup"}',
                                    ),
                                ),
                            )
                        ),
                        finish_reason="tool_calls",
                    ),
                ),
            )
        else:
            async for chunk in super().stream(request):
                yield chunk


async def test_vision_specialist_uses_independent_frozen_model(projects, tmp_path):
    class VisualDelegator(DelegatingModel):
        async def stream(self, request):
            async for chunk in super().stream(request):
                choices = []
                for choice in chunk.choices:
                    calls = []
                    for call in choice.delta.tool_calls or ():
                        if call.function and call.function.name == "spawn_agent" and call.index == 0:
                            args = json.loads(call.function.arguments)
                            call = call.model_copy(
                                update={
                                    "function": call.function.model_copy(
                                        update={
                                            "arguments": json.dumps({**args, "role": "vision"}),
                                        }
                                    )
                                }
                            )
                        calls.append(call)
                    if calls:
                        choice = choice.model_copy(
                            update={
                                "delta": choice.delta.model_copy(
                                    update={
                                        "tool_calls": tuple(calls),
                                    }
                                )
                            }
                        )
                    choices.append(choice)
                chunk = chunk.model_copy(update={"choices": tuple(choices)})
                yield chunk

    project_id, _ = enqueue(projects)
    version_id = uploaded(projects, project_id)
    projects.send(
        project_id,
        SendMessage(
            command_id="independent-vision", text="看图并写文案", attachment_version_ids=[version_id]
        ),
        bind_model=lambda connection: ("text-config", "text-fingerprint"),
        bind_vision=lambda connection: ("vision-config", "vision-fingerprint"),
    )
    snapshot = projects.snapshot(project_id)
    execution = snapshot.executions[-1]
    text = VisualDelegator()
    text.release.set()
    vision = ModelBoundary()
    looked_up = []

    def lookup(frozen):
        looked_up.append(frozen.model_configuration_id)
        model = vision if frozen.model_configuration_id == "vision-config" else text
        return model, conversation_limits()

    coordinator = Coordinator(projects, None, lookup)
    handle = await coordinator.start(snapshot.project, execution)
    result = await asyncio.wait_for(handle.result(), timeout=15)
    assert result.receipt.state == "succeeded"
    await coordinator.task_records.sync(project_id)
    assert {task.role for task in projects.snapshot(project_id).agent_tasks} == {"text", "vision"}
    assert set(looked_up) == {"text-config", "vision-config"}
    assert all("data:image/png;base64" not in str(request) for request in text.requests)
    assert any("data:image/png;base64" in str(request) for request in vision.requests)
    await coordinator.close()


async def test_image_resolver_uses_the_injected_content_store(projects, tmp_path):
    configured = Projects(projects.database, ContentStore(tmp_path / "separate-media-store"))
    project_id, _ = enqueue(configured)
    version_id = uploaded(configured, project_id)
    snapshot = configured.snapshot(project_id)
    version = next(item for item in snapshot.asset_versions if item.asset_version_id == version_id)
    reference = ImageReference(
        reference=version_id,
        sha256=version.content_hash,
        mime=version.mime,
        width=version.width,
        height=version.height,
    )
    resolver = ProjectImageResolver(configured, project_id)
    resolved = await resolver(
        reference, ImageReadScope(session_id=snapshot.project.main_session_id, run_id="read")
    )
    assert resolved.data == configured.content.read(version)
    assert resolved.image == reference
