"""Application factory: configure dependencies, transport and owned runtime lifecycle."""

import secrets
from pathlib import Path

from fastapi import FastAPI

from app.agents.runtime.coordinator import Coordinator
from app.core.config import Settings
from app.core.container import Services
from app.core.error_schemas import ErrorResponse
from app.core.frontend import FrontendFiles
from app.core.frontend_router import frontend_router
from app.core.security import install_security
from app.domains.assets.router import assets_router
from app.domains.conversations.a2ui_router import a2ui_router
from app.domains.conversations.executions_router import executions_router
from app.domains.conversations.router import conversations_router
from app.domains.deliveries.router import deliveries_router
from app.domains.events.router import event_router
from app.domains.model_settings.router import model_router
from app.domains.projects.router import projects_router
from app.domains.system.auth import AuthService, allowed_hosts_from_env
from app.domains.system.router import system_router


def create_app(workspace: Path | None = None, coordinator: Coordinator | None = None) -> FastAPI:
    """Compose the same-origin app with an owned workspace and optional test SDK binding."""
    services = Services.create(Settings.load(workspace), coordinator)
    token = secrets.token_urlsafe(32)
    postgres = services.settings.postgres is not None
    auth = AuthService.from_env(
        services.settings.workspace, services.credits, require_session_secret=postgres
    )
    allowed_hosts = allowed_hosts_from_env()
    app = FastAPI(
        title="Pleiad Canvas",
        version="0.1.0",
        lifespan=services.lifespan,
        responses={
            status: {"model": ErrorResponse}
            for status in (400, 401, 402, 403, 404, 409, 413, 415, 422, 429, 503)
        },
    )
    app.state.services = services
    app.state.auth = auth

    def ready() -> bool:
        return services.lock.ready

    ownership_ready = ready if postgres else None
    install_security(app, token, auth, allowed_hosts, ready=ownership_ready)
    app.include_router(system_router(services.projects, services.management, token, auth, services.credits))
    app.include_router(model_router(services.management))
    app.include_router(event_router(services.projects, services.management, ready=ownership_ready))
    app.include_router(projects_router(services.projects))
    app.include_router(
        conversations_router(
            services.projects,
            services.model_binding if coordinator is None else None,
            services.image_binding if coordinator is None else None,
            services.vision_binding if coordinator is None else None,
        )
    )
    app.include_router(
        a2ui_router(
            services.projects,
            services.model_binding if coordinator is None else None,
            services.image_binding if coordinator is None else None,
            services.vision_binding if coordinator is None else None,
            credits=services.credits,
        )
    )
    app.include_router(executions_router(services.model_binding if coordinator is None else None))
    app.include_router(assets_router(services.projects, services.assets))
    app.include_router(deliveries_router(services.deliveries))
    app.include_router(frontend_router(FrontendFiles(services.settings.web_dist)))
    return app
