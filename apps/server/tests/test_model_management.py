import asyncio
import base64
import json
import threading

import httpx
import pytest
from canvas.api.routes.model_settings import model_router
from canvas.application.model_settings.service import ModelManagement
from canvas.bootstrap.container import Services
from canvas.bootstrap.settings import Settings
from canvas.contracts.http.commands import Command
from canvas.contracts.http.model_settings import ActivateModels, DeactivateModel, SaveModel
from canvas.contracts.http.model_settings import TestModel as ModelTestCommand
from canvas.domain.errors import CanvasError
from canvas.domain.executions import Execution
from canvas.infrastructure.content.store import ContentStore
from canvas.infrastructure.persistence.database import Database
from canvas.infrastructure.providers.probes import OpenAIProbe, ProbeResult
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError


class MemoryCredentials:
    def __init__(self):
        self.values = {}

    def put(self, reference, value):
        assert reference not in self.values
        self.values[reference] = value

    def get(self, reference):
        return self.values[reference]


class PassingProbe:
    async def run(self, configuration, key, checks, max_calls, on_call, on_check, on_image):
        on_call()
        for name in checks:
            on_check(name)
        return ProbeResult({name: "passed" for name in checks}, 1)


@pytest.fixture
def management(tmp_path):
    database = Database(tmp_path / "product.sqlite3")
    database.initialize()
    service = ModelManagement(
        database, ContentStore(tmp_path / "content"), MemoryCredentials(), PassingProbe()
    )
    service.initialize()
    return service


def save_command(service, role="text", **changes):
    slot = service.snapshot(role).model_dump(mode="json", exclude_unset=True)["roles"][0]
    basis = slot["draft"] if slot["draft"] is not None else slot["active"]
    return SaveModel.model_validate(
        {
            "command_id": f"save_{role}_{slot['revision']}",
            "expected_revision": slot["revision"],
            "base_configuration_id": None if basis is None else basis["configuration_id"],
            "api_type": "openai_images" if role == "image" else "openai_chat_completions",
            "base_url": "https://provider.example/v1",
            "model_name": "test-model",
            "credential_change": {"operation": "replace", "api_key": "secret-test-key"},
            **changes,
        }
    )


async def verified_draft(service, role="text", **changes):
    receipt = service.save(role, save_command(service, role, **changes))
    draft = receipt.result["draft"]
    checks = {
        "text": ["conversation", "tool_calling", "image_input"],
        "vision": ["image_input"],
        "image": ["image_generate", "reference_edit"],
    }[role]
    test = service.test(
        role,
        ModelTestCommand(
            command_id=f"test_{role}",
            configuration_id=draft["configuration_id"],
            checks=checks,
            max_provider_calls=3,
        ),
    )
    await service.perform_test(test.result["test_id"])
    return {
        "role": role,
        "expected_revision": receipt.result["revision"],
        "configuration_id": draft["configuration_id"],
        "test_ids": [test.result["test_id"]],
    }


def test_empty_slots_and_versioned_secret_receipts(management):
    initial = management.snapshot().model_dump(mode="json", exclude_unset=True)
    assert initial["configuration_sequence"] == 0
    assert [slot["role"] for slot in initial["roles"]] == ["text", "vision", "image"]
    command = save_command(management)
    saved = management.save("text", command)
    repeated = management.save("text", command)
    assert repeated.duplicate
    assert repeated.result == saved.result
    assert len(management.credentials.values) == 1
    assert saved.result["draft"]["api_key_set"] is True
    assert "credential_version_id" not in saved.model_dump_json()
    assert "secret-test-key" not in management.database.path.read_bytes().decode(errors="ignore")
    assert management.receipt(command.command_id).result == saved.result
    changed = command.model_copy(update={"model_name": "different"})
    with pytest.raises(CanvasError, match="请求身份"):
        management.save("text", changed)


