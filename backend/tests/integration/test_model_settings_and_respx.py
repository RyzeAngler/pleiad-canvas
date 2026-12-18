"""Integration tests for model management and respx-isolated external provider HTTP calls."""

import asyncio
import base64

import allure
import httpx
import respx

from tests.factories import (
    ActivateModelsFactory,
    ActivateRoleFactory,
    DeactivateModelFactory,
    SaveImageModelFactory,
    SaveTextModelFactory,
    TestModelFactory,
)
from tests.fixtures import load_provider_snapshots, png_bytes


async def _wait_for_test_terminal(managed_client, test_id: str) -> dict:
    """Poll model-test status until it reaches a terminal state."""
    for _ in range(80):
        resp = (await managed_client.get(f"/api/v1/admin/model-tests/{test_id}")).assert_metrics(
            max_sql=3, max_ms=150
        )
        assert resp.status_code == 200
        data = resp.json()
        if data["state"] in {"passed", "failed", "unknown"}:
            return data
        await asyncio.sleep(0.05)
    raise AssertionError(f"Model test {test_id} did not finish within timeout")


@allure.feature("Model Settings")
@allure.story("Drafts, respx Provider Probes, Activation & Capabilities")
async def test_model_drafts_respx_text_probe_and_activation(managed_client):
    snapshots = load_provider_snapshots()

    # Read adapters & initial roles snapshot
    api_types = (await managed_client.get("/api/v1/admin/model-api-types")).assert_metrics(
        max_sql=0, max_ms=100
    )
    assert api_types.status_code == 200
    assert len(api_types.json()["items"]) == 4

    models_snap = (await managed_client.get("/api/v1/admin/models")).assert_metrics(
        max_sql=10, max_ms=200
    )
    assert models_snap.status_code == 200

    text_snap = (await managed_client.get("/api/v1/admin/models/text")).assert_metrics(
        max_sql=5, max_ms=150
    )
    assert text_snap.status_code == 200

    fixture_img = (await managed_client.get("/api/v1/admin/model-test-fixture")).assert_metrics(
        max_sql=0, max_ms=100
    )
    assert fixture_img.status_code == 200
    assert fixture_img.content.startswith(b"\x89PNG\r\n\x1a\n")

    # Save text model draft
    draft_cmd = SaveTextModelFactory.build(expected_revision=1).model_dump(mode="json")
    draft_cmd["credential_change"]["api_key"] = "sk-test-polyfactory-key-1234"
    saved = await managed_client.post("/api/v1/admin/models/text/drafts", json=draft_cmd)
    assert saved.status_code == 201
    cfg_id = saved.json()["result"]["draft"]["configuration_id"]

    # Idempotent command replay & CAS conflict & invalid URL (422)
    replayed = await managed_client.post("/api/v1/admin/models/text/drafts", json=draft_cmd)
    assert replayed.status_code in {200, 201}
    assert replayed.json()["duplicate"] is True

    cmd_receipt = (
        await managed_client.get(f"/api/v1/admin/model-commands/{draft_cmd['command_id']}")
    ).assert_metrics(max_sql=3, max_ms=150)
    assert cmd_receipt.status_code == 200
    assert (await managed_client.get("/api/v1/admin/model-commands/cmd_unknown_404")).status_code == 404

    stale_draft = {**draft_cmd, "command_id": "cmd_stale_draft", "expected_revision": 1}
    assert (
        await managed_client.post("/api/v1/admin/models/text/drafts", json=stale_draft)
    ).status_code == 409

    bad_url = {**draft_cmd, "command_id": "cmd_bad_url", "expected_revision": 2, "base_url": "ftp://bad"}
    assert (await managed_client.post("/api/v1/admin/models/text/drafts", json=bad_url)).status_code == 422

    # External HTTP boundary isolation via respx (allow testserver ASGI calls to pass through)
    with respx.mock(assert_all_called=False) as mock_http:
        mock_http.route(host="testserver").pass_through()
        chat_route = mock_http.post("https://api.example-provider.test/v1/chat/completions").mock(
            side_effect=[
                httpx.Response(200, json=snapshots["chat_tool_call_turn1"]),
                httpx.Response(200, json=snapshots["chat_tool_call_turn2"]),
            ]
        )

        test_cmd = TestModelFactory.build(
            configuration_id=cfg_id, checks=["conversation", "tool_calling"], max_provider_calls=3
        )
        queued = await managed_client.post(
            "/api/v1/admin/models/text/tests", json=test_cmd.model_dump(mode="json")
        )
        assert queued.status_code == 202
        test_id = queued.json()["result"]["test_id"]

        terminal = await _wait_for_test_terminal(managed_client, test_id)
        assert terminal["state"] == "passed"
        assert chat_route.call_count == 2

    # Activate tested text model -> capabilities.conversation becomes True
    act_cmd = ActivateModelsFactory.build(
        roles=[
            ActivateRoleFactory.build(
                role="text", expected_revision=2, configuration_id=cfg_id, test_ids=[test_id]
            )
        ]
    )
    activated = await managed_client.post(
        "/api/v1/admin/model-activations", json=act_cmd.model_dump(mode="json")
    )
    assert activated.status_code == 200
    assert (await managed_client.get("/api/v1/capabilities")).json()["conversation"] is True

    # Deactivate -> capabilities.conversation returns to False
    deact_cmd = DeactivateModelFactory.build(expected_revision=3)
    deactivated = await managed_client.post(
        "/api/v1/admin/models/text/deactivations", json=deact_cmd.model_dump(mode="json")
    )
    assert deactivated.status_code == 200
    assert (await managed_client.get("/api/v1/capabilities")).json()["conversation"] is False


