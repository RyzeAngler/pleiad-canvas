import asyncio
import json
import stat
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import pytest
from canvas.api.auth import SESSION_COOKIE, AuthService, mask_base_url
from canvas.application.a2ui.service import Clarifications
from canvas.application.credits.service import CreditService
from canvas.application.model_settings.service import ModelManagement
from canvas.application.projects.service import Projects
from canvas.bootstrap.app import create_app
from canvas.contracts.http.commands import CreateProject
from canvas.contracts.http.model_settings import ActivateModels
from canvas.domain.a2ui import SurfaceDefinition
from canvas.domain.errors import CanvasError
from canvas.domain.executions import Execution
from canvas.infrastructure.content.store import ContentStore
from canvas.infrastructure.credentials.keychain import FileCredentials
from canvas.infrastructure.persistence.database import Database
from canvas.runtime.coordinator import Coordinator
from fastapi.testclient import TestClient

from tests.conftest import image_bytes
from tests.test_deliveries import portfolio
from tests.test_model_management import MemoryCredentials, PassingProbe, save_command, verified_draft
from tests.test_owner import enqueue


def _configure_auth_env(monkeypatch, **overrides):
    keys = {
        "CANVAS_AUTH_ENABLED",
        "CANVAS_ADMIN_USERNAME",
        "CANVAS_ADMIN_PASSWORD",
        "CANVAS_ADMIN_NAME",
        "CANVAS_GUEST_USERNAME",
        "CANVAS_GUEST_PASSWORD",
        "CANVAS_GUEST_NAME",
        "CANVAS_GUEST_CREDITS",
        "CANVAS_CREDIT_COST_TURN",
        "CANVAS_CREDIT_COST_IMAGE",
        "CANVAS_SESSION_SECRET",
    }
    for key in keys:
        monkeypatch.delenv(key, raising=False)
    defaults = {
        "CANVAS_AUTH_ENABLED": "true",
        "CANVAS_ADMIN_USERNAME": "admin",
        "CANVAS_ADMIN_PASSWORD": "admin-secret-password",
        "CANVAS_ADMIN_NAME": "工作区管理员",
        "CANVAS_GUEST_USERNAME": "guest",
        "CANVAS_GUEST_PASSWORD": "guest-secret-password",
        "CANVAS_GUEST_NAME": "体验账号",
        "CANVAS_GUEST_CREDITS": "100",
        "CANVAS_CREDIT_COST_TURN": "10",
        "CANVAS_CREDIT_COST_IMAGE": "20",
        "CANVAS_SESSION_SECRET": "test-signing-secret-key-for-hmac",
    }
    defaults.update(overrides)
    for key, value in defaults.items():
        monkeypatch.setenv(key, value)


def _login(client: TestClient, username: str = "guest", password: str = "guest-secret-password") -> dict:
    session = client.get("/api/v1/session").json()
    client.headers["x-canvas-csrf"] = session["csrf_token"]
    response = client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200
    return response.json()["user"]


def _ledger_rows(projects: Projects, username: str = "guest") -> list[dict]:
    with projects.database.connect() as connection:
        rows = connection.execute(
            "SELECT entry_id,delta,reason,project_id,execution_id "
            "FROM account_credit_ledger WHERE username=? ORDER BY created_at,entry_id",
            (username,),
        ).fetchall()
    return [dict(row) for row in rows]


def _clarification_definition() -> SurfaceDefinition:
    return SurfaceDefinition.model_validate(
        {
            "title": "确认创作方向",
            "root_id": "root",
            "data_model": {"answers": {"person_mode": "none"}},
            "components": [
                {"id": "root", "type": "Column", "children": ["person", "confirm"]},
                {
                    "id": "person",
                    "type": "ChoicePicker",
                    "label": "人物方式",
                    "selectionMode": "single",
                    "bind": "/answers/person_mode",
                    "required": True,
                    "options": [{"value": "none", "label": "无人物", "recommended": True}],
                },
                {
                    "id": "confirm",
                    "type": "Button",
                    "label": "按推荐开始",
                    "variant": "primary",
                    "actionId": "use_defaults",
                },
            ],
        }
    )