def test_identical_draft_save_preserves_configuration_and_tests(management):
    first = management.save("text", save_command(management))
    draft = first.result["draft"]
    test = management.test(
        "text",
        ModelTestCommand(
            command_id="test_once",
            configuration_id=draft["configuration_id"],
            checks=["image_input"],
            max_provider_calls=1,
        ),
    )
    second = management.save("text", save_command(management, credential_change={"operation": "keep"}))
    assert second.result["revision"] == first.result["revision"]
    assert second.result["draft"]["configuration_id"] == draft["configuration_id"]
    assert [entry["test_id"] for entry in second.result["tests"]] == [test.result["test_id"]]


@pytest.mark.parametrize(
    "changes",
    [
        {"base_url": "https://user:password@example.com/v1"},
        {"base_url": "https://example.com/v1?api_key=secret"},
        {"base_url": "ftp://example.com"},
        {"base_url": "https://example.com:999999/v1"},
        {"model_name": " "},
        {"credential_change": {"operation": "replace", "api_key": " "}},
        {"credential_change": {"operation": "keep", "api_key": "secret"}},
        {"image_options": {"size": "1024x1024"}},
        {"text_options": {"max_output_tokens": True}},
        {"text_options": {"unsupported": 1}},
    ],
)
def test_invalid_provider_contracts_are_rejected(management, changes):
    with pytest.raises(ValidationError):
        save_command(management, **changes)


def test_url_normalization_preserves_provider_prefix(management):
    command = save_command(management, base_url="HTTPS://EXAMPLE.COM:443/Custom/v1/")
    saved = management.save("text", command)
    assert saved.result["draft"]["base_url"] == "https://example.com/Custom/v1"


async def test_clear_then_keep_does_not_restore_active_secret(management):
    target = await verified_draft(management)
    management.activate(ActivateModels(command_id="activate_text", roles=[target]))
    original = management.active("text")
    cleared = management.save(
        "text", save_command(management, command_id="clear", credential_change={"operation": "clear"})
    )
    kept = management.save(
        "text",
        save_command(
            management,
            command_id="keep_empty",
            model_name="new-model",
            credential_change={"operation": "keep"},
        ),
    )
    assert cleared.result["draft"]["api_key_set"] is False
    assert kept.result["draft"]["api_key_set"] is False
    assert kept.result["active"]["api_key_set"] is True
    assert management.credential(original) == "secret-test-key"
    assert len(management.credentials.values) == 1


async def test_atomic_two_role_activation_rolls_back_on_one_conflict(management):
    text = await verified_draft(management)
    image = await verified_draft(management, "image")
    stale_image = {**image, "expected_revision": image["expected_revision"] - 1}
    sequence = management.snapshot().model_dump(mode="json", exclude_unset=True)["configuration_sequence"]
    with pytest.raises(CanvasError, match="其他窗口"):
        management.activate(ActivateModels(command_id="activate_stale", roles=[text, stale_image]))
    assert management.active("text") is None
    assert management.active("image") is None
    assert (
        management.snapshot().model_dump(mode="json", exclude_unset=True)["configuration_sequence"]
        == sequence
    )
    activated = management.activate(ActivateModels(command_id="activate_both", roles=[text, image]))
    assert all(slot["active"] is not None for slot in activated.result["roles"])
    assert management.activate(ActivateModels(command_id="activate_both", roles=[text, image])).duplicate


async def test_single_role_activation_pins_old_configuration_across_replacement(management):
    target = await verified_draft(management)
    management.activate(ActivateModels(command_id="activate_single", roles=[target]))
    original = management.active("text")
    management.save("text", save_command(management, command_id="replace", model_name="replacement"))
    assert management.active("text") == original
    assert management.configuration(original.configuration_id) == original
    assert management.credential(original) == "secret-test-key"
    slot = management.snapshot("text").model_dump(mode="json", exclude_unset=True)["roles"][0]
    management.deactivate(
        "text", DeactivateModel(command_id="deactivate", expected_revision=slot["revision"])
    )
    assert management.active("text") is None
    assert management.credential(original) == "secret-test-key"


