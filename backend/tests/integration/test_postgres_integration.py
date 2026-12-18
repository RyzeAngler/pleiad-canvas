"""PostgreSQL Testcontainers integration test suite."""

import os
from pathlib import Path

import allure
import docker
import httpx
import pytest
from httpx import ASGITransport
from testcontainers.community.postgres import PostgresContainer

from app.main import create_app
from tests.conftest import ApiClient, instrument_app_database
from tests.factories import CreateProjectFactory
from tests.fixtures import png_bytes


def _docker_available() -> bool:
    try:
        client = docker.from_env()
        client.ping()
        return True
    except Exception:
        return False


@pytest.mark.postgres
@allure.feature("PostgreSQL Integration")
@allure.story("Testcontainers End-to-End Persistence")
async def test_postgres_testcontainers_end_to_end(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    external_dsn = os.environ.get("CANVAS_TEST_POSTGRES_DSN", "").strip()
    if not external_dsn and not _docker_available():
        pytest.skip("Docker daemon unavailable for Testcontainers PostgreSQL")

    def _run_config(dsn: str) -> None:
        monkeypatch.setenv("CANVAS_DATABASE_BACKEND", "postgresql")
        monkeypatch.setenv("CANVAS_DATABASE_URL", dsn)
        monkeypatch.setenv("CANVAS_DATABASE_SCHEMA", "pleiad_canvas_test")
        monkeypatch.setenv("CANVAS_AUTH_ENABLED", "false")
        monkeypatch.setenv("CANVAS_SESSION_SECRET", "pg-test-secret-0123456789")

    if external_dsn:
        _run_config(external_dsn)
        app = create_app(tmp_path)
        recorder = instrument_app_database(app)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as raw,
        ):
            client = ApiClient(raw, recorder, app)
            await client.refresh_csrf()
            await _verify_postgres_roundtrip(client)
        return

    with PostgresContainer("postgres:16-alpine") as pg:
        dsn = pg.get_connection_url().replace("postgresql+psycopg2://", "postgresql://")
        _run_config(dsn)
        app = create_app(tmp_path)
        recorder = instrument_app_database(app)
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as raw,
        ):
            client = ApiClient(raw, recorder, app)
            await client.refresh_csrf()
            await _verify_postgres_roundtrip(client)


async def _verify_postgres_roundtrip(client: ApiClient) -> None:
    created = await client.post(
        "/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json")
    )
    assert created.status_code == 201
    project_id = created.json()["result"]["project_id"]

    listed = (await client.get("/api/v1/projects?limit=10")).assert_metrics(max_sql=5, max_ms=250)
    assert listed.status_code == 200
    assert any(item["project_id"] == project_id for item in listed.json()["items"])

    upload = await client.post(
        f"/api/v1/projects/{project_id}/uploads",
        data={"command_id": "cmd_pg_up", "role": "reference"},
        files={"file": ("cup.png", png_bytes(128, 128), "image/png")},
    )
    assert upload.status_code == 201

    snapshot = (await client.get(f"/api/v1/projects/{project_id}/snapshot")).assert_metrics(
        max_sql=12, max_ms=250
    )
    assert snapshot.status_code == 200
    assert len(snapshot.json()["asset_versions"]) == 2