def _open_clarification(projects: Projects):
    project_id, source = enqueue(projects, "clarification-credit")
    with projects.database.connect(write=True) as connection:
        current = projects.database.get(connection, source.execution_id, Execution)
        waiting = current.transition("running").transition("waiting_input")
        projects.database.put(connection, "execution", waiting.execution_id, waiting)
        surface = Clarifications(projects).publish(connection, waiting, _clarification_definition())
    return project_id, surface


async def _seed_model_settings(projects: Projects):
    service = ModelManagement(
        projects.database,
        projects.content,
        MemoryCredentials(),
        PassingProbe(),
    )
    service.initialize()
    active_urls = {
        "text": "https://text.private-relay.example.com/v1",
        "vision": "https://vision.private-relay.example.com/v1",
        "image": "https://image.private-relay.example.com/v1",
    }
    draft_urls = {
        "text": "http://10.20.30.41:8041/internal",
        "vision": "http://10.20.30.42:8042/internal",
        "image": "http://10.20.30.43:8043/internal",
    }
    activations = [
        await verified_draft(service, role, base_url=active_urls[role])
        for role in ("text", "vision", "image")
    ]
    service.activate(ActivateModels(command_id="activate_seed_models", roles=activations))
    for role in ("text", "vision", "image"):
        service.save(role, save_command(service, role, base_url=draft_urls[role]))
    return activations[0]["test_ids"][0], active_urls, draft_urls


def _read_sse_snapshot(client: TestClient) -> dict:
    with client.stream("GET", "/api/v1/model-settings/events?after_sequence=0") as response:
        assert response.status_code == 200
        for line in response.iter_lines():
            if line.startswith("data: "):
                return json.loads(line.removeprefix("data: "))
    raise AssertionError("model settings stream did not emit a snapshot")


def test_auth_defaults_and_empty_password_disable_guest_account(tmp_path, monkeypatch):
    for key in (
        "CANVAS_ADMIN_USERNAME",
        "CANVAS_ADMIN_PASSWORD",
        "CANVAS_ADMIN_NAME",
        "CANVAS_GUEST_USERNAME",
        "CANVAS_GUEST_PASSWORD",
        "CANVAS_GUEST_NAME",
    ):
        monkeypatch.delenv(key, raising=False)
    database = Database(tmp_path / "product.sqlite3")
    database.initialize()
    credits = CreditService(database)

    defaults = AuthService.from_env(tmp_path, credits).accounts
    assert defaults["admin"].password == "pleiad-admin"
    assert defaults["admin"].display_name == "管理员"
    assert defaults["admin"].role_title == "管理员"
    assert defaults["guest"].password == "pleiad-guest"
    assert defaults["guest"].display_name == "体验账号"
    assert defaults["guest"].role == "guest"
    assert defaults["guest"].role_title == "访客账号"

    monkeypatch.setenv("CANVAS_GUEST_PASSWORD", "")
    disabled = AuthService.from_env(tmp_path, credits).accounts
    assert "guest" not in disabled
    assert all(account.role != "guest" for account in disabled.values())


def test_credit_configuration_rejects_invalid_values_and_zero_cost_is_a_ledger_noop(tmp_path, monkeypatch):
    database = Database(tmp_path / "product.sqlite3")
    database.initialize()
    defaults = CreditService(database)
    assert (defaults.guest_credits, defaults.cost_turn, defaults.cost_image) == (100, 10, 20)

    zero_cost = CreditService(database, guest_credits=0, cost_turn=0, cost_image=0)
    with database.connect(write=True) as connection:
        summary = zero_cost.charge_in_tx(
            connection,
            username="guest",
            unlimited=False,
            entry_id="zero-cost",
            cost=0,
            reason="execution_turn",
        )
    assert summary.used == 0 and summary.remaining == 0
    assert _ledger_rows(Projects(database, ContentStore(tmp_path / "content"))) == []

    for key, value in (
        ("CANVAS_GUEST_CREDITS", "-1"),
        ("CANVAS_CREDIT_COST_TURN", "not-an-int"),
        ("CANVAS_CREDIT_COST_IMAGE", "-20"),
    ):
        monkeypatch.setenv(key, value)
        with pytest.raises(ValueError, match="non-negative integer"):
            CreditService.from_env(database)
        monkeypatch.delenv(key)