async def test_untested_draft_and_wrong_test_configuration_cannot_activate(management):
    target = await verified_draft(management)
    replacement = management.save(
        "text",
        save_command(
            management,
            command_id="replacement",
            model_name="replacement",
            credential_change={"operation": "keep"},
        ),
    )
    wrong = {
        **target,
        "expected_revision": replacement.result["revision"],
        "configuration_id": replacement.result["draft"]["configuration_id"],
    }
    with pytest.raises(CanvasError) as failure:
        management.activate(ActivateModels(command_id="bad_evidence", roles=[wrong]))
    assert failure.value.code == "model_test_required"
    assert management.active("text") is None


async def test_split_checks_reuse_exact_draft_for_activation(management):
    saved = management.save("text", save_command(management))
    test_ids = []
    for index, checks in enumerate((["conversation", "tool_calling"], ["image_input"])):
        accepted = management.test(
            "text",
            ModelTestCommand(
                command_id=f"split_{index}",
                configuration_id=saved.result["draft"]["configuration_id"],
                checks=checks,
                max_provider_calls=2,
            ),
        )
        await management.perform_test(accepted.result["test_id"])
        test_ids.append(accepted.result["test_id"])
        unchanged = management.save(
            "text",
            save_command(
                management, command_id=f"unchanged_{index}", credential_change={"operation": "keep"}
            ),
        )
        assert unchanged.result["draft"]["configuration_id"] == saved.result["draft"]["configuration_id"]
    management.activate(
        ActivateModels(
            command_id="activate_split",
            roles=[
                {
                    "role": "text",
                    "expected_revision": saved.result["revision"],
                    "configuration_id": saved.result["draft"]["configuration_id"],
                    "test_ids": test_ids,
                }
            ],
        )
    )
    assert management.active("text") is not None


@pytest.mark.parametrize(
    ("role", "api_type", "base_url", "expected_options"),
    [
        ("text", "openai_chat_completions", "https://api.openai.com/v1", {"reasoning_effort": "none"}),
        ("vision", "openai_chat_completions", "https://API.OPENAI.COM:443/v1/", {"reasoning_effort": "none"}),
        ("text", "openai_chat_completions", "https://api.openai.com.example/v1", {}),
        ("text", "volcengine_chat", "https://provider.example/v1", {"thinking": {"type": "disabled"}}),
    ],
)
async def test_real_protocol_projection_preserves_tool_pairing_and_vision_bytes(
    management, role, api_type, base_url, expected_options
):
    requests = []

    def transport(request):
        requests.append(request)
        body = json.loads(request.content)
        assert request.url.path == "/v1/chat/completions"
        assert body["max_completion_tokens"] == 2048
        assert request.headers["authorization"] == "Bearer secret-test-key"
        options = {field: body[field] for field in ("reasoning_effort", "thinking") if field in body}
        assert options == expected_options
        if "tools" in body:
            response = {
                "tool_calls": [
                    {
                        "id": "call_1",
                        "type": "function",
                        "function": {"name": "canvas_echo", "arguments": '{"value":"CANVAS_OK"}'},
                    }
                ]
            }
        elif body["messages"][-1]["role"] == "tool":
            assert body["messages"][-1]["tool_call_id"] == "call_1"
            response = {"content": "CANVAS_OK"}
        else:
            image = body["messages"][0]["content"][1]["image_url"]["url"]
            assert base64.b64decode(image.split(",", 1)[1]) == probe.fixture()
            response = {"content": "red"}
        return httpx.Response(200, json={"choices": [{"message": response}]})

    probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    management.probe = probe
    target = await verified_draft(
        management, role, api_type=api_type, base_url=base_url, model_name="gpt-5.6-sol"
    )
    test = management.test_projection(target["test_ids"][0]).model_dump(mode="json", exclude_unset=True)
    assert test["state"] == "passed"
    assert test["provider_calls"] == len(requests) == (1 if role == "vision" else 3)
    assert all(check["state"] == "passed" for check in test["checks"])


