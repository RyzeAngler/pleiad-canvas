from fastapi import APIRouter, Request
from fastapi.responses import Response

from canvas.api.auth import is_guest_request, mask_model_snapshot
from canvas.application.model_settings.service import ModelManagement
from canvas.contracts.http.commands import Command
from canvas.contracts.http.model_settings import (
    ActivateModels,
    DeactivateModel,
    ModelApiTypes,
    ModelReceipt,
    ModelSettingsSnapshot,
    ModelTestSnapshot,
    SaveModel,
    TestModel,
)
from canvas.domain.common import Identifier
from canvas.domain.model_settings import ModelRole


def model_router(service: ModelManagement) -> APIRouter:
    """Create same-origin management endpoints using the application's security boundary.

    Args:
        service: Workspace-owned versioned model service and test scheduler.

    Returns:
        Routes mounted under /api/v1/admin with no project event side effects.
    """
    router = APIRouter(prefix="/api/v1/admin")

    @router.get("/model-api-types", response_model=ModelApiTypes)
    def api_types() -> ModelApiTypes:
        """List only adapters and exact parameters implemented by this build."""
        return ModelApiTypes.model_validate(
            {
                "items": [
                    {
                        "api_type": "volcengine_chat",
                        "label": "火山方舟 · 豆包",
                        "roles": ["text", "vision"],
                        "parameters": ["max_output_tokens"],
                        "operations": ["chat/completions"],
                    },
                    {
                        "api_type": "volcengine_images",
                        "label": "火山方舟 · Seedream",
                        "roles": ["image"],
                        "parameters": ["size", "watermark", "max_images_per_execution"],
                        "operations": ["images/generations"],
                    },
                    {
                        "api_type": "openai_chat_completions",
                        "label": "OpenAI 兼容",
                        "roles": ["text", "vision"],
                        "parameters": ["max_output_tokens"],
                        "operations": ["chat/completions"],
                    },
                    {
                        "api_type": "openai_images",
                        "label": "OpenAI 兼容",
                        "roles": ["image"],
                        "parameters": ["size", "quality", "max_images_per_execution"],
                        "operations": ["images/generations", "images/edits"],
                    },
                ],
                "fixture_url": "/api/v1/admin/model-test-fixture",
            }
        )

    @router.get("/models", response_model=ModelSettingsSnapshot, response_model_exclude_unset=True)
    def models(request: Request) -> ModelSettingsSnapshot:
        """Read all roles and their tests in a consistent management snapshot."""
        snapshot = service.snapshot()
        return mask_model_snapshot(snapshot) if is_guest_request(request) else snapshot

    @router.get("/models/{role}", response_model=ModelSettingsSnapshot, response_model_exclude_unset=True)
    def model(role: ModelRole, request: Request) -> ModelSettingsSnapshot:
        """Read one role without exposing credential values or references."""
        snapshot = service.snapshot(role)
        return mask_model_snapshot(snapshot) if is_guest_request(request) else snapshot

    @router.get("/model-commands/{command_id}")
    def receipt(command_id: Identifier) -> ModelReceipt:
        """Recover an exact management acknowledgement after a transport interruption."""
        return service.receipt(command_id)

    @router.post("/models/{role}/drafts", responses={201: {"model": ModelReceipt}})
    def save(role: ModelRole, command: SaveModel, response: Response) -> ModelReceipt:
        """Save a complete versioned draft under its role revision."""
        receipt = service.save(role, command)
        response.status_code = 201 if receipt.result["configuration_created"] else 200
        return receipt

    @router.post("/models/{role}/tests", status_code=202)
    def test(role: ModelRole, command: TestModel) -> ModelReceipt:
        """Authorize and queue a bounded real model test exactly once."""
        return service.test(role, command)

    @router.get("/model-tests/{test_id}", response_model=ModelTestSnapshot, response_model_exclude_unset=True)
    def model_test(test_id: Identifier) -> ModelTestSnapshot:
        """Recover an existing test with a consistent management sequence."""
        return service.test_projection(test_id)

    @router.post("/model-tests/{test_id}/preview-retrievals", status_code=202)
    def retry_preview(test_id: Identifier, command: Command) -> ModelReceipt:
        """Retry reading an accepted original result without another image generation call."""
        return service.retry_preview(test_id, command)

    @router.post("/model-activations")
    def activate(command: ActivateModels) -> ModelReceipt:
        """Atomically activate the complete set of supplied tested roles."""
        return service.activate(command)

    @router.post("/models/{role}/deactivations")
    def deactivate(role: ModelRole, command: DeactivateModel) -> ModelReceipt:
        """Stop new work through a role while keeping historical bindings available."""
        return service.deactivate(role, command)

    @router.get(
        "/model-test-fixture",
        response_class=Response,
        responses={200: {"content": {"image/png": {"schema": {"type": "string", "format": "binary"}}}}},
    )
    def fixture() -> Response:
        """Display the exact fixed image used for look-and-edit provider tests."""
        return Response(service.fixture(), media_type="image/png")

    @router.get(
        "/model-tests/{test_id}/previews/{preview_id}",
        response_class=Response,
        responses={200: {"content": {"image/png": {"schema": {"type": "string", "format": "binary"}}}}},
    )
    def preview(test_id: Identifier, preview_id: str) -> Response:
        """Read only verified preview content belonging to the specified management test."""
        return Response(service.preview(test_id, preview_id), media_type="image/png")

    return router
