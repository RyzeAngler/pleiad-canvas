import io
import json
import threading
from concurrent.futures import ThreadPoolExecutor
from zipfile import ZipFile

import pytest
from canvas.application.assets.service import Assets
from canvas.contracts.http.commands import CreateExport, CreateProject, SaveAnnotations, SelectAsset
from canvas.domain.assets import ImageNote
from canvas.domain.errors import CanvasError
from pydantic import ValidationError

from tests.conftest import generated_image, image_bytes


def uploaded(projects, key="cup"):
    project_id = projects.create(CreateProject(command_id=f"create-{key}", title=key)).result["project_id"]
    prepared = projects.content.prepare(image_bytes(), "image/png")
    result = projects.upload(project_id, f"upload-{key}", prepared).result
    return project_id, result["asset_version"]


@pytest.mark.parametrize("role", ["reference", "normalized_reference"])
def test_uploaded_inputs_cannot_be_annotated_or_selected_as_work(projects, role):
    project_id, _ = uploaded(projects)
    snapshot = projects.snapshot(project_id)
    version = next(v for v in snapshot.asset_versions if v.role == role)
    before_bytes = projects.content.read(version)
    assets = Assets(projects)
    with pytest.raises(CanvasError, match="参考图") as error:
        assets.annotate(
            project_id,
            version.asset_version_id,
            SaveAnnotations(command_id="reference-note", expected_revision=0, notes=[]),
        )
    assert error.value.code == "state_conflict"
    with pytest.raises(CanvasError, match="参考图"):
        assets.select(
            project_id,
            version.asset_id,
            SelectAsset(
                command_id="reference-select", expected_revision=0, asset_version_id=version.asset_version_id
            ),
        )
    after = projects.snapshot(project_id)
    assert after.event_sequence == snapshot.event_sequence
    assert after.annotation_sets == after.selections == []
    assert projects.content.read(version) == before_bytes


def test_annotation_draft_is_version_bound_and_retries_do_not_overwrite(projects):
    project_id, version = uploaded(projects)
    version = generated_image(projects, project_id, version["asset_version_id"]).model_dump(mode="json")
    assets = Assets(projects)
    command = SaveAnnotations(
        command_id="notes",
        expected_revision=0,
        notes=[
            ImageNote(
                note_id="region",
                kind="rectangle",
                x=0.1,
                y=0.2,
                width=0.4,
                height=0.5,
                text="Remove the leaf",
            )
        ],
    )
    receipt = assets.annotate(project_id, version["asset_version_id"], command)
    assert assets.annotate(project_id, version["asset_version_id"], command).duplicate is True
    snapshot = projects.snapshot(project_id)
    assert len(snapshot.annotation_sets) == 1
    saved = snapshot.annotation_sets[0]
    assert saved.asset_version_id == version["asset_version_id"]
    assert (saved.notes[0].x, saved.notes[0].width, saved.revision) == (0.1, 0.4, 1)
    assert snapshot.event_sequence == receipt.event_sequence
    with pytest.raises(CanvasError, match="内容已更新"):
        assets.annotate(
            project_id, version["asset_version_id"], command.model_copy(update={"command_id": "stale"})
        )
    assert projects.snapshot(project_id).event_sequence == receipt.event_sequence
    cleared = assets.annotate(
        project_id,
        version["asset_version_id"],
        SaveAnnotations(command_id="clear-notes", expected_revision=1, notes=[]),
    )
    assert cleared.result["notes"] == []
    assert projects.snapshot(project_id).annotation_sets[0].revision == 2


@pytest.mark.parametrize(
    "changes",
    [
        {"kind": "point", "width": 0.1},
        {"kind": "rectangle"},
        {"kind": "rectangle", "width": 0.2, "height": 0.3, "x": 0.9},
        {"x": float("nan")},
        {"x": -0.001},
        {"text": " "},
    ],
)
def test_invalid_annotation_regions_are_rejected(changes):
    with pytest.raises(ValidationError):
        ImageNote.model_validate({"note_id": "a", "kind": "point", "x": 0, "y": 1, "text": "Keep", **changes})


def test_annotation_identity_and_project_ownership_are_checked(projects):
    project_id, version = uploaded(projects)
    other_id, other = uploaded(projects, "other")
    note = ImageNote(note_id="a", kind="point", x=1, y=0, text="Keep this corner")
    with pytest.raises(ValidationError, match="unique"):
        SaveAnnotations(command_id="duplicate", expected_revision=0, notes=[note, note])
    with pytest.raises(CanvasError) as error:
        Assets(projects).annotate(
            project_id,
            other["asset_version_id"],
            SaveAnnotations(command_id="cross-project", expected_revision=0, notes=[note]),
        )
    assert error.value.status == 404
    assert projects.snapshot(other_id).annotation_sets == []
    assert projects.snapshot(project_id).annotation_sets == []
    assert version["asset_version_id"] != other["asset_version_id"]


def test_selection_checks_asset_identity_and_preserves_cas(projects):
    project_id, version = uploaded(projects)
    version = generated_image(projects, project_id, version["asset_version_id"]).model_dump(mode="json")
    assets = Assets(projects)
    select = SelectAsset(
        command_id="select", expected_revision=0, asset_version_id=version["asset_version_id"]
    )
    accepted = assets.select(project_id, version["asset_id"], select)
    assert assets.select(project_id, version["asset_id"], select).duplicate is True
    assert projects.snapshot(project_id).selections[0].asset_version_id == version["asset_version_id"]
    with pytest.raises(CanvasError) as error:
        assets.select(project_id, "another-asset", select.model_copy(update={"command_id": "wrong-asset"}))
    assert error.value.status == 404
    with pytest.raises(CanvasError) as error:
        assets.select(
            project_id, version["asset_id"], select.model_copy(update={"command_id": "stale-select"})
        )
    assert error.value.code == "revision_conflict"
    assert projects.snapshot(project_id).event_sequence == accepted.event_sequence