@pytest.mark.parametrize(
    ("role", "api_type", "base_url", "model_name", "expected_options"),
    [
        (
            "text",
            "openai_chat_completions",
            "https://api.openai.com/v1",
            "gpt-5.6-sol",
            {"reasoning_effort": "none"},
        ),
        (
            "vision",
            "openai_chat_completions",
            "https://api.openai.com/v1",
            "gpt-5.6-sol",
            {"reasoning_effort": "none"},
        ),
        ("text", "openai_chat_completions", "https://api.openai.com.example/v1", "gpt-5.6-sol", None),
        ("text", "openai_chat_completions", "https://api.openai.com:8443/v1", "gpt-5.6-sol", None),
        ("text", "openai_chat_completions", "https://api.openai.com/v1/proxy", "gpt-5.6-sol", None),
        ("text", "openai_chat_completions", "http://api.openai.com/v1", "gpt-5.6-sol", None),
        ("text", "openai_chat_completions", "https://api.openai.com/v1", "another-model", None),
        (
            "text",
            "volcengine_chat",
            "https://api.openai.com/v1",
            "gpt-5.6-sol",
            {"extra_body": {"thinking": {"type": "disabled"}}},
        ),
    ],
)
def test_managed_runtime_only_sets_reasoning_for_the_official_gpt_56_sol_binding(
    management, tmp_path, monkeypatch, role, api_type, base_url, model_name, expected_options
):
    services = Services.create(Settings.load(tmp_path))
    services.management = management
    saved = management.save(
        role, save_command(management, role, api_type=api_type, base_url=base_url, model_name=model_name)
    )
    draft = saved.result["draft"]
    execution = Execution(
        execution_id="execution",
        project_id="project",
        message_id="message",
        input_snapshot={},
        invocation_id="invocation",
        model_configuration_id=draft["configuration_id"],
        model_binding_fingerprint=draft["binding_fingerprint"],
    )

    def capture_model(**kwargs):
        return kwargs

    monkeypatch.setattr("canvas.bootstrap.container.OpenAIModelClient", capture_model)
    options, _limits = services.model_client(execution)
    assert options["provider_options"] == expected_options
    assert options["image_input"] == ("supported" if role == "vision" else "unsupported")


async def test_timeout_preserves_partial_checks_and_never_repeats_paid_call(management):
    requests = []

    def transport(request):
        requests.append(request)
        body = json.loads(request.content)
        if "tools" in body:
            message = {
                "tool_calls": [
                    {
                        "id": "call",
                        "type": "function",
                        "function": {"name": "canvas_echo", "arguments": '{"value":"CANVAS_OK"}'},
                    }
                ]
            }
        elif len(requests) == 2:
            message = {"content": "CANVAS_OK"}
        else:
            raise httpx.ReadTimeout("lost after acceptance", request=request)
        return httpx.Response(200, json={"choices": [{"message": message}]})

    management.probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    target = await verified_draft(management)
    test_id = target["test_ids"][0]
    test = management.test_projection(test_id).model_dump(mode="json", exclude_unset=True)
    assert test["state"] == "unknown"
    assert test["provider_calls"] == 3
    assert test["checks"] == [
        {"name": "conversation", "state": "passed"},
        {"name": "tool_calling", "state": "passed"},
        {"name": "image_input", "state": "not_tested"},
    ]
    await management.perform_test(test_id)
    management.initialize()
    await management.perform_test(test_id)
    assert len(requests) == 3


