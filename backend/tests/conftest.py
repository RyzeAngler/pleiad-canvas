"""Shared pytest fixtures, SQL execution recorder, Allure attachments, and ASGI harness."""

from __future__ import annotations

import asyncio
import json
import time
from collections.abc import AsyncIterator, Iterator, Mapping
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, LiteralString

import allure
import httpx
import pytest
import pytest_asyncio
from fastapi import FastAPI
from httpx import ASGITransport
from pleiad.models.openai.client import OpenAIModelClient
from pleiad.models.openai.request import OpenAIRequest
from pleiad.models.openai.response import (
    OpenAIStreamChoice,
    OpenAIStreamChunk,
    OpenAIStreamDelta,
    OpenAIUsage,
)

from app.agents.runtime.coordinator import Coordinator
from app.core.db.connection import Connection, Cursor, Engine, JsonField, Parameters
from app.core.db.database import Database
from app.core.types import identity
from app.domains.assets.models import AssetVersion
from app.domains.conversations.a2ui_models import A2UISurface, SurfaceDefinition
from app.domains.conversations.a2ui_service import Clarifications
from app.domains.conversations.execution_models import Execution
from app.domains.conversations.models import Message
from app.domains.deliveries.models import Artwork, Delivery, TextLayer
from app.domains.projects.creative_models import CreativeBrief, SavedBrief
from app.domains.projects.service import Projects
from app.integrations.storage import ContentStore
from app.main import create_app
from tests.factories import seed_all
from tests.fixtures import png_bytes


@dataclass(frozen=True)
class SQLRecord:
    """Single captured SQL execution with timing."""

    statement: str
    parameters: tuple[Any, ...]
    duration_ms: float
    write: bool


@dataclass
class SQLCaptureBuffer:
    """Active per-request capture buffer."""

    records: list[SQLRecord] = field(default_factory=list)


_ACTIVE_SQL_CAPTURE: ContextVar[SQLCaptureBuffer | None] = ContextVar("active_sql_capture", default=None)


class InstrumentedConnection:
    """Proxy Connection that records every SQL execution and timing without mocking."""

    def __init__(self, inner: Connection, *, write: bool) -> None:
        self._inner = inner
        self._write = write

    @property
    def in_transaction(self) -> bool:
        return self._inner.in_transaction

    def execute(self, statement: LiteralString, parameters: Parameters = (), /) -> Cursor:
        start = time.perf_counter()
        try:
            return self._inner.execute(statement, parameters)
        finally:
            elapsed_ms = (time.perf_counter() - start) * 1000.0
            buf = _ACTIVE_SQL_CAPTURE.get()
            if buf is not None:
                buf.records.append(
                    SQLRecord(
                        statement=" ".join(statement.split()),
                        parameters=tuple(parameters),
                        duration_ms=round(elapsed_ms, 3),
                        write=self._write,
                    )
                )

    def insert_identity(
        self, statement: LiteralString, parameters: Parameters, column: LiteralString, /
    ) -> int:
        start = time.perf_counter()
        try:
            return self._inner.insert_identity(statement, parameters, column)
        finally:
            elapsed_ms = (time.perf_counter() - start) * 1000.0
            buf = _ACTIVE_SQL_CAPTURE.get()
            if buf is not None:
                buf.records.append(
                    SQLRecord(
                        statement=" ".join(statement.split()),
                        parameters=tuple(parameters),
                        duration_ms=round(elapsed_ms, 3),
                        write=self._write,
                    )
                )

    def json_value(self, field: JsonField) -> LiteralString:
        return self._inner.json_value(field)

    @property
    def model_test_order(self) -> LiteralString:
        return self._inner.model_test_order


class InstrumentedEngine:
    """Wrap a real SQLiteEngine or PostgresEngine to observe SQL executions."""

    def __init__(self, inner: Engine) -> None:
        self._inner = inner

    def initialize(self) -> None:
        self._inner.initialize()

    @contextmanager
    def connect(self, *, write: bool = False) -> Iterator[Connection]:
        with self._inner.connect(write=write) as conn:
            yield InstrumentedConnection(conn, write=write)