@pytest.mark.parametrize(
    ("url", "masked"),
    [
        ("https://api.private.example.com", "https://a***i.p***e.e***e.com"),
        ("https://xy.example.com", "https://•••.e***e.com"),
        ("http://192.168.10.20:8080/v1?token=secret", "http://•••.•••.•••.•••/•••"),
        (
            "https://user:pass@relay.internal.example.com:8443/private/path?token=secret",
            "https://r***y.i***l.e***e.com/•••",
        ),
        ("https://localhost:9443", "https://l***t"),
        ("not-a-service-url", "•••"),
    ],
)
def test_mask_base_url_is_deterministic_and_never_leaks_private_routing(url, masked):
    assert mask_base_url(url) == masked
    assert mask_base_url(url) == mask_base_url(url)
    assert "user" not in masked
    assert "8443" not in masked


def test_unauthenticated_requests_are_rejected_while_public_endpoints_stay_reachable(
    tmp_path, projects, monkeypatch
):
    _configure_auth_env(monkeypatch)
    app = create_app(tmp_path, Coordinator(projects, None))
    with TestClient(app) as client:
        assert client.get("/api/v1/health").json() == {"status": "ok"}
        session = client.get("/api/v1/session")
        assert session.status_code == 200
        assert session.json()["auth_enabled"] is True
        assert session.json()["authenticated"] is False
        assert session.json()["user"] is None
        assert session.json()["csrf_token"]
        for path in (
            "/api/v1/projects",
            "/api/v1/capabilities",
            "/api/v1/credits",
            "/api/v1/admin/models",
            "/api/v1/model-settings/events",
        ):
            assert client.get(path).status_code == 401


def test_guest_has_full_workspace_access_and_credit_summary(tmp_path, projects, monkeypatch):
    _configure_auth_env(monkeypatch)
    project_id, _, artwork, _, delivery_id = portfolio(projects)
    app = create_app(tmp_path, Coordinator(projects, None))

    with TestClient(app) as client:
        user = _login(client)
        assert user["role"] == "guest"
        assert user["role_title"] == "访客账号"
        assert user["permissions"] == {
            "can_create": True,
            "can_edit": True,
            "can_export": True,
            "can_view_models": True,
            "can_manage_models": False,
        }
        assert user["credits"] == {
            "unlimited": False,
            "total": 100,
            "used": 0,
            "remaining": 100,
            "cost_turn": 10,
            "cost_image": 20,
        }

        created = client.post(
            "/api/v1/projects",
            json={"command_id": "guest-create", "title": "访客新创作"},
        )
        assert created.status_code == 201
        guest_project_id = created.json()["result"]["project_id"]
        renamed = client.patch(
            f"/api/v1/projects/{guest_project_id}",
            json={
                "command_id": "guest-rename",
                "expected_revision": 1,
                "title": "完整工作区",
                "archived": False,
            },
        )
        assert renamed.status_code == 200

        upload = client.post(
            f"/api/v1/projects/{project_id}/uploads",
            data={"command_id": "guest-upload", "role": "reference"},
            files={"file": ("product.png", image_bytes(), "image/png")},
        )
        assert upload.status_code == 201
        uploaded_version = upload.json()["result"]["asset_version"]["asset_version_id"]
        sent = client.post(
            f"/api/v1/projects/{project_id}/messages",
            json={
                "command_id": "guest-message",
                "text": "请继续完善这套图文",
                "attachment_version_ids": [uploaded_version],
            },
        )
        assert sent.status_code == 202

        delivery = client.put(
            f"/api/v1/projects/{project_id}/deliveries/{delivery_id}",
            json={
                "command_id": "guest-delivery-edit",
                "expected_revision": 1,
                "title": "访客编辑后的图文",
                "publication_format": "plain",
                "publication_text": "访客可以编辑并保存正文。",
                "artworks": [artwork.model_dump(mode="json")],
            },
        )
        assert delivery.status_code == 200
        exported = client.post(
            f"/api/v1/projects/{project_id}/exports",
            json={"command_id": "guest-export", "delivery_id": delivery_id},
        )
        assert exported.status_code == 201
        export_id = exported.json()["result"]["export_id"]
        archive = client.get(f"/api/v1/projects/{project_id}/exports/{export_id}/content")
        assert archive.status_code == 200
        assert archive.headers["content-type"] == "application/zip"

        snapshot = client.get(f"/api/v1/projects/{project_id}/snapshot").json()
        execution_id = sent.json()["result"]["execution_id"]
        execution = next(item for item in snapshot["executions"] if item["execution_id"] == execution_id)
        assert execution["input_snapshot"]["actor_username"] == "guest"
        assert execution["input_snapshot"]["actor_role"] == "guest"
        assert client.get("/api/v1/credits").json() == {
            "unlimited": False,
            "total": 100,
            "used": 10,
            "remaining": 90,
            "cost_turn": 10,
            "cost_image": 20,
        }