def test_export_freezes_exact_verified_bytes_and_manifest(projects):
    project_id, version = uploaded(projects)
    assets = Assets(projects)
    command = CreateExport(command_id="export", asset_version_ids=[version["asset_version_id"]])
    receipt = assets.export(project_id, command)
    assert assets.export(project_id, command).duplicate is True
    data = assets.archive(project_id, receipt.result["export_id"])
    with ZipFile(io.BytesIO(data)) as archive:
        assert sorted(archive.namelist()) == [f"images/{version['asset_version_id']}.png", "manifest.json"]
        manifest = json.loads(archive.read("manifest.json"))
        assert manifest["project_id"] == project_id
        assert manifest["asset_versions"] == [version]
        assert manifest["product_revision"] is None
        image = archive.read(f"images/{version['asset_version_id']}.png")
        assert image.startswith(b"\x89PNG")
        assert len(image) > 40
    with projects.database.connect() as connection:
        assert (
            connection.execute("SELECT COUNT(*) FROM records WHERE kind='export_archive'").fetchone()[0] == 1
        )
    assert projects.snapshot(project_id).event_sequence == receipt.event_sequence


def test_export_rejects_foreign_versions_and_corrupt_archives(projects):
    project_id, version = uploaded(projects)
    other_id, other = uploaded(projects, "other")
    assets = Assets(projects)
    with pytest.raises(CanvasError) as error:
        assets.export(
            project_id, CreateExport(command_id="foreign", asset_version_ids=[other["asset_version_id"]])
        )
    assert error.value.status == 404
    receipt = assets.export(
        project_id, CreateExport(command_id="export", asset_version_ids=[version["asset_version_id"]])
    )
    with pytest.raises(CanvasError) as error:
        assets.archive(other_id, receipt.result["export_id"])
    assert error.value.status == 404
    digest = receipt.result["content_hash"]
    (projects.content.root / digest[:2] / digest).write_bytes(b"broken")
    with pytest.raises(CanvasError) as error:
        assets.archive(project_id, receipt.result["export_id"])
    assert error.value.code == "content_unavailable"


def test_export_compression_releases_database_before_reading_images(projects, monkeypatch):
    project_id, version = uploaded(projects)
    entered = threading.Event()
    release = threading.Event()
    original_read = projects.content.read

    def read(version):
        entered.set()
        assert release.wait(timeout=5)
        return original_read(version)

    monkeypatch.setattr(projects.content, "read", read)
    with ThreadPoolExecutor(max_workers=2) as workers:
        exported = workers.submit(
            Assets(projects).export,
            project_id,
            CreateExport(command_id="export", asset_version_ids=[version["asset_version_id"]]),
        )
        assert entered.wait(timeout=3)
        other = workers.submit(projects.create, CreateProject(command_id="parallel", title="Another product"))
        try:
            receipt = other.result(timeout=3)
            assert receipt.result["title"] == "Another product"
            assert not exported.done()
        finally:
            release.set()
        assert exported.result(timeout=3).result["export_id"].startswith("export_")


def test_export_size_limit_is_checked_before_read_and_commit(projects):
    project_id, version = uploaded(projects)
    digest = version["content_hash"]
    path = projects.content.root / digest[:2] / digest
    with path.open("r+b") as stream:
        stream.truncate(256 * 1024 * 1024 + 1)
    before = projects.snapshot(project_id).event_sequence
    with pytest.raises(CanvasError) as error:
        Assets(projects).export(
            project_id, CreateExport(command_id="oversized", asset_version_ids=[version["asset_version_id"]])
        )
    assert error.value.code == "export_too_large"
    assert projects.snapshot(project_id).event_sequence == before


def test_asset_workflow_http_entrypoints_persist_notes_selection_and_download(client):
    project_id = client.post("/api/v1/projects", json={"command_id": "create", "title": "Cup"}).json()[
        "result"
    ]["project_id"]
    result = client.post(
        f"/api/v1/projects/{project_id}/uploads",
        data={"command_id": "upload", "role": "reference"},
        files={"file": ("cup.png", image_bytes(), "image/png")},
    ).json()["result"]["asset_version"]
    result = generated_image(
        client.app.state.owner.projects, project_id, result["asset_version_id"]
    ).model_dump(mode="json")
    version_id = result["asset_version_id"]
    response = client.post(
        f"/api/v1/projects/{project_id}/asset-versions/{version_id}/annotations",
        json={
            "command_id": "notes",
            "expected_revision": 0,
            "notes": [{"note_id": "point", "kind": "point", "x": 0.5, "y": 0.3, "text": "Keep the logo"}],
        },
    )
    assert response.status_code == 200
    response = client.put(
        f"/api/v1/projects/{project_id}/assets/{result['asset_id']}/selection",
        json={
            "command_id": "select",
            "expected_revision": 0,
            "asset_version_id": version_id,
        },
    )
    assert response.status_code == 200
    snapshot = client.get(f"/api/v1/projects/{project_id}/snapshot").json()
    assert snapshot["annotation_sets"][0]["notes"][0]["text"] == "Keep the logo"
    assert snapshot["selections"][0]["asset_version_id"] == version_id
    response = client.post(
        f"/api/v1/projects/{project_id}/exports",
        json={
            "command_id": "export",
            "asset_version_ids": [version_id],
        },
    )
    assert response.status_code == 201
    download = client.get(response.json()["result"]["download_url"])
    assert download.status_code == 200
    assert download.headers["content-type"] == "application/zip"
    assert download.content.startswith(b"PK")
