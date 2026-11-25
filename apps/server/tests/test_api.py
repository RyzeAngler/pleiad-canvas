import asyncio

from canvas.bootstrap.app import create_app
from canvas.domain.tasks import AgentTask
from canvas.runtime.coordinator import Coordinator
from canvas.streaming.cursor import ProjectCursor
from fastapi.testclient import TestClient

from tests.conftest import image_bytes
from tests.test_agent_tasks import DelegatingModel


def test_http_entrypoints_preserve_scope_receipts_and_snapshot(client):
    command = {"command_id": "create", "title": "杯具"}
    created = client.post("/api/v1/projects", json=command)
    assert created.status_code == 201
    project_id = created.json()["result"]["project_id"]
    assert client.post("/api/v1/projects", json=command).json()["duplicate"] is True
    upload = client.post(
        f"/api/v1/projects/{project_id}/uploads",
        data={"command_id": "upload", "role": "reference"},
        files={"file": ("cup.png", image_bytes(), "image/png")},
    )
    assert upload.status_code == 201
    version_id = upload.json()["result"]["asset_version"]["asset_version_id"]
    sent = client.post(
        f"/api/v1/projects/{project_id}/messages",
        json={"command_id": "message", "text": "", "attachment_version_ids": [version_id]},
    )
    assert sent.status_code == 202
    snapshot = client.get(f"/api/v1/projects/{project_id}/snapshot").json()
    assert snapshot["messages"][0]["attachment_version_ids"] == [version_id]
    assert snapshot["event_sequence"] >= sent.json()["event_sequence"]
    assert client.get("/api/v1/commands/message").json()["result"] == sent.json()["result"]
    assert (
        client.get(f"/api/v1/projects/{project_id}/asset-versions/{version_id}/content").headers[
            "content-type"
        ]
        == "image/png"
    )
    assert client.get("/api/v1/capabilities").json()["vision"] is False
    assert client.get("/api/v1/projects").json()["items"][0]["title"] == "杯具"


def test_origin_and_csrf_validation(client):
    body = {"command_id": "create", "title": "杯具"}
    assert (
        client.post("/api/v1/projects", json=body, headers={"origin": "https://evil.example"}).status_code
        == 403
    )
    assert client.post("/api/v1/projects", json=body, headers={"x-canvas-csrf": "bad"}).status_code == 403
    assert client.get("/api/v1/projects", headers={"host": "evil.example"}).status_code == 400
    assert (
        client.post("/api/v1/projects", json=body, headers={"origin": "http://testserver"}).status_code == 201
    )


def test_validation_and_wrong_resource_types_are_explicit(client):
    created = client.post("/api/v1/projects", json={"command_id": "create", "title": "杯具"}).json()
    project_id = created["result"]["project_id"]
    result = client.post(
        f"/api/v1/projects/{project_id}/messages",
        json={"command_id": "empty", "text": "", "attachment_version_ids": []},
    )
    assert result.status_code == 422
    assert result.json()["error"]["code"] == "invalid_request"
    assert client.get("/api/v1/projects?cursor=invalid").status_code == 400
    assert client.get(f"/api/v1/projects/{project_id}/asset-versions/{project_id}/content").status_code == 404
    assert client.get("/api/v1/nonexistent").status_code == 404


def test_sse_last_event_id_overrides_initial_cursor_and_invalid_cursor_is_explicit(client):
    project_id = client.post(
        "/api/v1/projects", json={"command_id": "stream-project", "title": "Stream project"}
    ).json()["result"]["project_id"]
    path = f"/api/v1/projects/{project_id}/events"
    cursor = ProjectCursor(project_id, 999).encode()
    response = client.get(f"{path}?after_sequence=0", headers={"last-event-id": cursor})
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert "event: resync" in response.text
    assert "history_unavailable" in response.text
    for invalid in ("invalid", "9" * 16001, ProjectCursor("other-project").encode()):
        response = client.get(path, headers={"last-event-id": invalid})
        assert response.status_code == 200
        assert "event: resync" in response.text
    assert client.get("/api/v1/projects/missing/events").status_code == 404
    assert client.get(f"{path}?after_sequence=-1").status_code == 422


def test_http_rejects_oversized_declared_and_streamed_bodies(client):
    response = client.post(
        "/api/v1/projects",
        content=b"large",
        headers={"content-length": "30000000", "content-type": "application/json"},
    )
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "upload_too_large"

    streamed = client.post(
        "/api/v1/projects",
        content=iter([b"a" * 700000, b"b" * 700000]),
        headers={"content-type": "application/json"},
    )
    assert streamed.status_code == 413
    assert streamed.json()["error"]["code"] == "upload_too_large"