def test_guest_reads_masked_model_settings_while_admin_sees_exact_urls(tmp_path, projects, monkeypatch):
    _configure_auth_env(monkeypatch)
    test_id, active_urls, draft_urls = asyncio.run(_seed_model_settings(projects))
    app = create_app(tmp_path, Coordinator(projects, None))

    with TestClient(app) as client:
        _login(client)
        assert client.get("/api/v1/admin/model-api-types").status_code == 200
        assert client.get("/api/v1/admin/model-test-fixture").status_code == 200
        assert client.get(f"/api/v1/admin/model-tests/{test_id}").status_code == 200
        assert client.get(f"/api/v1/admin/model-tests/{test_id}/previews/missing").status_code == 404

        guest_snapshot = client.get("/api/v1/admin/models")
        assert guest_snapshot.status_code == 200
        for slot in guest_snapshot.json()["roles"]:
            role = slot["role"]
            assert slot["active"]["base_url"] == mask_base_url(active_urls[role])
            assert slot["draft"]["base_url"] == mask_base_url(draft_urls[role])
            assert active_urls[role] not in guest_snapshot.text
            assert draft_urls[role] not in guest_snapshot.text
            one_role = client.get(f"/api/v1/admin/models/{role}")
            assert one_role.status_code == 200
            assert one_role.json()["roles"][0]["active"]["base_url"] == mask_base_url(active_urls[role])
            assert one_role.json()["roles"][0]["draft"]["base_url"] == mask_base_url(draft_urls[role])

        streamed = _read_sse_snapshot(client)
        for slot in streamed["roles"]:
            role = slot["role"]
            assert slot["active"]["base_url"] == mask_base_url(active_urls[role])
            assert slot["draft"]["base_url"] == mask_base_url(draft_urls[role])

        admin = _login(client, "admin", "admin-secret-password")
        assert admin["credits"]["unlimited"] is True
        admin_snapshot = client.get("/api/v1/admin/models").json()
        for slot in admin_snapshot["roles"]:
            role = slot["role"]
            assert slot["active"]["base_url"] == active_urls[role]
            assert slot["draft"]["base_url"] == draft_urls[role]