@pytest.mark.parametrize("legacy_source", [False, True])
async def test_original_preview_download_retry_never_regenerates(management, legacy_source):
    requests = []
    fail_download = True
    source_kind = "image_recovery"

    def transport(request):
        requests.append(request)
        if request.method == "POST":
            return httpx.Response(
                200, json={"data": [{"url": "https://download.example/result?token=private"}]}
            )
        assert "authorization" not in request.headers
        with management.database.connect() as connection:
            stored = management.repository.get_test(connection, test_id)
        source = stored["image_sources"]["image_generate"]
        assert source["kind"] == source_kind
        assert "download.example" in management.content.read_blob(source["recovery_hash"]).decode()
        if fail_download:
            return httpx.Response(503)
        return httpx.Response(200, content=probe.fixture())

    probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    management.probe = probe
    saved = management.save("image", save_command(management, "image"))
    accepted = management.test(
        "image",
        ModelTestCommand(
            command_id="preview_test",
            configuration_id=saved.result["draft"]["configuration_id"],
            checks=["image_generate"],
            max_provider_calls=1,
        ),
    )
    test_id = accepted.result["test_id"]
    await management.perform_test(test_id)
    failed = management.test_projection(test_id).model_dump(mode="json", exclude_unset=True)
    assert failed["state"] == "failed"
    assert failed["can_retry_preview"]
    assert failed["provider_calls"] == 1
    assert "download.example" not in json.dumps(failed)
    fail_download = False
    if legacy_source:
        source_kind = "sdk.image"
        with management.database.connect(write=True) as connection:
            stored = management.repository.get_test(connection, test_id)
            stored["image_sources"]["image_generate"]["kind"] = source_kind
            management.repository.update_test(connection, test_id, stored)
    # Recovery is durable and needs neither the original client nor provider credential.
    management.probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    management.credentials.values.clear()
    command = Command(command_id="read_original")
    management.retry_preview(test_id, command)
    await management.perform_test(test_id)
    assert management.retry_preview(test_id, command).duplicate
    passed = management.test_projection(test_id).model_dump(mode="json", exclude_unset=True)
    assert passed["state"] == "passed"
    assert len(passed["preview_ids"]) == 1
    assert passed["provider_calls"] == 1
    assert [request.method for request in requests] == ["POST", "GET", "GET"]


async def test_image_edit_posts_real_multipart_fixture_and_decodes_output(management):
    requests = []

    def transport(request):
        requests.append(request)
        assert request.url.path == "/v1/images/edits"
        assert b'name="image[]"' in request.content
        assert b'.png"' in request.content
        assert probe.fixture() in request.content
        return httpx.Response(200, json={"data": [{"b64_json": base64.b64encode(probe.fixture()).decode()}]})

    probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    management.probe = probe
    saved = management.save("image", save_command(management, "image"))
    accepted = management.test(
        "image",
        ModelTestCommand(
            command_id="edit",
            configuration_id=saved.result["draft"]["configuration_id"],
            checks=["reference_edit"],
            max_provider_calls=1,
        ),
    )
    await management.perform_test(accepted.result["test_id"])
    result = management.test_projection(accepted.result["test_id"]).model_dump(
        mode="json", exclude_unset=True
    )
    assert result["state"] == "passed"
    assert result["provider_calls"] == len(requests) == 1
    assert len(result["preview_ids"]) == 1


async def test_owned_scheduler_shutdown_marks_inflight_unknown_without_sleep(management):
    started = asyncio.Event()
    release = asyncio.Event()

    class GatedProbe:
        async def run(self, configuration, key, checks, max_calls, on_call, on_check, on_image):
            on_call()
            started.set()
            await release.wait()
            return ProbeResult({name: "passed" for name in checks}, 1)

    management.probe = GatedProbe()
    saved = management.save("text", save_command(management))
    accepted = management.test(
        "text",
        ModelTestCommand(
            command_id="gated",
            configuration_id=saved.result["draft"]["configuration_id"],
            checks=["conversation"],
            max_provider_calls=1,
        ),
    )
    task = asyncio.create_task(management.run_tests())
    await started.wait()
    await management.shutdown()
    await task
    result = management.test_projection(accepted.result["test_id"]).model_dump(
        mode="json", exclude_unset=True
    )
    assert result["state"] == "unknown"
    assert result["provider_calls"] == 1
    assert management.jobs == {}


