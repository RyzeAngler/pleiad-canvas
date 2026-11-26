import asyncio
import json
from types import SimpleNamespace

import pytest
from canvas.agents.tools.creative import CreativeTools
from canvas.agents.tools.images import ImageTools
from canvas.application.assets.resolver import ProjectImageResolver
from canvas.application.creative.service import current_brief
from canvas.domain.model_settings import ModelConfiguration
from canvas.runtime.collaboration import bind_tools
from canvas.runtime.coordinator import Coordinator
from canvas.runtime.host import Owner
from canvas.runtime.tool_arguments import ToolArgumentNormalizer, format_schema_validation_error
from canvas.runtime.tool_runtime import CanvasToolRuntime
from jsonschema import Draft202012Validator
from pleiad.agent.agent import Agent
from pleiad.contracts import ContractModel, JsonObject
from pleiad.tools.base import BaseTool, FunctionTool
from pleiad.tools.contracts import ToolCall, ToolContext, ToolDescriptor, ToolPolicy
from pleiad.tools.errors import ToolSystemFault

from tests.conftest import ModelBoundary, generated_image, image_bytes
from tests.test_owner import enqueue


class RecordedItem(ContractModel):
    name: str


class RecordedPayload(ContractModel):
    items: list[RecordedItem]


class RecordedArguments(ContractModel):
    payload: RecordedPayload


class RecordingFunctionTool(FunctionTool):
    authorized_arguments: list[JsonObject]

    async def authorize(self, context: ToolContext, arguments: JsonObject):
        self.authorized_arguments.append(arguments)
        return None


class InvalidSchemaTool(BaseTool):
    @property
    def descriptor(self):
        return ToolDescriptor(name="invalid", code="invalid_schema_v1", description="Invalid schema tool.")

    @property
    def input_schema(self):
        return {"type": "not-a-json-schema-type"}

    @property
    def required_permissions(self):
        return frozenset({"canvas.write"})

    async def execute(self, context, arguments):
        return {"status": "unexpected"}


def brief_data(execution, *, status="ready"):
    return {
        "status": status,
        "requirements": "制作商品主图",
        "source_message_ids": [execution.message_id],
        "preserve_product": False,
        "open_questions": ["请选择人物方式"] if status == "needs_input" else [],
    }


def clarification_surface():
    return {
        "title": "确认创作方向",
        "root_id": "root",
        "data_model": {"answers": {"person_mode": "none"}},
        "components": [
            {"id": "root", "type": "Column", "children": ["person", "submit"]},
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
                "id": "submit",
                "type": "Button",
                "label": "确认并继续",
                "variant": "primary",
                "actionId": "submit_clarification",
            },
        ],
    }


def configured_image_tools(projects, execution):
    configuration = ModelConfiguration(
        configuration_id="runtime-image",
        role="image",
        configuration_number=1,
        api_type="openai_images",
        base_url="https://images.invalid/v1",
        model_name="image-test",
        timeout_seconds=10,
        text_options=None,
        image_options={"size": "1024x1024", "quality": "auto", "max_images_per_execution": 8},
        credential_version_id="key",
        binding_fingerprint="runtime-image-binding",
    )
    bound_execution = execution.model_copy(
        update={
            "image_configuration_id": configuration.configuration_id,
            "image_binding_fingerprint": configuration.binding_fingerprint,
        }
    )
    management = SimpleNamespace(configuration=lambda key: configuration)
    return ImageTools(
        management,
        bound_execution,
        ProjectImageResolver(projects, bound_execution.project_id),
    )


async def execute(runtime, tool, call_id, arguments):
    return await runtime.execute(
        tool,
        ToolCall(call_id=call_id, tool_code=tool.descriptor.code, arguments=arguments),
        ToolContext(call_id=call_id, run_id="runtime-test"),
    )


async def save_brief(runtime, projects, execution, *, status="ready"):
    tool = CreativeTools(projects, execution).tools()[0]
    return await execute(
        runtime,
        tool,
        "save-brief",
        {"brief": json.dumps(brief_data(execution, status=status), ensure_ascii=False)},
    )


