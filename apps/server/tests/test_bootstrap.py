from pathlib import Path

import pytest
from canvas.bootstrap import settings as settings_module
from canvas.bootstrap.app import create_app
from canvas.bootstrap.settings import Settings
from canvas.runtime.coordinator import Coordinator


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