async def test_blocked_credential_reader_does_not_block_event_loop(management):
    saved = management.save("text", save_command(management))
    accepted = management.test(
        "text",
        ModelTestCommand(
            command_id="blocked_credential",
            configuration_id=saved.result["draft"]["configuration_id"],
            checks=["conversation"],
            max_provider_calls=1,
        ),
    )
    loop = asyncio.get_running_loop()
    started = asyncio.Event()
    progressed = asyncio.Event()
    release = threading.Event()

    class BlockingCredentials(MemoryCredentials):
        def get(self, reference):
            loop.call_soon_threadsafe(started.set)
            if not release.wait(timeout=5):
                raise RuntimeError("Credential reader could not be released by the event loop")
            return super().get(reference)

    credentials = BlockingCredentials()
    credentials.values = management.credentials.values
    management.credentials = credentials
    task = asyncio.create_task(management.perform_test(accepted.result["test_id"]))
    try:
        await asyncio.wait_for(started.wait(), timeout=5)
        loop.call_soon(progressed.set)
        await asyncio.wait_for(progressed.wait(), timeout=5)
        assert not task.done()
        assert (
            management.test_projection(accepted.result["test_id"]).model_dump(
                mode="json", exclude_unset=True
            )["provider_calls"]
            == 0
        )
    finally:
        release.set()
        await task
    result = management.test_projection(accepted.result["test_id"]).model_dump(
        mode="json", exclude_unset=True
    )
    assert result["state"] == "passed"
    assert result["provider_calls"] == 1


def test_admin_routes_scope_sequences_and_secret_redaction(management):
    app = FastAPI()
    app.include_router(model_router(management))
    with TestClient(app) as client:
        schema = client.get("/openapi.json").json()
        for path, model in {
            "/api/v1/admin/models": "ModelSettingsSnapshot",
            "/api/v1/admin/models/{role}": "ModelSettingsSnapshot",
            "/api/v1/admin/model-api-types": "ModelApiTypes",
            "/api/v1/admin/model-tests/{test_id}": "ModelTestSnapshot",
        }.items():
            assert schema["paths"][path]["get"]["responses"]["200"]["content"]["application/json"][
                "schema"
            ] == {"$ref": f"#/components/schemas/{model}"}
        assert (
            "credential_version_id"
            not in schema["components"]["schemas"]["ModelConfigurationView"]["properties"]
        )
        assert client.get("/api/v1/admin/models").json() == management.snapshot().model_dump(
            mode="json", exclude_unset=True
        )
        adapters = client.get("/api/v1/admin/model-api-types").json()
        assert [item["api_type"] for item in adapters["items"]] == [
            "volcengine_chat",
            "volcengine_images",
            "openai_chat_completions",
            "openai_images",
        ]
        assert client.get(adapters["fixture_url"]).headers["content-type"] == "image/png"
        command = save_command(management)
        body = command.model_dump(mode="json")
        body["credential_change"]["api_key"] = "route-secret"
        saved = client.post("/api/v1/admin/models/text/drafts", json=body)
        assert saved.status_code == 201
        assert "route-secret" not in saved.text
        assert client.get(f"/api/v1/admin/model-commands/{command.command_id}").json() == saved.json()
        assert (
            client.get("/api/v1/admin/models/text").json()["configuration_sequence"]
            == saved.json()["configuration_sequence"]
        )


@pytest.mark.parametrize(
    "provider_code,expected",
    [
        ("insufficient_quota", "provider_quota_exceeded"),
        ("rate_limit_exceeded", "provider_rate_limited"),
        ("vendor_unknown", "provider_rate_or_quota_limit"),
    ],
)
async def test_provider_limit_reason_and_request_id_are_recorded_without_secret(
    management, caplog, provider_code, expected
):
    def transport(request):
        return httpx.Response(
            429,
            headers={"x-request-id": "req_provenance_01"},
            json={
                "error": {
                    "code": provider_code,
                    "message": "contains secret-test-key and private provider details",
                }
            },
        )

    management.probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    saved = management.save("text", save_command(management))
    accepted = management.test(
        "text",
        ModelTestCommand(
            command_id="limit_test",
            configuration_id=saved.result["draft"]["configuration_id"],
            checks=["conversation"],
            max_provider_calls=1,
        ),
    )
    await management.perform_test(accepted.result["test_id"])
    result = management.test_projection(accepted.result["test_id"]).model_dump(
        mode="json", exclude_unset=True
    )
    assert result["state"] == "failed"
    assert result["provider_calls"] == 1
    assert result["error"]["code"] == expected
    assert result["error"]["provider_request_id"] == "req_provenance_01"
    assert "secret-test-key" not in json.dumps(result)
    assert "secret-test-key" not in caplog.text
    assert "req_provenance_01" in caplog.text
    assert "probes.py" in caplog.text