def test_normalizer_resolves_defs_refs_and_nested_compositions():
    schema = {
        "$defs": {
            "entry": {
                "oneOf": [
                    {
                        "type": "object",
                        "properties": {
                            "kind": {"const": "entry"},
                            "values": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "properties": {"label": {"type": "string"}},
                                },
                            },
                        },
                    },
                    {"type": "null"},
                ]
            },
            "payload": {
                "allOf": [
                    {
                        "type": "object",
                        "properties": {"entries": {"type": "array", "items": {"$ref": "#/$defs/entry"}}},
                    },
                    {
                        "type": "object",
                        "properties": {
                            "meta": {
                                "anyOf": [
                                    {
                                        "type": "object",
                                        "properties": {
                                            "tags": {"type": "array", "items": {"type": "string"}}
                                        },
                                    },
                                    {"type": "null"},
                                ]
                            }
                        },
                    },
                ]
            },
        },
        "type": "object",
        "properties": {"payload": {"$ref": "#/$defs/payload"}},
    }
    arguments = {
        "payload": json.dumps(
            {
                "entries": json.dumps(
                    [json.dumps({"kind": "entry", "values": json.dumps([{"label": "A"}])})]
                ),
                "meta": json.dumps({"tags": json.dumps(["alpha", "beta"])}),
            }
        )
    }

    normalized = ToolArgumentNormalizer(schema).normalize(arguments)

    assert normalized == {
        "payload": {
            "entries": [{"kind": "entry", "values": [{"label": "A"}]}],
            "meta": {"tags": ["alpha", "beta"]},
        }
    }
    assert isinstance(arguments["payload"], str)


def test_normalizer_preserves_valid_string_union_and_wrong_container_json():
    schema = {
        "type": "object",
        "properties": {
            "flexible": {"anyOf": [{"type": "string"}, {"type": "object"}]},
            "object_only": {"type": "object"},
            "array_only": {"type": "array"},
        },
    }
    arguments = {
        "flexible": '{"kept":"as text"}',
        "object_only": '["wrong container"]',
        "array_only": '{"wrong":"container"}',
    }

    normalized = ToolArgumentNormalizer(schema).normalize(arguments)

    assert normalized == arguments
    errors = list(Draft202012Validator(schema).iter_errors(normalized))
    assert [list(error.path) for error in errors] == [["object_only"], ["array_only"]]


@pytest.mark.parametrize(
    ("instance", "expected"),
    [
        ({}, "missing required field known"),
        ({"known": 2}, "known must be a string, not an integer"),
        ({"known": "other"}, 'known must be one of "allowed"'),
    ],
)
def test_schema_error_formatter_reports_trusted_actionable_details(instance, expected):
    schema = {
        "type": "object",
        "properties": {"known": {"type": "string", "enum": ["allowed"]}},
        "required": ["known"],
        "additionalProperties": False,
    }
    error = next(Draft202012Validator(schema).iter_errors(instance))

    assert format_schema_validation_error(error) == expected


def test_schema_error_formatter_hides_unknown_property_names_and_values():
    schema = {
        "type": "object",
        "properties": {"known": {"type": "string"}},
        "additionalProperties": False,
    }
    secret_key = "attacker-controlled-secret-key"
    secret_value = "attacker-controlled-secret-value"
    error = next(Draft202012Validator(schema).iter_errors({"known": "safe", secret_key: secret_value}))

    message = format_schema_validation_error(error)

    assert message == "root contains unsupported fields"
    assert secret_key not in message and secret_value not in message


async def test_runtime_prepare_and_execute_share_normalized_authorization_arguments():
    executed = []

    async def record(context, arguments):
        executed.append(arguments)
        return {"status": "recorded"}

    tool = RecordingFunctionTool(
        ToolDescriptor(name="record", code="record_v1", description="Record normalized input."),
        record,
        RecordedArguments,
    )
    tool.authorized_arguments = []
    runtime = CanvasToolRuntime()
    call = ToolCall(
        call_id="record",
        tool_code=tool.descriptor.code,
        arguments={"payload": json.dumps({"items": json.dumps([{"name": "A"}])})},
    )
    context = ToolContext(call_id="record", run_id="run")
    expected = {"payload": {"items": [{"name": "A"}]}}

    assert await runtime.prepare(tool, call, context) is None
    result = await runtime.execute(tool, call, context)

    assert result.ok is True and result.output == {"status": "recorded"}
    assert tool.authorized_arguments == [expected, expected]
    assert executed == [expected]