class SQLRecorder:
    """Context manager to inspect SQL queries executed during a single operation or request."""

    @contextmanager
    def capture(self) -> Iterator[list[SQLRecord]]:
        buf = SQLCaptureBuffer()
        token = _ACTIVE_SQL_CAPTURE.set(buf)
        try:
            yield buf.records
        finally:
            _ACTIVE_SQL_CAPTURE.reset(token)


def instrument_app_database(app: FastAPI) -> SQLRecorder:
    """Attach the SQL instrumentation wrapper onto the app's real database engine."""
    db = app.state.services.database
    if not isinstance(db._engine, InstrumentedEngine):
        db._engine = InstrumentedEngine(db._engine)
    return SQLRecorder()


class ModelBoundary(OpenAIModelClient):
    """Deterministic SDK model client boundary for offline conversation execution tests."""

    def __init__(self, gate: asyncio.Event | None = None) -> None:
        self.binding_fingerprint = "deterministic-test-binding"
        self.image_input = "supported"
        self.provider = "fake"
        self.model = "fake-model"
        self.requests: list[OpenAIRequest | Mapping[str, object]] = []
        self.started = asyncio.Event()
        self.gate = gate

    async def stream(self, request: OpenAIRequest | Mapping[str, object]) -> AsyncIterator[OpenAIStreamChunk]:
        self.requests.append(request)
        self.started.set()
        if self.gate is not None:
            await self.gate.wait()
        yield OpenAIStreamChunk(
            id="response",
            model=self.model,
            choices=(
                OpenAIStreamChoice(delta=OpenAIStreamDelta(content="请提供商品已确认的容量与包装来源。")),
            ),
        )
        yield OpenAIStreamChunk(
            id="response",
            model=self.model,
            choices=(OpenAIStreamChoice(delta=OpenAIStreamDelta(), finish_reason="stop"),),
            usage=OpenAIUsage(prompt_tokens=10, completion_tokens=6, total_tokens=16),
        )

    async def aclose(self) -> None:
        self.started.clear()


def _sanitize_headers(headers: Mapping[str, str] | None) -> dict[str, str]:
    if not headers:
        return {}
    sensitive = {"x-canvas-csrf", "authorization", "cookie"}
    return {
        k: ("***" if k.lower() in sensitive else v)
        for k, v in headers.items()
    }


def _summarize_request(
    method: str,
    url: str,
    kwargs: Mapping[str, Any],
) -> dict[str, Any]:
    summary: dict[str, Any] = {
        "method": method,
        "url": url,
        "headers": _sanitize_headers(kwargs.get("headers")),
    }
    if "params" in kwargs and kwargs["params"] is not None:
        summary["params"] = kwargs["params"]
    if "json" in kwargs and kwargs["json"] is not None:
        payload = kwargs["json"]
        if isinstance(payload, dict) and "password" in payload:
            payload = {**payload, "password": "***"}
        summary["json"] = payload
    if "data" in kwargs and kwargs["data"] is not None:
        summary["form_data"] = kwargs["data"]
    if "files" in kwargs and kwargs["files"] is not None:
        files = kwargs["files"]
        if isinstance(files, Mapping):
            summary["files"] = {
                k: (v[0], len(v[1]) if isinstance(v[1], (bytes, bytearray)) else "stream", v[2])
                if isinstance(v, tuple) and len(v) >= 3
                else str(type(v))
                for k, v in files.items()
            }
    return summary


def _summarize_response(response: httpx.Response | None, error: Exception | None) -> dict[str, Any]:
    if response is None:
        return {"error": repr(error)}
    content_type = response.headers.get("content-type", "")
    body: Any
    if "application/json" in content_type:
        try:
            body = response.json()
        except ValueError:
            body = response.text
    elif content_type.startswith("text/"):
        body = response.text[:8000]
    else:
        body = {"binary_bytes": len(response.content), "content_type": content_type}
    return {
        "status_code": response.status_code,
        "headers": dict(response.headers),
        "body": body,
    }


