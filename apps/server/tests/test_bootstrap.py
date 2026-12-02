import os
import time
import traceback
from pathlib import Path
from threading import get_ident
from uuid import uuid4

import psycopg
import pytest
from canvas.api.auth import SESSION_COOKIE
from canvas.bootstrap import settings as settings_module
from canvas.bootstrap.app import create_app
from canvas.bootstrap.settings import Settings
from canvas.infrastructure.persistence.database import Database
from canvas.infrastructure.persistence.postgres import PostgresEngine
from canvas.runtime.coordinator import Coordinator
from fastapi.testclient import TestClient
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict, make_conninfo


@pytest.fixture
def clean_path_configuration(monkeypatch):
    for name in ("CANVAS_PROJECT_ROOT", "CANVAS_DATA_DIR", "CANVAS_WEB_DIR", "CANVAS_ARTIFACT_DIR"):
        monkeypatch.delenv(name, raising=False)


def test_source_workspace_does_not_change_with_process_directory(
    tmp_path, monkeypatch, clean_path_configuration
):
    expected = Settings.load()
    monkeypatch.chdir(tmp_path)
    actual = Settings.load()
    assert actual.workspace == expected.workspace
    assert actual.workspace == expected.project_root / "data"
    assert actual.web_dist == expected.project_root / "apps" / "web" / "dist"
    assert actual.artifact_root == expected.project_root / "var" / "artifacts"


def test_configured_paths_are_relative_to_explicit_project_root(
    tmp_path, monkeypatch, clean_path_configuration
):
    root = tmp_path / "configured-project"
    monkeypatch.setenv("CANVAS_PROJECT_ROOT", str(root))
    monkeypatch.setenv("CANVAS_DATA_DIR", "workspace")
    monkeypatch.setenv("CANVAS_WEB_DIR", "web-build")
    monkeypatch.setenv("CANVAS_ARTIFACT_DIR", "artifacts")
    settings = Settings.load()
    assert settings.workspace == root / "workspace"
    assert settings.web_dist == root / "web-build"
    assert settings.artifact_root == root / "artifacts"


def test_embedded_workspace_overrides_environment(tmp_path, monkeypatch, clean_path_configuration):
    monkeypatch.setenv("CANVAS_DATA_DIR", str(tmp_path / "environment"))
    settings = Settings.load(tmp_path / "embedded")
    assert settings.workspace == tmp_path / "embedded"


def test_wheel_install_keeps_mutable_state_outside_site_packages(
    tmp_path, monkeypatch, clean_path_configuration
):
    installed_module = tmp_path / "lib/python3.12/site-packages/canvas/bootstrap/settings.py"
    monkeypatch.setattr(settings_module, "__file__", str(installed_module))
    monkeypatch.setattr(Path, "home", classmethod(lambda cls: tmp_path / "home"))
    settings = Settings.load()
    assert settings.project_root == tmp_path / "home/.local/share/pleiad-canvas"
    assert settings.workspace == settings.project_root / "data"
    assert not settings.workspace.is_relative_to(tmp_path / "lib")


def test_openapi_describes_errors_and_binary_content(client):
    schema = client.get("/openapi.json").json()
    paths = schema["paths"]
    image = paths["/api/v1/projects/{project_id}/asset-versions/{version_id}/content"]["get"]["responses"]
    assert set(image["200"]["content"]) == {"image/png", "image/jpeg", "image/webp"}
    error = paths["/api/v1/projects"]["post"]["responses"]["422"]["content"]["application/json"]
    assert error["schema"]["$ref"] == "#/components/schemas/ErrorResponse"
    archive = paths["/api/v1/projects/{project_id}/exports/{export_id}/content"]["get"]["responses"]
    assert set(archive["200"]["content"]) == {"application/zip"}


def test_openapi_exposes_resource_methods_without_legacy_actions(client):
    paths = client.get("/openapi.json").json()["paths"]
    project = "/api/v1/projects/{project_id}"
    assert set(paths[project + "/deliveries/{delivery_id}"]) == {"put"}
    assert set(paths[project + "/assets/{asset_id}/selection"]) == {"put"}
    for resource in (
        "tasks/{task_id}/controls",
        "executions/{execution_id}/cancellations",
        "executions/{execution_id}/resumptions",
    ):
        assert set(paths[project + "/" + resource]) == {"post"}
    assert project + "/tasks/{task_id}/control" not in paths
    assert project + "/executions/{execution_id}/cancel" not in paths
    assert project + "/executions/{execution_id}/resume" not in paths
    assert set(paths["/api/v1/admin/model-activations"]) == {"post"}
    assert set(paths["/api/v1/admin/models/{role}/deactivations"]) == {"post"}
    assert set(paths["/api/v1/admin/model-tests/{test_id}/preview-retrievals"]) == {"post"}
    assert "/api/v1/admin/models/activate" not in paths
    assert "/api/v1/admin/models/{role}/deactivate" not in paths
    assert "/api/v1/admin/model-tests/{test_id}/retry-preview" not in paths