@pytest.mark.parametrize(
    ("call", "context", "message"),
    [
        (
            ToolCall(call_id="same", tool_code="wrong_code", arguments={"payload": "invalid"}),
            ToolContext(call_id="same"),
            "Tool call code must match the executable Tool",
        ),
        (
            ToolCall(call_id="call", tool_code="record_v1", arguments={"payload": "invalid"}),
            ToolContext(call_id="context"),
            "Tool context call_id must match the Tool call",
        ),
    ],
)
async def test_runtime_identity_mismatch_precedes_argument_validation(call, context, message):
    async def record(tool_context, arguments):
        return {"status": "unexpected"}

    tool = FunctionTool(
        ToolDescriptor(name="record", code="record_v1", description="Record normalized input."),
        record,
        RecordedArguments,
    )
    runtime = CanvasToolRuntime()

    with pytest.raises(ValueError, match=message):
        await runtime.prepare(tool, call, context)
    with pytest.raises(ValueError, match=message):
        await runtime.execute(tool, call, context)


async def test_runtime_invalid_schema_precedes_permission_denial():
    tool = InvalidSchemaTool()
    call = ToolCall(call_id="invalid", tool_code=tool.descriptor.code, arguments={})
    context = ToolContext(call_id="invalid")

    with pytest.raises(ToolSystemFault, match="input schema is invalid"):
        await CanvasToolRuntime().prepare(tool, call, context)


async def test_runtime_preserves_permission_denial_contract_after_normalization():
    executed = []

    async def record(context, arguments):
        executed.append(arguments)
        return {"status": "unexpected"}

    tool = FunctionTool(
        ToolDescriptor(name="protected", code="protected_v1", description="Require permission."),
        record,
        RecordedArguments,
        required_permissions=frozenset({"canvas.write"}),
    )

    result = await execute(
        CanvasToolRuntime(),
        tool,
        "protected",
        {"payload": json.dumps({"items": [{"name": "A"}]})},
    )

    assert result.ok is False
    assert result.error_code == "tool.permission.denied"
    assert executed == []


async def test_runtime_preserves_timeout_contract_after_normalization():
    async def wait_forever(context, arguments):
        await asyncio.sleep(60)
        return {"status": "unexpected"}

    tool = FunctionTool(
        ToolDescriptor(name="slow", code="slow_v1", description="Wait past the timeout."),
        wait_forever,
        RecordedArguments,
        policy=ToolPolicy(timeout_seconds=0.01),
    )

    result = await execute(
        CanvasToolRuntime(),
        tool,
        "slow",
        {"payload": json.dumps({"items": [{"name": "A"}]})},
    )

    assert result.ok is False
    assert result.error_code == "tool.execution.timed_out"


async def test_runtime_preserves_unexpected_exception_contract_after_normalization():
    failure = RuntimeError("storage failed")

    async def fail(context, arguments):
        raise failure

    tool = FunctionTool(
        ToolDescriptor(name="fail", code="fail_v1", description="Raise a system failure."),
        fail,
        RecordedArguments,
    )

    with pytest.raises(ToolSystemFault) as captured:
        await execute(
            CanvasToolRuntime(),
            tool,
            "fail",
            {"payload": json.dumps({"items": [{"name": "A"}]})},
        )

    assert captured.value.__cause__ is failure


async def test_runtime_saves_stringified_creative_brief_to_database(projects):
    project_id, execution = enqueue(projects)

    result = await save_brief(CanvasToolRuntime(), projects, execution)

    saved = current_brief(projects, project_id)
    assert result.ok is True and result.output["brief"]["requirements"] == "制作商品主图"
    assert saved is not None and saved.brief.requirements == "制作商品主图"