def _format_sql_report(records: list[SQLRecord], elapsed_ms: float) -> str:
    total_sql_ms = sum(item.duration_ms for item in records)
    lines = [
        f"Total SQL queries: {len(records)}",
        f"Total SQL time: {total_sql_ms:.3f} ms",
        f"HTTP elapsed time: {elapsed_ms:.3f} ms",
        "---",
    ]
    for idx, rec in enumerate(records, start=1):
        mode = "WRITE" if rec.write else "READ"
        params_repr = repr(rec.parameters)
        if len(params_repr) > 200:
            params_repr = params_repr[:197] + "..."
        lines.append(f"[{idx}] ({mode}, {rec.duration_ms:.3f} ms) {rec.statement} | params={params_repr}")
    return "\n".join(lines)


class TracedResponse:
    """HTTP response paired with captured SQL records and elapsed latency."""

    def __init__(self, response: httpx.Response, sql_records: list[SQLRecord], elapsed_ms: float) -> None:
        self._response = response
        self.sql_records = sql_records
        self.elapsed_ms = elapsed_ms

    @property
    def status_code(self) -> int:
        return self._response.status_code

    @property
    def headers(self) -> httpx.Headers:
        return self._response.headers

    @property
    def content(self) -> bytes:
        return self._response.content

    @property
    def text(self) -> str:
        return self._response.text

    @property
    def cookies(self) -> httpx.Cookies:
        return self._response.cookies

    @property
    def sql_count(self) -> int:
        return len(self.sql_records)

    def json(self) -> Any:
        return self._response.json()

    def assert_metrics(self, *, max_sql: int, max_ms: float = 500.0) -> TracedResponse:
        """Assert SQL count and HTTP response latency stay within strict budgets."""
        assert self.sql_count <= max_sql, (
            f"SQL count {self.sql_count} exceeded budget {max_sql}:\n"
            + _format_sql_report(self.sql_records, self.elapsed_ms)
        )
        assert self.elapsed_ms <= max_ms, (
            f"HTTP elapsed {self.elapsed_ms:.2f}ms exceeded budget {max_ms:.2f}ms"
        )
        return self


class ApiClient:
    """Async ASGI client that instruments SQL and attaches Allure artifacts per request."""

    def __init__(self, raw: httpx.AsyncClient, recorder: SQLRecorder, app: FastAPI) -> None:
        self.raw = raw
        self.recorder = recorder
        self.app = app

    async def refresh_csrf(self) -> str:
        session = await self.get("/api/v1/session")
        token = str(session.json()["csrf_token"])
        self.raw.headers["x-canvas-csrf"] = token
        return token

    async def login(self, username: str, password: str) -> TracedResponse:
        return await self.post("/api/v1/auth/login", json={"username": username, "password": password})

    async def logout(self) -> TracedResponse:
        return await self.post("/api/v1/auth/logout")

    async def request(self, method: str, url: str, **kwargs: Any) -> TracedResponse:
        response: httpx.Response | None = None
        error: Exception | None = None
        records: list[SQLRecord] = []
        start = time.perf_counter()
        try:
            with self.recorder.capture() as captured:
                records = captured
                response = await self.raw.request(method, url, **kwargs)
        except Exception as exc:
            error = exc
            raise
        finally:
            elapsed_ms = (time.perf_counter() - start) * 1000.0
            req_summary = _summarize_request(method, url, kwargs)
            resp_summary = _summarize_response(response, error)
            allure.attach(
                json.dumps(req_summary, indent=2, ensure_ascii=False, default=str),
                name="request_payload.json",
                attachment_type=allure.attachment_type.JSON,
            )
            allure.attach(
                json.dumps(resp_summary, indent=2, ensure_ascii=False, default=str),
                name="response_body.json",
                attachment_type=allure.attachment_type.JSON,
            )
            allure.attach(
                _format_sql_report(records, elapsed_ms),
                name="executed_sql.txt",
                attachment_type=allure.attachment_type.TEXT,
            )
        assert response is not None
        return TracedResponse(response, records, elapsed_ms)

    async def get(self, url: str, **kwargs: Any) -> TracedResponse:
        return await self.request("GET", url, **kwargs)

    async def post(self, url: str, **kwargs: Any) -> TracedResponse:
        return await self.request("POST", url, **kwargs)

    async def put(self, url: str, **kwargs: Any) -> TracedResponse:
        return await self.request("PUT", url, **kwargs)

    async def patch(self, url: str, **kwargs: Any) -> TracedResponse:
        return await self.request("PATCH", url, **kwargs)