def test_missing_managed_model_keeps_submission_outside_execution(tmp_path):
    with TestClient(create_app(tmp_path)) as client:
        client.headers["x-canvas-csrf"] = client.get("/api/v1/session").json()["csrf_token"]
        project_id = client.post("/api/v1/projects", json={"command_id": "create", "title": "Cup"}).json()[
            "result"
        ]["project_id"]
        before = client.get(f"/api/v1/projects/{project_id}/snapshot").json()
        response = client.post(
            f"/api/v1/projects/{project_id}/messages",
            json={
                "command_id": "send",
                "text": "Light background",
                "attachment_version_ids": [],
            },
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "model_not_configured"
        after = client.get(f"/api/v1/projects/{project_id}/snapshot").json()
        assert after["messages"] == []
        assert after["executions"] == []
        assert before["event_sequence"] == after["event_sequence"]
        capabilities = client.get("/api/v1/capabilities").json()
        assert capabilities["conversation"] is False
        assert capabilities["export"] is True
        assert capabilities["image_generation"] is False
        assert capabilities["configuration_sequence"] == 0


def test_child_detail_is_project_scoped_and_contains_only_business_controls(client):
    project_id = client.post(
        "/api/v1/projects", json={"command_id": "task-project", "title": "Task project"}
    ).json()["result"]["project_id"]
    task = AgentTask(
        task_id="child-a",
        project_id=project_id,
        execution_id="parent-a",
        title="核对资料",
        instructions="核对已提供的来源",
    )
    client.app.state.owner.coordinator.task_records.create(task)
    detail = client.get(f"/api/v1/projects/{project_id}/tasks/child-a")
    assert detail.status_code == 200
    assert detail.json() == {
        "task": task.model_dump(mode="json"),
        "can_followup": False,
        "can_interrupt": False,
        "messages": [],
    }
    snapshot = client.get(f"/api/v1/projects/{project_id}/snapshot").json()
    assert snapshot["agent_tasks"] == [task.model_dump(mode="json")]
    assert client.get("/api/v1/projects/other-project/tasks/child-a").status_code == 404
    assert client.get(f"/api/v1/projects/{project_id}/tasks/{project_id}").status_code == 404


def test_http_live_followup_is_durable_and_reports_model_consumption(tmp_path, projects):
    model = DelegatingModel()
    coordinator = Coordinator(projects, model)
    with TestClient(create_app(tmp_path, coordinator)) as http:
        http.headers["x-canvas-csrf"] = http.get("/api/v1/session").json()["csrf_token"]
        project = http.post(
            "/api/v1/projects", json={"command_id": "http-live-project", "title": "协作测试"}
        ).json()["result"]
        project_id = project["project_id"]
        http.post(
            f"/api/v1/projects/{project_id}/messages",
            json={"command_id": "http-live-message", "text": "核对商品与文案", "attachment_version_ids": []},
        ).raise_for_status()

        async def ready():
            await asyncio.wait_for(model.children_started.wait(), 5)
            await coordinator.task_records.sync(project_id)

        http.portal.call(ready)
        task = http.get(f"/api/v1/projects/{project_id}/snapshot").json()["agent_tasks"][0]
        path = f"/api/v1/projects/{project_id}/tasks/{task['task_id']}"
        try:
            detail = http.get(path).json()
            assert detail["can_followup"] and detail["can_interrupt"]
            command = {
                "command_id": "http-live-follow",
                "action": "followup",
                "expected_run_id": task["run_id"],
                "text": "保留商品颜色",
            }
            accepted = http.post(path + "/controls", json=command)
            assert accepted.status_code == 200 and accepted.json()["result"]["route"] == "active_run"
            assert http.get(path).json()["messages"][0]["state"] == "delivered"
            http.portal.call(model.release.set)

            async def completed():
                handle = next(iter(http.app.state.owner.handles.values()))
                await asyncio.wait_for(handle.result(), 5)

            http.portal.call(completed)
            assert http.get(path).json()["messages"][0]["state"] == "consumed"
            replay = http.post(path + "/controls", json=command).json()
            assert replay["duplicate"] and replay["result"] == accepted.json()["result"]
            assert http.get("/api/v1/commands/http-live-follow").json()["result"] == accepted.json()["result"]
        finally:
            http.portal.call(model.release.set)


def test_http_main_stop_is_scoped_idempotent_and_cancels_the_team(tmp_path, projects):
    model = DelegatingModel()
    coordinator = Coordinator(projects, model)
    with TestClient(create_app(tmp_path, coordinator)) as http:
        http.headers["x-canvas-csrf"] = http.get("/api/v1/session").json()["csrf_token"]
        project_id = http.post(
            "/api/v1/projects", json={"command_id": "stop-project", "title": "随行杯"}
        ).json()["result"]["project_id"]
        other_id = http.post(
            "/api/v1/projects", json={"command_id": "other-project", "title": "其他商品"}
        ).json()["result"]["project_id"]
        http.post(
            f"/api/v1/projects/{project_id}/messages",
            json={"command_id": "stop-message", "text": "准备随行杯上新内容", "attachment_version_ids": []},
        ).raise_for_status()

        async def started():
            await asyncio.wait_for(model.children_started.wait(), timeout=5)

        http.portal.call(started)
        execution_id = http.get(f"/api/v1/projects/{project_id}/snapshot").json()["executions"][0][
            "execution_id"
        ]
        path = f"/api/v1/projects/{project_id}/executions/{execution_id}/cancellations"
        command = {"command_id": "http-stop"}
        assert http.post(path, json=command, headers={"x-canvas-csrf": "bad"}).status_code == 403
        assert http.post(path.replace(project_id, other_id), json=command).status_code == 404
        accepted = http.post(path, json=command)
        assert accepted.status_code == 200
        assert accepted.json()["result"]["state"] == "cancelling"
        assert http.post(path, json=command).json()["duplicate"] is True

        async def settled():
            async with asyncio.timeout(5):
                while http.app.state.owner.projects.snapshot(project_id).executions[0].state != "cancelled":
                    await asyncio.sleep(0.01)

        http.portal.call(settled)
        state = http.get(f"/api/v1/projects/{project_id}/snapshot").json()
        assert len(state["agent_tasks"]) == 2
        assert all(task["state"] == "cancelled" for task in state["agent_tasks"])
        assert len(state["messages"]) == 1
