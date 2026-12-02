import asyncio
import io
from collections.abc import AsyncIterator, Mapping

import pytest
from canvas.application.projects.service import Projects
from canvas.bootstrap.app import create_app
from canvas.domain.assets import AssetVersion
from canvas.domain.common import identity
from canvas.infrastructure.content.store import ContentStore
from canvas.infrastructure.persistence.database import Database
from canvas.runtime.coordinator import Coordinator
from fastapi.testclient import TestClient
from PIL import Image
from pleiad.models.openai.client import OpenAIModelClient
from pleiad.models.openai.request import OpenAIRequest
from pleiad.models.openai.response import (
    OpenAIStreamChoice,
    OpenAIStreamChunk,
    OpenAIStreamDelta,
    OpenAIUsage,
)


class ModelBoundary(OpenAIModelClient):
    def __init__(self, gate: asyncio.Event | None = None) -> None:
        self.binding_fingerprint = "deterministic-test-binding"
        self.image_input = "supported"
        self.provider = "fake"
        self.model = "fake-model"
        self.requests = []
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


@pytest.fixture(autouse=True)
def default_open_local_auth(monkeypatch):
    """Keep legacy non-auth suites focused on domain behavior; auth suite enables auth explicitly."""
    monkeypatch.setenv("CANVAS_AUTH_ENABLED", "false")


@pytest.fixture
def projects(tmp_path):
    database = Database(tmp_path / "product.sqlite3")
    database.initialize()
    return Projects(database, ContentStore(tmp_path / "content" / "sha256"))


@pytest.fixture
def client(tmp_path, projects):
    app = create_app(tmp_path, Coordinator(projects, None))
    with TestClient(app) as client:
        client.headers["x-canvas-csrf"] = client.get("/api/v1/session").json()["csrf_token"]
        yield client


def image_bytes(fmt="PNG", orientation=None):
    image = Image.new("RGB", (40, 20), "red")
    output = io.BytesIO()
    exif = image.getexif()
    if orientation is not None:
        exif[274] = orientation
    image.save(output, format=fmt, exif=exif)
    return output.getvalue()


def generated_image(projects, project_id, reference_id, execution_id="image-execution"):
    with projects.database.connect(write=True) as connection:
        reference = projects.version(connection, project_id, reference_id)
        version = AssetVersion(
            **{
                **reference.model_dump(),
                "asset_version_id": identity("av"),
                "parent_version_id": reference_id,
                "role": "generated",
                "provenance": {"execution_id": execution_id},
            }
        )
        projects.database.put(connection, "asset_version", version.asset_version_id, version)
    return version