async def test_malformed_provider_error_code_is_explicit_failure(management):
    def transport(request):
        return httpx.Response(429, json={"error": {"code": {"invalid": "object"}}})

    management.probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    saved = management.save("text", save_command(management))
    accepted = management.test(
        "text",
        ModelTestCommand(
            command_id="bad_error",
            configuration_id=saved.result["draft"]["configuration_id"],
            checks=["conversation"],
            max_provider_calls=1,
        ),
    )
    await management.perform_test(accepted.result["test_id"])
    result = management.test_projection(accepted.result["test_id"]).model_dump(
        mode="json", exclude_unset=True
    )
    assert result["state"] == "failed"
    assert result["error"]["code"] == "provider_output_invalid"
    assert result["provider_calls"] == 1


async def test_seedream_probe_uses_native_json_for_both_operations(management):
    requests = []

    def transport(request):
        if request.method == "GET":
            assert "authorization" not in request.headers
            return httpx.Response(200, content=probe.fixture())
        body = json.loads(request.content)
        requests.append(body)
        assert request.url.path == "/v1/images/generations"
        assert "n" not in body and "quality" not in body
        assert body["size"] == "1536x1536"
        assert body["watermark"] is False
        assert body["response_format"] == "url"
        if len(requests) == 2:
            assert base64.b64decode(body["image"][0].split(",", 1)[1]) == probe.fixture()
        return httpx.Response(200, json={"data": [{"url": "https://download.example/seedream.png"}]})

    probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    management.probe = probe
    saved = management.save(
        "image",
        save_command(
            management,
            "image",
            api_type="volcengine_images",
            model_name="doubao-seedream-5-0-flash-260915",
            image_options={"size": "1536x1536", "quality": "auto"},
        ),
    )
    receipt = management.test(
        "image",
        ModelTestCommand(
            command_id="test_seedream",
            configuration_id=saved.result["draft"]["configuration_id"],
            checks=["image_generate", "reference_edit"],
            max_provider_calls=2,
        ),
    )
    await management.perform_test(receipt.result["test_id"])
    test = management.test_projection(receipt.result["test_id"]).model_dump(mode="json", exclude_unset=True)
    assert test["state"] == "passed"
    assert test["provider_calls"] == len(requests) == 2
    assert len(test["preview_ids"]) == 2


def test_seedream_quality_and_role_rejected_before_submission(management):
    with pytest.raises(ValidationError):
        save_command(
            management,
            "image",
            api_type="volcengine_images",
            model_name="doubao-seedream-5-0-flash-260915",
            image_options={"quality": "low"},
        )
    with pytest.raises(CanvasError, match="接口类型"):
        management.save(
            "text",
            save_command(
                management, api_type="volcengine_images", model_name="doubao-seedream-5-0-flash-260915"
            ),
        )


async def test_text_activation_needs_no_vision_and_migrates_only_verified_legacy(management):
    saved = management.save("text", save_command(management))
    draft = saved.result["draft"]
    receipt = management.test(
        "text",
        ModelTestCommand(
            command_id="text_only",
            configuration_id=draft["configuration_id"],
            checks=["conversation", "tool_calling"],
            max_provider_calls=2,
        ),
    )
    await management.perform_test(receipt.result["test_id"])
    management.activate(
        ActivateModels(
            command_id="text_only_activate",
            roles=[
                {
                    "role": "text",
                    "configuration_id": draft["configuration_id"],
                    "expected_revision": saved.result["revision"],
                    "test_ids": [receipt.result["test_id"]],
                }
            ],
        )
    )
    management.initialize()
    assert management.active("vision") is None
    vision_test = management.test(
        "text",
        ModelTestCommand(
            command_id="legacy_vision",
            configuration_id=draft["configuration_id"],
            checks=["image_input"],
            max_provider_calls=1,
        ),
    )
    await management.perform_test(vision_test.result["test_id"])
    management.initialize()
    text = management.active("text")
    vision = management.active("vision")
    assert vision.role == "vision"
    assert vision.configuration_id != text.configuration_id
    assert vision.binding_fingerprint != text.binding_fingerprint
    assert vision.credential_version_id == text.credential_version_id
    proof = management.snapshot("vision").model_dump(mode="json", exclude_unset=True)["roles"][0]["tests"][0]
    assert proof["source_test_id"] == vision_test.result["test_id"]
    assert proof["provider_calls"] == 0
    management.initialize()
    assert management.active("vision") == vision