@pytest.mark.parametrize("stringified", ["surface", "components"])
async def test_runtime_presents_stringified_clarification_ui(projects, stringified):
    project_id, execution = enqueue(projects)
    owner = Owner(projects, Coordinator(projects, None))
    owner.change(execution.execution_id, "running")
    runtime = CanvasToolRuntime()
    saved = await save_brief(runtime, projects, execution, status="needs_input")
    assert saved.ok is True
    surface = clarification_surface()
    if stringified == "components":
        surface["components"] = json.dumps(surface["components"], ensure_ascii=False)
        arguments = {"surface": surface}
    else:
        arguments = {"surface": json.dumps(surface, ensure_ascii=False)}

    try:
        result = await execute(runtime, CreativeTools(projects, execution).tools()[1], "present", arguments)

        persisted = projects.snapshot(project_id).a2ui_surfaces
        assert result.ok is True and result.output["status"] == "open"
        assert len(persisted) == 1 and persisted[0].title == "确认创作方向"
        assert [component.id for component in persisted[0].components] == ["root", "person", "submit"]
    finally:
        await owner.coordinator.close()


async def test_runtime_previews_artwork_with_nested_stringified_containers(projects):
    project_id, execution = enqueue(projects)
    runtime = CanvasToolRuntime()
    assert (await save_brief(runtime, projects, execution)).ok is True
    uploaded = projects.upload(
        project_id,
        "runtime-reference",
        projects.content.prepare(image_bytes(), "image/png"),
    ).result["asset_version"]["asset_version_id"]
    background = generated_image(projects, project_id, uploaded, execution.execution_id)
    artwork = {
        "artwork_id": "cover",
        "title": "商品主图",
        "asset_version_id": background.asset_version_id,
        "layers": json.dumps([]),
    }
    layout = {
        "family": "product_only",
        "reading_order": "商品",
        "text_regions": json.dumps([]),
        "protected_regions": json.dumps([]),
    }

    result = await execute(
        runtime,
        CreativeTools(projects, execution).tools()[2],
        "preview",
        {
            "artwork": json.dumps(artwork, ensure_ascii=False),
            "layout": json.dumps(layout, ensure_ascii=False),
        },
    )

    assert result.ok is True and result.output["status"] == "review_required"
    preview_id = result.output["preview_version_id"]
    assert (
        next(
            version
            for version in projects.snapshot(project_id).asset_versions
            if version.asset_version_id == preview_id
        ).role
        == "preview"
    )


async def test_runtime_plans_images_with_nested_stringified_containers(projects):
    _, execution = enqueue(projects)
    runtime = CanvasToolRuntime()
    assert (await save_brief(runtime, projects, execution)).ok is True
    tool = configured_image_tools(projects, execution).plan_tool()
    plan = [
        {
            "purpose": "cover",
            "reason": "用户要求商品主图",
            "channel": "商品页",
            "placement": "详情首屏",
            "width": 1024,
            "height": 1024,
            "layout": json.dumps(
                {
                    "family": "product_only",
                    "reading_order": "商品",
                    "text_regions": json.dumps([]),
                    "protected_regions": json.dumps([]),
                },
                ensure_ascii=False,
            ),
        }
    ]

    result = await execute(runtime, tool, "plan", {"images": json.dumps(plan, ensure_ascii=False)})

    assert result.ok is True and result.output["status"] == "planned"
    assert result.output["plan"]["images"][0]["layout"]["family"] == "product_only"


@pytest.mark.parametrize(
    ("arguments", "expected", "secret"),
    [
        (
            {"brief": "not-json-sensitive-payload"},
            "brief must be a JSON object, not a string",
            "not-json-sensitive-payload",
        ),
        (
            {"brief": json.dumps({"status": "ready", "requirements": "hidden-value"})},
            "missing required field brief.source_message_ids",
            "hidden-value",
        ),
    ],
)
async def test_runtime_returns_safe_actionable_validation_errors(projects, arguments, expected, secret):
    _, execution = enqueue(projects)

    result = await execute(
        CanvasToolRuntime(), CreativeTools(projects, execution).tools()[0], "invalid", arguments
    )

    assert result.ok is False and result.error_code == "tool.arguments.invalid"
    assert result.error_message == expected
    assert secret not in result.error_message


def test_bind_tools_injects_canvas_runtime_into_runner_and_loop(projects):
    project_id, _ = enqueue(projects)
    agent = Agent(name="runtime-binding", model=ModelBoundary(), prompt="Test runtime binding.", tools=())

    _, runner = bind_tools(agent, (), ProjectImageResolver(projects, project_id))

    assert isinstance(runner.tool_runtime, CanvasToolRuntime)
    assert runner.loop.tool_runtime is runner.tool_runtime