@pytest.fixture(autouse=True)
def deterministic_seed() -> None:
    """Fix Polyfactory random seed and ID sequence before every test."""
    seed_all(42)


@pytest_asyncio.fixture
async def api_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[ApiClient]:
    """Spin up an open-auth ASGI app backed by an isolated temp SQLite database and fake SDK boundary."""
    workspace = tmp_path / "api"
    workspace.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("CANVAS_AUTH_ENABLED", "false")
    monkeypatch.setenv("CANVAS_DATABASE_BACKEND", "sqlite")
    monkeypatch.setenv("CANVAS_CREDENTIAL_BACKEND", "file")
    monkeypatch.setenv("CANVAS_ADMIN_PASSWORD", "test-admin-password")
    monkeypatch.setenv("CANVAS_GUEST_PASSWORD", "test-guest-password")

    database = Database(workspace / "product.sqlite3")
    database.initialize()
    projects = Projects(database, ContentStore(workspace / "content" / "sha256"))
    app = create_app(workspace, Coordinator(projects, ModelBoundary()))
    recorder = instrument_app_database(app)

    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as raw,
    ):
        client = ApiClient(raw, recorder, app)
        await client.refresh_csrf()
        yield client


@pytest_asyncio.fixture
async def managed_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[ApiClient]:
    """Spin up an open-auth ASGI app with real ModelManagement and real OpenAIProbe HTTP boundary."""
    workspace = tmp_path / "managed"
    workspace.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("CANVAS_AUTH_ENABLED", "false")
    monkeypatch.setenv("CANVAS_DATABASE_BACKEND", "sqlite")
    monkeypatch.setenv("CANVAS_CREDENTIAL_BACKEND", "file")
    monkeypatch.setenv("CANVAS_ADMIN_PASSWORD", "test-admin-password")
    monkeypatch.setenv("CANVAS_GUEST_PASSWORD", "test-guest-password")

    app = create_app(workspace, None)
    recorder = instrument_app_database(app)

    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as raw,
    ):
        client = ApiClient(raw, recorder, app)
        await client.refresh_csrf()
        yield client


@pytest_asyncio.fixture
async def auth_client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[ApiClient]:
    """Spin up an RBAC-enabled ASGI app with admin, guest, and credit budget configured."""
    workspace = tmp_path / "auth"
    workspace.mkdir(parents=True, exist_ok=True)
    monkeypatch.setenv("CANVAS_AUTH_ENABLED", "true")
    monkeypatch.setenv("CANVAS_DATABASE_BACKEND", "sqlite")
    monkeypatch.setenv("CANVAS_CREDENTIAL_BACKEND", "file")
    monkeypatch.setenv("CANVAS_ADMIN_USERNAME", "admin")
    monkeypatch.setenv("CANVAS_ADMIN_PASSWORD", "test-admin-password")
    monkeypatch.setenv("CANVAS_GUEST_USERNAME", "guest")
    monkeypatch.setenv("CANVAS_GUEST_PASSWORD", "test-guest-password")
    monkeypatch.setenv("CANVAS_GUEST_CREDITS", "30")
    monkeypatch.setenv("CANVAS_CREDIT_COST_TURN", "10")
    monkeypatch.setenv("CANVAS_CREDIT_COST_IMAGE", "20")
    monkeypatch.setenv("CANVAS_SESSION_SECRET", "test-session-secret-0123456789")

    database = Database(workspace / "product.sqlite3")
    database.initialize()
    projects = Projects(database, ContentStore(workspace / "content" / "sha256"))
    app = create_app(workspace, Coordinator(projects, ModelBoundary()))
    recorder = instrument_app_database(app)

    async with (
        app.router.lifespan_context(app),
        httpx.AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as raw,
    ):
        client = ApiClient(raw, recorder, app)
        await client.refresh_csrf()
        yield client


def seed_generated_asset(app: FastAPI, project_id: str) -> AssetVersion:
    """Persist a real generated image version in ContentStore + Database for delivery/export tests."""
    services = app.state.services
    prepared = services.content.prepare(png_bytes(512, 512), "image/png")
    version = AssetVersion(
        asset_version_id=identity("av"),
        asset_id=identity("asset"),
        project_id=project_id,
        parent_version_id=None,
        content_hash=prepared.normalized_hash,
        mime="image/png",
        width=prepared.normalized_size[0],
        height=prepared.normalized_size[1],
        role="generated",
        provenance={"source": "seed_generated_asset"},
    )
    with services.database.connect(write=True) as conn:
        services.database.put(conn, "asset_version", version.asset_version_id, version)
        services.database.emit(conn, project_id, "asset.version.created", version.asset_version_id, 1, {})
    return version