def test_guest_model_setting_mutations_are_forbidden_with_exact_error(tmp_path, projects, monkeypatch):
    _configure_auth_env(monkeypatch)
    app = create_app(tmp_path, Coordinator(projects, None))
    with TestClient(app) as client:
        _login(client)
        paths = (
            "/api/v1/admin/models/text/drafts",
            "/api/v1/admin/models/text/tests",
            "/api/v1/admin/model-tests/test-id/preview-retrievals",
            "/api/v1/admin/model-activations",
            "/api/v1/admin/models/text/deactivations",
        )
        for path in paths:
            response = client.post(path, json={})
            assert response.status_code == 403, path
            assert response.json()["error"]["code"] == "forbidden_role"
            assert response.json()["error"]["message"] == "当前账号对模型设置仅拥有只读权限。"


def test_guest_turn_credit_is_idempotent_exhaustible_and_persists_across_restart(
    tmp_path, projects, monkeypatch
):
    _configure_auth_env(monkeypatch, CANVAS_GUEST_CREDITS="20")
    app = create_app(tmp_path, Coordinator(projects, None))
    project_id = ""

    with TestClient(app) as client:
        _login(client)
        created = client.post(
            "/api/v1/projects",
            json={"command_id": "credit-project", "title": "积分项目"},
        )
        project_id = created.json()["result"]["project_id"]
        uploaded = client.post(
            f"/api/v1/projects/{project_id}/uploads",
            data={"command_id": "credit-upload", "role": "reference"},
            files={"file": ("product.png", image_bytes(), "image/png")},
        )
        version_id = uploaded.json()["result"]["asset_version"]["asset_version_id"]

        first_body = {
            "command_id": "credit-turn-1",
            "text": "第一轮",
            "attachment_version_ids": [],
        }
        first = client.post(f"/api/v1/projects/{project_id}/messages", json=first_body)
        replay = client.post(f"/api/v1/projects/{project_id}/messages", json=first_body)
        second = client.post(
            f"/api/v1/projects/{project_id}/messages",
            json={"command_id": "credit-turn-2", "text": "第二轮", "attachment_version_ids": []},
        )
        assert first.status_code == 202
        assert replay.status_code == 202 and replay.json()["duplicate"] is True
        assert second.status_code == 202

        exhausted = client.post(
            f"/api/v1/projects/{project_id}/messages",
            json={"command_id": "credit-turn-3", "text": "第三轮", "attachment_version_ids": []},
        )
        assert exhausted.status_code == 402
        error = exhausted.json()["error"]
        assert error["code"] == "insufficient_credits"
        assert error["message"] == (
            "当前账号可用模型积分不足（剩余 0 积分，本次需要 10 积分），你仍可浏览项目、编辑图文并导出 ZIP。"
        )
        assert error["details"] == {"remaining": 0, "required": 10}
        assert client.get("/api/v1/credits").json()["remaining"] == 0

        rows = _ledger_rows(projects)
        assert [row["entry_id"] for row in rows] == [
            f"turn:{project_id}:credit-turn-1",
            f"turn:{project_id}:credit-turn-2",
        ]
        assert all(row["delta"] == -10 and row["reason"] == "execution_turn" for row in rows)
        snapshot = client.get(f"/api/v1/projects/{project_id}/snapshot").json()
        assert len(snapshot["executions"]) == 2

        renamed = client.patch(
            f"/api/v1/projects/{project_id}",
            json={
                "command_id": "credit-rename",
                "expected_revision": 1,
                "title": "积分耗尽后仍可编辑",
                "archived": False,
            },
        )
        assert renamed.status_code == 200
        exported = client.post(
            f"/api/v1/projects/{project_id}/exports",
            json={"command_id": "credit-export", "asset_version_ids": [version_id]},
        )
        assert exported.status_code == 201

    restarted = Projects(Database(projects.database.path), ContentStore(projects.content.root))
    restarted_app = create_app(tmp_path, Coordinator(restarted, None))
    with TestClient(restarted_app) as client:
        user = _login(client)
        assert user["credits"]["used"] == 20
        assert user["credits"]["remaining"] == 0
        assert client.get("/api/v1/credits").json()["used"] == 20
        assert client.get(f"/api/v1/projects/{project_id}/snapshot").status_code == 200