@pytest.mark.parametrize("failure", ["timeout", "server", "quota"])
async def test_sdk_image_probe_retains_acceptance_and_never_resubmits_unknown(management, failure):
    requests = []

    def transport(request):
        requests.append(request)
        assert request.method == "POST"
        if failure == "timeout":
            raise httpx.ReadTimeout("lost after acceptance", request=request)
        return httpx.Response(
            500 if failure == "server" else 429,
            headers={"x-request-id": "image-probe-request"},
            json={"error": {"code": "insufficient_quota" if failure == "quota" else "server_error"}},
        )

    management.probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    saved = management.save("image", save_command(management, "image"))
    accepted = management.test(
        "image",
        ModelTestCommand(
            command_id="sdk-image-failure",
            configuration_id=saved.result["draft"]["configuration_id"],
            checks=["image_generate"],
            max_provider_calls=1,
        ),
    )
    test_id = accepted.result["test_id"]
    await management.perform_test(test_id)
    result = management.test_projection(test_id).model_dump(mode="json", exclude_unset=True)
    assert result["state"] == ("failed" if failure == "quota" else "unknown")
    assert result["error"]["code"] == (
        "provider_quota_exceeded" if failure == "quota" else "operation_unknown"
    )
    assert result["provider_calls"] == 1
    assert not result["can_retry_preview"]
    await management.perform_test(test_id)
    assert len(requests) == 1


async def test_sdk_image_probe_rejects_unsupported_model_before_counting_transport(management):
    def transport(request):
        pytest.fail("SDK validation must precede a paid image request")

    management.probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    saved = management.save("image", save_command(management, "image", model_name="dall-e-3"))
    accepted = management.test(
        "image",
        ModelTestCommand(
            command_id="unsupported-image",
            configuration_id=saved.result["draft"]["configuration_id"],
            checks=["image_generate"],
            max_provider_calls=1,
        ),
    )
    await management.perform_test(accepted.result["test_id"])
    result = management.test_projection(accepted.result["test_id"]).model_dump(
        mode="json", exclude_unset=True
    )
    assert result["state"] == "failed"
    assert result["provider_calls"] == 0


async def test_sdk_image_download_cancellation_retains_original_recovery(management):
    download_started = asyncio.Event()
    requests = []
    recovering = False
    probe = None

    async def transport(request):
        requests.append(request.method)
        if request.method == "POST":
            return httpx.Response(200, json={"data": [{"url": "https://download.example/original"}]})
        assert "authorization" not in request.headers
        if not recovering:
            download_started.set()
            await asyncio.Event().wait()
        return httpx.Response(200, content=probe.fixture())

    probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    management.probe = probe
    saved = management.save("image", save_command(management, "image"))
    accepted = management.test(
        "image",
        ModelTestCommand(
            command_id="cancel-download",
            configuration_id=saved.result["draft"]["configuration_id"],
            checks=["image_generate"],
            max_provider_calls=1,
        ),
    )
    test_id = accepted.result["test_id"]
    task = asyncio.create_task(management.perform_test(test_id))
    await asyncio.wait_for(download_started.wait(), 5)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    interrupted = management.test_projection(test_id).model_dump(mode="json", exclude_unset=True)
    assert interrupted["state"] == "unknown" and interrupted["can_retry_preview"]
    recovering = True
    management.probe = OpenAIProbe(management.content, httpx.MockTransport(transport))
    management.retry_preview(test_id, Command(command_id="recover-cancelled-download"))
    await management.perform_test(test_id)
    assert (
        management.test_projection(test_id).model_dump(mode="json", exclude_unset=True)["state"] == "passed"
    )
    assert requests == ["POST", "GET", "GET"]
