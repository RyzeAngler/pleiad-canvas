"""Integration tests for image uploads, EXIF normalization, annotations, selections, and ZIP exports."""

import io
import zipfile

import allure

from tests.conftest import seed_generated_asset
from tests.factories import (
    CreateExportFactory,
    CreateProjectFactory,
    SaveAnnotationsFactory,
    SelectAssetFactory,
    UpdateProjectFactory,
)
from tests.fixtures import invalid_bytes, jpeg_exif_bytes, png_bytes


@allure.feature("Assets & Exports")
@allure.story("Upload, EXIF Normalization & Content Isolation")
async def test_upload_exif_normalization_and_error_branches(api_client):
    proj_a = (
        await api_client.post("/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json"))
    ).json()["result"]["project_id"]
    proj_b = (
        await api_client.post("/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json"))
    ).json()["result"]["project_id"]

    # JPEG with EXIF orientation=6 (40x20 -> normalized 20x40 PNG)
    upload = await api_client.post(
        f"/api/v1/projects/{proj_a}/uploads",
        data={"command_id": "cmd_exif_1", "role": "reference", "reference_kind": "product"},
        files={"file": ("cup.jpg", jpeg_exif_bytes(40, 20, orientation=6), "image/jpeg")},
    )
    assert upload.status_code == 201
    version = upload.json()["result"]["asset_version"]
    assert (version["width"], version["height"]) == (20, 40)
    assert version["mime"] == "image/png"
    version_id = version["asset_version_id"]

    # Idempotent retry returns duplicate=True
    retry = await api_client.post(
        f"/api/v1/projects/{proj_a}/uploads",
        data={"command_id": "cmd_exif_1", "role": "reference", "reference_kind": "product"},
        files={"file": ("cup.jpg", jpeg_exif_bytes(40, 20, orientation=6), "image/jpeg")},
    )
    assert retry.status_code == 201
    assert retry.json()["duplicate"] is True

    # Content fetch (<= 3 SQL)
    content = (
        await api_client.get(f"/api/v1/projects/{proj_a}/asset-versions/{version_id}/content")
    ).assert_metrics(max_sql=3, max_ms=150)
    assert content.status_code == 200
    assert content.headers["content-type"] == "image/png"

    # Cross-project isolation -> 404
    cross = await api_client.get(f"/api/v1/projects/{proj_b}/asset-versions/{version_id}/content")
    assert cross.status_code == 404

    # Unsupported media type -> 415; corrupted image -> 415/422; missing project -> 404
    bad_mime = await api_client.post(
        f"/api/v1/projects/{proj_a}/uploads",
        data={"command_id": "cmd_bad_mime", "role": "reference"},
        files={"file": ("doc.txt", b"hello", "text/plain")},
    )
    assert bad_mime.status_code == 415

    bad_img = await api_client.post(
        f"/api/v1/projects/{proj_a}/uploads",
        data={"command_id": "cmd_bad_img", "role": "reference"},
        files={"file": ("corrupt.png", invalid_bytes(), "image/png")},
    )
    assert bad_img.status_code in {400, 415, 422}

    missing_proj = await api_client.post(
        "/api/v1/projects/project_missing_999/uploads",
        data={"command_id": "cmd_miss_proj", "role": "reference"},
        files={"file": ("cup.png", png_bytes(), "image/png")},
    )
    assert missing_proj.status_code == 404

    # Archived project rejects uploads with 409
    await api_client.patch(
        f"/api/v1/projects/{proj_b}",
        json=UpdateProjectFactory.build(expected_revision=1, archived=True).model_dump(mode="json"),
    )
    archived_up = await api_client.post(
        f"/api/v1/projects/{proj_b}/uploads",
        data={"command_id": "cmd_arch_up", "role": "reference"},
        files={"file": ("cup.png", png_bytes(), "image/png")},
    )
    assert archived_up.status_code == 409


@allure.feature("Assets & Exports")
@allure.story("Annotations, Selection & Verified ZIP Exports")
async def test_annotations_selection_and_export_archive(api_client):
    project_id = (
        await api_client.post("/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json"))
    ).json()["result"]["project_id"]

    generated = seed_generated_asset(api_client.app, project_id)
    version_id = generated.asset_version_id
    asset_id = generated.asset_id

    # Save annotations
    ann_cmd = SaveAnnotationsFactory.build(expected_revision=0)
    saved_ann = await api_client.post(
        f"/api/v1/projects/{project_id}/asset-versions/{version_id}/annotations",
        json=ann_cmd.model_dump(mode="json"),
    )
    assert saved_ann.status_code == 200
    assert saved_ann.json()["result"]["revision"] == 1

    # CAS conflict on stale revision
    stale_ann = await api_client.post(
        f"/api/v1/projects/{project_id}/asset-versions/{version_id}/annotations",
        json=SaveAnnotationsFactory.build(expected_revision=0).model_dump(mode="json"),
    )
    assert stale_ann.status_code == 409

    # Out-of-bounds rectangle -> 422
    oob_ann = ann_cmd.model_dump(mode="json")
    oob_ann["command_id"] = "cmd_ann_oob"
    oob_ann["expected_revision"] = 1
    oob_ann["notes"] = [
        {"note_id": "n1", "kind": "rectangle", "x": 0.8, "y": 0.8, "width": 0.5, "height": 0.5, "text": "x"}
    ]
    assert (
        await api_client.post(
            f"/api/v1/projects/{project_id}/asset-versions/{version_id}/annotations", json=oob_ann
        )
    ).status_code == 422

    # Asset selection CAS
    sel_cmd = SelectAssetFactory.build(expected_revision=0, asset_version_id=version_id)
    selected = await api_client.put(
        f"/api/v1/projects/{project_id}/assets/{asset_id}/selection",
        json=sel_cmd.model_dump(mode="json"),
    )
    assert selected.status_code == 200
    assert selected.json()["result"]["revision"] == 1

    stale_sel = await api_client.put(
        f"/api/v1/projects/{project_id}/assets/{asset_id}/selection",
        json=SelectAssetFactory.build(expected_revision=0, asset_version_id=version_id).model_dump(
            mode="json"
        ),
    )
    assert stale_sel.status_code == 409

    # Export ZIP creation & download (<= 3 SQL)
    exp_cmd = CreateExportFactory.build(asset_version_ids=[version_id])
    exported = await api_client.post(
        f"/api/v1/projects/{project_id}/exports", json=exp_cmd.model_dump(mode="json")
    )
    assert exported.status_code == 201
    export_id = exported.json()["result"]["export_id"]

    archive = (
        await api_client.get(f"/api/v1/projects/{project_id}/exports/{export_id}/content")
    ).assert_metrics(max_sql=3, max_ms=200)
    assert archive.status_code == 200
    assert archive.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(archive.content)) as zf:
        names = zf.namelist()
        assert any(name.endswith(".png") for name in names)
        assert "manifest.json" in names

    # Empty export -> 422; missing version -> 404
    assert (
        await api_client.post(
            f"/api/v1/projects/{project_id}/exports",
            json={"command_id": "cmd_empty_exp", "asset_version_ids": []},
        )
    ).status_code == 422
    assert (
        await api_client.post(
            f"/api/v1/projects/{project_id}/exports",
            json=CreateExportFactory.build(asset_version_ids=["av_missing_404"]).model_dump(mode="json"),
        )
    ).status_code == 404
