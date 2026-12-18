"""Integration tests for conversations, pagination, SSE streams, A2UI actions, and credits."""

import allure

from app.domains.events.cursor import ProjectCursor
from tests.conftest import seed_open_surface
from tests.factories import (
    ControlTaskFactory,
    CreateProjectFactory,
    ResumeExecutionFactory,
    SendMessageFactory,
    SubmitSurfaceActionFactory,
)
from tests.fixtures import png_bytes


@allure.feature("Conversations & Executions")
@allure.story("Send Message, Pagination, SSE Resync & Validation")
async def test_messages_pagination_sse_and_error_branches(api_client, managed_client):
    project_id = (
        await api_client.post("/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json"))
    ).json()["result"]["project_id"]

    # Empty messages list (<= 5 SQL)
    empty_msgs = (await api_client.get(f"/api/v1/projects/{project_id}/messages")).assert_metrics(
        max_sql=5, max_ms=150
    )
    assert empty_msgs.status_code == 200
    assert empty_msgs.json()["items"] == []

    # Upload an image and send 1 message -> baseline SQL count
    upload = await api_client.post(
        f"/api/v1/projects/{project_id}/uploads",
        data={"command_id": "cmd_msg_upload", "role": "reference", "reference_kind": "product"},
        files={"file": ("cup.png", png_bytes(128, 128), "image/png")},
    )
    version_id = upload.json()["result"]["asset_version"]["asset_version_id"]

    first_msg = SendMessageFactory.build(attachment_version_ids=[version_id])
    sent = await api_client.post(
        f"/api/v1/projects/{project_id}/messages", json=first_msg.model_dump(mode="json")
    )
    assert sent.status_code == 202
    assert sent.json()["result"]["chat_sequence"] == 1

    one_page = (
        await api_client.get(f"/api/v1/projects/{project_id}/messages?after_chat_sequence=0&limit=10")
    ).assert_metrics(max_sql=5, max_ms=150)
    baseline_sql = one_page.sql_count

    # Append 19 more messages (total 20) and assert SQL count stays constant
    for _ in range(19):
        resp = await api_client.post(
            f"/api/v1/projects/{project_id}/messages",
            json=SendMessageFactory.build().model_dump(mode="json"),
        )
        assert resp.status_code == 202

    page_20 = (
        await api_client.get(f"/api/v1/projects/{project_id}/messages?after_chat_sequence=10&limit=10")
    ).assert_metrics(max_sql=5, max_ms=200)
    assert page_20.status_code == 200
    assert len(page_20.json()["items"]) == 10
    assert page_20.sql_count == baseline_sql

    # Validation & missing resources (422 / 404)
    assert (
        await api_client.post(
            f"/api/v1/projects/{project_id}/messages",
            json={"command_id": "cmd_empty_msg", "text": "  ", "attachment_version_ids": []},
        )
    ).status_code == 422
    assert (
        await api_client.post(
            f"/api/v1/projects/{project_id}/messages",
            json={
                "command_id": "cmd_dup_att",
                "text": "hi",
                "attachment_version_ids": [version_id, version_id],
            },
        )
    ).status_code == 422
    assert (
        await api_client.get(f"/api/v1/projects/{project_id}/messages?after_chat_sequence=-1")
    ).status_code == 422
    assert (await api_client.get("/api/v1/projects/project_missing_404/messages")).status_code == 404

    # Execution cancellation / resumption & task controls error branches
    assert (
        await api_client.post(
            f"/api/v1/projects/{project_id}/executions/exec_missing_404/cancellations",
            json={"command_id": "cmd_cancel_miss"},
        )
    ).status_code == 404
    assert (
        await api_client.post(
            f"/api/v1/projects/{project_id}/executions/exec_missing_404/resumptions",
            json=ResumeExecutionFactory.build().model_dump(mode="json"),
        )
    ).status_code == 404
    assert (
        await api_client.post(
            f"/api/v1/projects/{project_id}/tasks/task_missing_404/controls",
            json=ControlTaskFactory.build().model_dump(mode="json"),
        )
    ).status_code == 404

    # SSE stream resync on out-of-range or invalid Last-Event-ID
    bad_cursor = ProjectCursor(project_id, 99999).encode()
    resync_resp = await api_client.get(
        f"/api/v1/projects/{project_id}/events?after_sequence=0",
        headers={"last-event-id": bad_cursor},
    )
    assert resync_resp.status_code == 200
    assert resync_resp.headers["content-type"].startswith("text/event-stream")
    assert "event: resync" in resync_resp.text
    assert (await api_client.get("/api/v1/projects/project_missing_404/events")).status_code == 404
    assert (
        await api_client.get(f"/api/v1/projects/{project_id}/events?after_sequence=-1")
    ).status_code == 422

    # Managed mode without active text model -> 409 model_not_configured
    managed_proj = (
        await managed_client.post(
            "/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json")
        )
    ).json()["result"]["project_id"]
    no_model = await managed_client.post(
        f"/api/v1/projects/{managed_proj}/messages",
        json=SendMessageFactory.build().model_dump(mode="json"),
    )
    assert no_model.status_code == 409
    assert no_model.json()["error"]["code"] == "model_not_configured"


@allure.feature("Conversations & Executions")
@allure.story("A2UI Clarification Surface Action")
async def test_a2ui_surface_action_submission_and_conflicts(api_client):
    project_id = (
        await api_client.post("/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json"))
    ).json()["result"]["project_id"]
    surface = seed_open_surface(api_client.app, project_id)

    # Stale revision -> 409
    stale = await api_client.post(
        f"/api/v1/projects/{project_id}/surfaces/{surface.surface_id}/actions",
        json=SubmitSurfaceActionFactory.build(expected_revision=99).model_dump(mode="json"),
    )
    assert stale.status_code == 409

    # Missing surface -> 404
    missing = await api_client.post(
        f"/api/v1/projects/{project_id}/surfaces/surface_missing_404/actions",
        json=SubmitSurfaceActionFactory.build(expected_revision=1).model_dump(mode="json"),
    )
    assert missing.status_code == 404

    # Valid submission -> 202 and persists user message
    action_cmd = SubmitSurfaceActionFactory.build(expected_revision=1)
    submitted = await api_client.post(
        f"/api/v1/projects/{project_id}/surfaces/{surface.surface_id}/actions",
        json=action_cmd.model_dump(mode="json"),
    )
    assert submitted.status_code == 202
    snapshot = (await api_client.get(f"/api/v1/projects/{project_id}/snapshot")).json()
    assert snapshot["a2ui_surfaces"][0]["state"] == "submitted"


@allure.feature("Conversations & Executions")
@allure.story("Guest Credit Exhaustion Guard (402)")
async def test_guest_credit_exhaustion_returns_402(auth_client):
    await auth_client.login("guest", "test-guest-password")
    project_id = (
        await auth_client.post("/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json"))
    ).json()["result"]["project_id"]

    # Budget is 30, cost_turn is 10 -> 3 turns succeed, 4th returns 402
    for idx in range(3):
        resp = await auth_client.post(
            f"/api/v1/projects/{project_id}/messages",
            json=SendMessageFactory.build(command_id=f"cmd_credit_{idx}").model_dump(mode="json"),
        )
        assert resp.status_code == 202

    exhausted = await auth_client.post(
        f"/api/v1/projects/{project_id}/messages",
        json=SendMessageFactory.build(command_id="cmd_credit_exhausted").model_dump(mode="json"),
    )
    assert exhausted.status_code == 402
    assert exhausted.json()["error"]["code"] == "insufficient_credits"