def test_guest_clarification_charges_one_turn_and_duplicate_action_is_free(tmp_path, projects, monkeypatch):
    _configure_auth_env(monkeypatch, CANVAS_GUEST_CREDITS="20")
    project_id, surface = _open_clarification(projects)
    app = create_app(tmp_path, Coordinator(projects, None))

    with TestClient(app) as client:
        _login(client)
        path = f"/api/v1/projects/{project_id}/surfaces/{surface.surface_id}/actions"
        body = {
            "command_id": "guest-clarification",
            "expected_revision": surface.revision,
            "action_id": "use_defaults",
        }
        accepted = client.post(path, json=body)
        replay = client.post(path, json=body)
        assert accepted.status_code == 202
        assert replay.status_code == 202 and replay.json()["duplicate"] is True
        assert client.get("/api/v1/credits").json()["used"] == 10
        rows = _ledger_rows(projects)
        assert len(rows) == 1
        assert rows[0]["entry_id"] == f"turn:{project_id}:guest-clarification"
        snapshot = client.get(f"/api/v1/projects/{project_id}/snapshot").json()
        execution_id = accepted.json()["result"]["execution_id"]
        execution = next(item for item in snapshot["executions"] if item["execution_id"] == execution_id)
        assert execution["input_snapshot"]["actor_username"] == "guest"
        assert execution["input_snapshot"]["actor_role"] == "guest"


def test_concurrent_guest_turns_cannot_overdraw_credit_budget(tmp_path, projects, monkeypatch):
    _configure_auth_env(monkeypatch, CANVAS_GUEST_CREDITS="10")
    project_id = projects.create(
        CreateProject(command_id="concurrent-credit-project", title="并发积分")
    ).result["project_id"]
    app = create_app(tmp_path, Coordinator(projects, None))

    with TestClient(app) as client:
        _login(client)
        barrier = threading.Barrier(3)

        def send(command_id: str):
            barrier.wait()
            return client.post(
                f"/api/v1/projects/{project_id}/messages",
                json={"command_id": command_id, "text": command_id, "attachment_version_ids": []},
            )

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(send, command_id) for command_id in ("concurrent-a", "concurrent-b")]
            barrier.wait()
            responses = [future.result(timeout=10) for future in futures]

        assert sorted(response.status_code for response in responses) == [202, 402]
        rejected = next(response for response in responses if response.status_code == 402)
        assert rejected.json()["error"]["code"] == "insufficient_credits"
        assert rejected.json()["error"]["details"] == {"remaining": 0, "required": 10}
        assert len(_ledger_rows(projects)) == 1
        assert len(client.get(f"/api/v1/projects/{project_id}/snapshot").json()["executions"]) == 1


def test_admin_has_unlimited_credits_and_bypasses_turn_charges(tmp_path, projects, monkeypatch):
    _configure_auth_env(monkeypatch, CANVAS_GUEST_CREDITS="0")
    app = create_app(tmp_path, Coordinator(projects, None))
    with TestClient(app) as client:
        user = _login(client, "admin", "admin-secret-password")
        assert user["credits"] == {
            "unlimited": True,
            "total": None,
            "used": 0,
            "remaining": None,
            "cost_turn": 10,
            "cost_image": 20,
        }
        created = client.post(
            "/api/v1/projects",
            json={"command_id": "admin-credit-project", "title": "管理员项目"},
        )
        project_id = created.json()["result"]["project_id"]
        sent = client.post(
            f"/api/v1/projects/{project_id}/messages",
            json={"command_id": "admin-turn", "text": "继续创作", "attachment_version_ids": []},
        )
        assert sent.status_code == 202
        assert client.get("/api/v1/credits").json()["unlimited"] is True
        assert _ledger_rows(projects, "admin") == []