@allure.feature("Model Settings")
@allure.story("respx Provider Failure Mapping & Image Probe Preview")
async def test_model_respx_provider_errors_and_image_preview(managed_client):
    snapshots = load_provider_snapshots()

    # 1. Text provider 401 & 429 quota error mapping without leaking credentials
    draft_cmd = SaveTextModelFactory.build(expected_revision=1).model_dump(mode="json")
    draft_cmd["credential_change"]["api_key"] = "sk-secret-do-not-leak"
    cfg_id = (
        await managed_client.post("/api/v1/admin/models/text/drafts", json=draft_cmd)
    ).json()["result"]["draft"]["configuration_id"]

    with respx.mock(assert_all_called=False) as mock_http:
        mock_http.route(host="testserver").pass_through()
        err_route = mock_http.post("https://api.example-provider.test/v1/chat/completions").mock(
            return_value=httpx.Response(
                429,
                headers={"x-request-id": "req-quota-429"},
                json=snapshots["provider_429_quota"],
            )
        )
        queued = await managed_client.post(
            "/api/v1/admin/models/text/tests",
            json=TestModelFactory.build(
                command_id="cmd_test_429",
                configuration_id=cfg_id,
                checks=["conversation"],
                max_provider_calls=1,
            ).model_dump(mode="json"),
        )
        assert queued.status_code == 202
        failed = await _wait_for_test_terminal(managed_client, queued.json()["result"]["test_id"])
        assert err_route.called
        assert failed["state"] == "failed"
        assert failed["error"]["code"] == "provider_quota_exceeded"
        assert failed["error"]["provider_request_id"] == "req-quota-429"
        assert "sk-secret-do-not-leak" not in str(failed)

    # 2. Image generation probe via respx returning base64 PNG
    img_draft = SaveImageModelFactory.build(expected_revision=1).model_dump(mode="json")
    img_draft["credential_change"]["api_key"] = "sk-test-img-key"
    img_cfg_id = (
        await managed_client.post("/api/v1/admin/models/image/drafts", json=img_draft)
    ).json()["result"]["draft"]["configuration_id"]

    encoded_png = base64.b64encode(png_bytes(128, 128, (40, 140, 90))).decode("ascii")
    with respx.mock(assert_all_called=False) as mock_http:
        mock_http.route(host="testserver").pass_through()
        img_route = mock_http.post("https://api.example-provider.test/v1/images/generations").mock(
            return_value=httpx.Response(
                200,
                json={"created": 1700000000, "data": [{"b64_json": encoded_png}]},
            )
        )
        img_test = await managed_client.post(
            "/api/v1/admin/models/image/tests",
            json=TestModelFactory.build(
                command_id="cmd_img_probe",
                configuration_id=img_cfg_id,
                checks=["image_generate"],
                max_provider_calls=1,
            ).model_dump(mode="json"),
        )
        assert img_test.status_code == 202
        img_test_id = img_test.json()["result"]["test_id"]
        passed = await _wait_for_test_terminal(managed_client, img_test_id)
        assert img_route.called
        assert passed["state"] == "passed"
        preview_id = passed["preview_ids"][0]

    preview_resp = (
        await managed_client.get(f"/api/v1/admin/model-tests/{img_test_id}/previews/{preview_id}")
    ).assert_metrics(max_sql=3, max_ms=150)
    assert preview_resp.status_code == 200
    assert preview_resp.content.startswith(b"\x89PNG\r\n\x1a\n")
