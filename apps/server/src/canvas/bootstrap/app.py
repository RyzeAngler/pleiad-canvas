"""Application factory: configure dependencies, transport and owned runtime lifecycle."""

import secrets
from pathlib import Path

from fastapi import FastAPI

from canvas.api.auth import AuthService, allowed_hosts_from_env
from canvas.api.routes.a2ui import a2ui_router
from canvas.api.routes.assets import assets_router
from canvas.api.routes.conversations import conversations_router
from canvas.api.routes.deliveries import deliveries_router
from canvas.api.routes.events import event_router
from canvas.api.routes.executions import executions_router
from canvas.api.routes.frontend import frontend_router
from canvas.api.routes.model_settings import model_router
from canvas.api.routes.projects import projects_router
from canvas.api.routes.system import system_router
from canvas.api.security import install_security
from canvas.bootstrap.container import Services
from canvas.bootstrap.settings import Settings
from canvas.contracts.http.errors import ErrorResponse
from canvas.infrastructure.content.frontend import FrontendFiles
from canvas.runtime.coordinator import Coordinator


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