def test_login_logout_cookie_tampering_and_rate_limiting(tmp_path, projects, monkeypatch):
    _configure_auth_env(monkeypatch)
    app = create_app(tmp_path, Coordinator(projects, None))
    app.state.auth.max_failures = 3
    with TestClient(app) as client:
        client.headers["x-canvas-csrf"] = client.get("/api/v1/session").json()["csrf_token"]
        for _ in range(3):
            response = client.post(
                "/api/v1/auth/login",
                json={"username": "admin", "password": "wrong"},
            )
            assert response.status_code == 401
        blocked = client.post(
            "/api/v1/auth/login",
            json={"username": "admin", "password": "wrong"},
        )
        assert blocked.status_code == 429
        assert blocked.json()["error"]["code"] == "too_many_attempts"

    app = create_app(tmp_path, Coordinator(projects, None))
    with TestClient(app) as client:
        _login(client, "admin", "admin-secret-password")
        assert SESSION_COOKIE in client.cookies
        client.cookies.set(SESSION_COOKIE, "tampered.signature")
        assert client.get("/api/v1/projects").status_code == 401
        logout = client.post("/api/v1/auth/logout", json={})
        assert logout.status_code == 200
        assert logout.json()["authenticated"] is False


def test_cloudbase_proxy_origin_and_allowed_hosts(tmp_path, projects, monkeypatch):
    _configure_auth_env(
        monkeypatch,
        CANVAS_ALLOWED_HOSTS="*.tcloudbaseapp.com,*.sh.run.tcloudbase.com,testserver",
    )
    app = create_app(tmp_path, Coordinator(projects, None))
    with TestClient(app) as client:
        csrf = client.get(
            "/api/v1/session",
            headers={"host": "pleiad-canvas.sh.run.tcloudbase.com"},
        ).json()["csrf_token"]
        login = client.post(
            "/api/v1/auth/login",
            json={"username": "admin", "password": "admin-secret-password"},
            headers={
                "host": "pleiad-canvas.sh.run.tcloudbase.com",
                "x-forwarded-proto": "https",
                "origin": "https://pleiad-canvas.sh.run.tcloudbase.com",
                "x-canvas-csrf": csrf,
            },
        )
        assert login.status_code == 200
        assert "Secure" in login.headers.get("set-cookie", "")
        cross_origin = client.post(
            "/api/v1/auth/logout",
            json={},
            headers={
                "host": "pleiad-canvas.sh.run.tcloudbase.com",
                "x-forwarded-proto": "https",
                "origin": "https://evil.example",
                "x-canvas-csrf": csrf,
            },
        )
        assert cross_origin.status_code == 403


def test_file_credentials_round_trip_and_tamper_detection(tmp_path):
    store = FileCredentials(tmp_path, secret="master-secret-for-cloudbase")
    store.put("cred_v1", "sk-live-secret-12345")
    assert store.get("cred_v1") == "sk-live-secret-12345"
    raw = (tmp_path / ".credentials.enc").read_text(encoding="utf-8")
    assert "sk-live-secret-12345" not in raw
    assert stat.S_IMODE((tmp_path / ".credentials.enc").stat().st_mode) == 0o600

    with pytest.raises(CanvasError) as missing:
        store.get("cred_missing")
    assert missing.value.code == "credential_missing"
    with pytest.raises(CanvasError) as bad_key:
        FileCredentials(tmp_path, secret="wrong-master-secret").get("cred_v1")
    assert bad_key.value.code == "credential_store_unavailable"


def test_expired_token_is_rejected(tmp_path, projects, monkeypatch):
    _configure_auth_env(monkeypatch)
    app = create_app(tmp_path, Coordinator(projects, None))
    auth = app.state.auth
    user = auth.accounts["admin"].to_user()
    auth.ttl_seconds = -10
    token = auth.issue_token(user)
    time.sleep(0.01)
    assert auth.verify_token(token) is None