def seed_delivery(app: FastAPI, project_id: str, generated_version_id: str) -> Delivery:
    """Persist a real Execution + Delivery record in Database."""
    services = app.state.services
    execution_id = identity("exec")
    message_id = identity("msg")
    delivery_id = f"delivery_{execution_id}"
    with services.database.connect(write=True) as conn:
        project = services.projects.project(conn, project_id)
        seq = project.chat_sequence + 1
        message = Message(
            message_id=message_id,
            project_id=project_id,
            chat_sequence=seq,
            role="user",
            text="生成主图与排版",
            attachment_version_ids=[],
            execution_id=execution_id,
        )
        execution = Execution(
            execution_id=execution_id,
            project_id=project_id,
            state="succeeded",
            message_id=message_id,
            input_snapshot={"text": "生成主图与排版"},
            invocation_id=identity("inv"),
        )
        delivery = Delivery(
            delivery_id=delivery_id,
            project_id=project_id,
            execution_id=execution_id,
            title="初始交付作品集",
            publication_format="plain",
            publication_text="初始品牌文案",
            artworks=[
                Artwork(
                    artwork_id=identity("art"),
                    title="主图首版",
                    asset_version_id=generated_version_id,
                    layers=[
                        TextLayer(
                            layer_id=identity("layer"),
                            kind="title",
                            text="极简上新",
                            x=0.06,
                            y=0.08,
                            width=0.65,
                            height=0.22,
                            font_size=36,
                        )
                    ],
                )
            ],
        )
        services.database.put(conn, "message", message.message_id, message)
        services.database.put(conn, "execution", execution.execution_id, execution)
        services.database.put(conn, "delivery", delivery.delivery_id, delivery)
        services.database.put(conn, "project", project_id, project.model_copy(update={"chat_sequence": seq}))
        services.database.emit(conn, project_id, "delivery.created", delivery.delivery_id, 1, {})
    return delivery


def seed_open_surface(app: FastAPI, project_id: str) -> A2UISurface:
    """Persist a running execution with needs_input brief and open A2UI clarification surface."""
    services = app.state.services
    execution_id = identity("exec")
    message_id = identity("msg")
    with services.database.connect(write=True) as conn:
        project = services.projects.project(conn, project_id)
        seq = project.chat_sequence + 1
        message = Message(
            message_id=message_id,
            project_id=project_id,
            chat_sequence=seq,
            role="user",
            text="帮我做新品主图",
            attachment_version_ids=[],
            execution_id=execution_id,
        )
        execution = Execution(
            execution_id=execution_id,
            project_id=project_id,
            state="running",
            message_id=message_id,
            input_snapshot={"text": "帮我做新品主图"},
            invocation_id=identity("inv"),
        )
        brief = SavedBrief(
            brief_id=f"brief_{project_id}",
            project_id=project_id,
            execution_id=execution_id,
            revision=1,
            brief=CreativeBrief(
                status="needs_input",
                requirements="需要明确背景风格要求",
                source_message_ids=[message_id],
                open_questions=["偏爱哪种光影风格？"],
            ),
        )
        services.database.put(conn, "message", message.message_id, message)
        services.database.put(conn, "execution", execution.execution_id, execution)
        services.database.put(conn, "creative_brief", brief.brief_id, brief)
        services.database.put(conn, "project", project_id, project.model_copy(update={"chat_sequence": seq}))
    definition = SurfaceDefinition.model_validate(
        {
            "title": "补充创作要求",
            "root_id": "root",
            "components": [
                {"id": "root", "type": "Column", "children": ["q1", "submit"]},
                {
                    "id": "q1",
                    "type": "TextField",
                    "label": "偏爱哪种光影风格？",
                    "bind": "/answers/question_1",
                    "required": True,
                    "multiline": True,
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
    )
    return Clarifications(services.projects, services.credits).open(execution, definition)