def test_embedded_coordinator_reuses_its_project_services(projects, tmp_path):
    coordinator = Coordinator(projects, None)
    app = create_app(tmp_path, coordinator)
    assert app.state.services.projects is projects
    assert app.state.services.database is projects.database
    assert app.state.services.content is projects.content


def test_embedded_coordinator_rejects_a_different_workspace(projects, tmp_path):
    coordinator = Coordinator(projects, None)
    with pytest.raises(ValueError, match="same workspace"):
        create_app(tmp_path / "other", coordinator)


def test_postgres_configuration_is_explicit_and_redacts_connection_string(tmp_path, monkeypatch):
    conninfo = "postgresql://canvas:private-password@example.invalid/canvas"
    monkeypatch.setenv("CANVAS_DATABASE_URL", conninfo)
    monkeypatch.delenv("CANVAS_DATABASE_BACKEND", raising=False)
    monkeypatch.delenv("CANVAS_DATABASE_SCHEMA", raising=False)
    monkeypatch.delenv("PGCONNECT_TIMEOUT", raising=False)
    assert Settings.load(tmp_path).postgres is None

    monkeypatch.setenv("CANVAS_DATABASE_BACKEND", "postgresql")
    settings = Settings.load(tmp_path)
    assert settings.postgres is not None
    assert settings.postgres.schema == "pleiad_canvas"
    assert conninfo_to_dict(settings.postgres.conninfo) == {
        **conninfo_to_dict(conninfo),
        "connect_timeout": "5",
    }
    assert "private-password" not in repr(settings)


@pytest.mark.parametrize(("uri_timeout", "env_timeout"), [("12", "8"), (None, "8")])
def test_postgres_preserves_explicit_connection_timeout(tmp_path, monkeypatch, uri_timeout, env_timeout):
    monkeypatch.setenv("CANVAS_DATABASE_BACKEND", "postgresql")
    monkeypatch.setenv("CANVAS_DATABASE_URL", make_conninfo("dbname=canvas", connect_timeout=uri_timeout))
    monkeypatch.setenv("PGCONNECT_TIMEOUT", env_timeout)
    settings = Settings.load(tmp_path)
    assert settings.postgres is not None
    assert conninfo_to_dict(settings.postgres.conninfo).get("connect_timeout") == uri_timeout


async def test_only_explicit_engine_reads_are_offloaded(tmp_path, projects):
    remote = Database(tmp_path / "remote" / "product.sqlite3", engine=PostgresEngine("dbname=canvas"))
    event_loop_thread = get_ident()
    assert await projects.database.read_async(get_ident) == event_loop_thread
    assert await remote.read_async(get_ident) != event_loop_thread


@pytest.mark.parametrize(
    ("backend", "conninfo", "schema", "expected"),
    [
        ("unknown", "", "canvas", "CANVAS_DATABASE_BACKEND"),
        ("postgresql", "", "canvas", "CANVAS_DATABASE_URL is required"),
        ("postgresql", "password=private-password unexpected=x", "canvas", "valid PostgreSQL"),
        ("postgresql", "postgresql://canvas:private-password@example.invalid", "canvas", "name a PostgreSQL"),
        ("postgresql", "dbname=canvas password=private-password", "pg_catalog", "PostgreSQL schema"),
    ],
)
def test_invalid_postgres_configuration_is_rejected_without_credentials(
    tmp_path, monkeypatch, backend, conninfo, schema, expected
):
    monkeypatch.setenv("CANVAS_DATABASE_BACKEND", backend)
    monkeypatch.setenv("CANVAS_DATABASE_URL", conninfo)
    monkeypatch.setenv("CANVAS_DATABASE_SCHEMA", schema)
    with pytest.raises(ValueError, match=expected) as caught:
        Settings.load(tmp_path)
    assert "private-password" not in "".join(traceback.format_exception(caught.value))


def test_postgres_authenticated_app_requires_session_secret(tmp_path, monkeypatch):
    monkeypatch.setenv("CANVAS_DATABASE_BACKEND", "postgresql")
    monkeypatch.setenv("CANVAS_DATABASE_URL", "dbname=canvas")
    monkeypatch.setenv("CANVAS_AUTH_ENABLED", "true")
    monkeypatch.delenv("CANVAS_SESSION_SECRET", raising=False)

    with pytest.raises(ValueError, match="CANVAS_SESSION_SECRET is required"):
        create_app(tmp_path)


@pytest.fixture
def postgres_workspace(monkeypatch):
    dsn = os.environ.get("CANVAS_TEST_POSTGRES_DSN")
    if not dsn:
        pytest.skip("requires CANVAS_TEST_POSTGRES_DSN")
    schema = f"test_bootstrap_{uuid4().hex}"
    app_name = f"canvas_{schema}"
    monkeypatch.setenv("CANVAS_DATABASE_BACKEND", "postgresql")
    monkeypatch.setenv("CANVAS_DATABASE_URL", make_conninfo(dsn, application_name=app_name))
    monkeypatch.setenv("CANVAS_DATABASE_SCHEMA", schema)
    try:
        yield dsn, schema, app_name
    finally:
        with psycopg.connect(dsn, autocommit=True) as conn:
            conn.execute(sql.SQL("DROP SCHEMA IF EXISTS {} CASCADE").format(sql.Identifier(schema)))


def test_postgres_owner_rejects_duplicate_schema_and_workspace(tmp_path, monkeypatch, postgres_workspace):
    _, schema, _ = postgres_workspace
    monkeypatch.setenv("CANVAS_AUTH_ENABLED", "true")
    monkeypatch.setenv("CANVAS_SESSION_SECRET", "same-test-session-signing-key-across-workspaces")
    monkeypatch.setenv("CANVAS_ADMIN_USERNAME", "canvas-admin")
    monkeypatch.setenv("CANVAS_ADMIN_PASSWORD", "canvas-admin-test-password")
    workspace = tmp_path / "workspace"
    replacement = tmp_path / "replacement"
    with TestClient(create_app(workspace)) as first:
        assert first.get("/api/v1/health").status_code == 200
        csrf = first.get("/api/v1/session").json()["csrf_token"]
        login = first.post(
            "/api/v1/auth/login",
            json={"username": "canvas-admin", "password": "canvas-admin-test-password"},
            headers={"x-canvas-csrf": csrf},
        )
        assert login.status_code == 200
        session_token = first.cookies.get(SESSION_COOKIE)
        assert session_token is not None
        with (
            pytest.raises(RuntimeError, match="using this PostgreSQL schema"),
            TestClient(create_app(replacement)),
        ):
            pass
        with monkeypatch.context() as changed:
            changed.setenv("CANVAS_DATABASE_SCHEMA", f"{schema}_other")
            with pytest.raises(RuntimeError, match="using this workspace"), TestClient(create_app(workspace)):
                pass

    with TestClient(create_app(replacement)) as client:
        assert client.get("/api/v1/health").status_code == 200
        client.cookies.set(SESSION_COOKIE, session_token)
        session = client.get("/api/v1/session").json()
        assert session["authenticated"] is True
        assert session["user"]["username"] == "canvas-admin"
    assert not list(tmp_path.rglob("*.sqlite3"))


def test_postgres_owner_connection_loss_disables_runtime_and_api(tmp_path, postgres_workspace):
    dsn, _, app_name = postgres_workspace
    app = create_app(tmp_path)
    with TestClient(app) as client:
        assert client.get("/api/v1/health").status_code == 200
        with psycopg.connect(dsn, autocommit=True) as conn:
            killed = conn.execute(
                "SELECT pg_terminate_backend(locks.pid) FROM pg_catalog.pg_locks AS locks "
                "JOIN pg_catalog.pg_stat_activity AS activity ON activity.pid = locks.pid "
                "WHERE locks.locktype = 'advisory' AND locks.objsubid = 2 AND activity.application_name = %s",
                (app_name,),
            ).fetchall()
            assert killed == [(True,)]

        deadline = time.monotonic() + 8
        while not app.state.owner.stopping.is_set() and time.monotonic() < deadline:
            time.sleep(0.05)
        assert app.state.owner.stopping.is_set()
        assert client.get("/api/v1/health").status_code == 503
        response = client.post("/api/v1/projects", json={})
        assert response.status_code == 503
        assert response.json()["error"]["code"] == "workspace_owner_unavailable"
