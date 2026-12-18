"""Integration tests for project CRUD, CAS, setup, product revisions, and SQL bounds."""

import allure

from tests.factories import (
    CreateProjectFactory,
    ReviseProductFactory,
    SaveProjectSetupFactory,
    UpdateProjectFactory,
)
from tests.fixtures import png_bytes


@allure.feature("Projects")
@allure.story("Project Lifecycle, Idempotency & CAS")
async def test_project_crud_idempotency_cas_and_validation(api_client):
    # Empty project list
    empty_list = (await api_client.get("/api/v1/projects")).assert_metrics(max_sql=5, max_ms=150)
    assert empty_list.status_code == 200
    assert empty_list.json() == {"items": [], "next_cursor": None}

    # Create project
    cmd = CreateProjectFactory.build()
    created = await api_client.post("/api/v1/projects", json=cmd.model_dump(mode="json"))
    assert created.status_code == 201
    project_id = created.json()["result"]["project_id"]

    # Idempotent replay
    replayed = await api_client.post("/api/v1/projects", json=cmd.model_dump(mode="json"))
    assert replayed.status_code == 201
    assert replayed.json()["duplicate"] is True
    assert replayed.json()["result"] == created.json()["result"]

    # Command identity conflict (same command_id, different payload)
    conflict = await api_client.post(
        "/api/v1/projects",
        json={"command_id": cmd.command_id, "title": "冲突的新标题"},
    )
    assert conflict.status_code == 409
    assert conflict.json()["error"]["code"] == "command_conflict"

    # Command receipt lookup (detail <= 3 SQL)
    receipt = (await api_client.get(f"/api/v1/commands/{cmd.command_id}")).assert_metrics(
        max_sql=3, max_ms=150
    )
    assert receipt.status_code == 200
    assert receipt.json()["result"]["project_id"] == project_id

    missing_receipt = await api_client.get("/api/v1/commands/cmd_missing_999")
    assert missing_receipt.status_code == 404

    # 422 validation on blank title
    invalid_create = await api_client.post(
        "/api/v1/projects", json={"command_id": "cmd_blank_title", "title": "   "}
    )
    assert invalid_create.status_code == 422
    assert invalid_create.json()["error"]["code"] == "invalid_request"

    # Update project & optimistic CAS check
    upd = UpdateProjectFactory.build(expected_revision=1, archived=False)
    updated = await api_client.patch(f"/api/v1/projects/{project_id}", json=upd.model_dump(mode="json"))
    assert updated.status_code == 200
    assert updated.json()["result"]["revision"] == 2

    stale = await api_client.patch(
        f"/api/v1/projects/{project_id}",
        json=UpdateProjectFactory.build(expected_revision=1, archived=False).model_dump(mode="json"),
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "revision_conflict"

    missing_patch = await api_client.patch(
        "/api/v1/projects/project_missing_404",
        json=UpdateProjectFactory.build(expected_revision=1).model_dump(mode="json"),
    )
    assert missing_patch.status_code == 404


@allure.feature("Projects")
@allure.story("Cursor Pagination & N+1 Prevention")
async def test_project_list_pagination_and_no_n_plus_one(api_client):
    # Single project baseline SQL count
    await api_client.post(
        "/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json")
    )
    one_page = (await api_client.get("/api/v1/projects?limit=10")).assert_metrics(max_sql=5, max_ms=150)
    baseline_sql = one_page.sql_count

    # Create 24 more projects (total 25)
    for _ in range(24):
        resp = await api_client.post(
            "/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json")
        )
        assert resp.status_code == 201

    page1 = (await api_client.get("/api/v1/projects?limit=10")).assert_metrics(max_sql=5, max_ms=200)
    assert page1.status_code == 200
    assert len(page1.json()["items"]) == 10
    assert page1.json()["next_cursor"] is not None
    # Constant SQL count regardless of project count
    assert page1.sql_count == baseline_sql

    page2 = (
        await api_client.get(f"/api/v1/projects?limit=10&cursor={page1.json()['next_cursor']}")
    ).assert_metrics(max_sql=5, max_ms=200)
    assert len(page2.json()["items"]) == 10
    assert page2.sql_count == baseline_sql

    # Invalid cursor & out-of-range limit
    assert (await api_client.get("/api/v1/projects?cursor=invalid-cursor")).status_code == 400
    assert (await api_client.get("/api/v1/projects?limit=0")).status_code == 422
    assert (await api_client.get("/api/v1/projects?limit=201")).status_code == 422


@allure.feature("Projects")
@allure.story("Snapshot O(1) SQL Bounds, Product Revisions & Setup")
async def test_snapshot_revisions_and_project_setup(api_client):
    project_id = (
        await api_client.post("/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json"))
    ).json()["result"]["project_id"]

    # Missing snapshot -> 404
    assert (await api_client.get("/api/v1/projects/project_missing/snapshot")).status_code == 404

    # Baseline snapshot SQL count with 0 records
    snap_empty = (await api_client.get(f"/api/v1/projects/{project_id}/snapshot")).assert_metrics(
        max_sql=12, max_ms=200
    )
    baseline_snap_sql = snap_empty.sql_count

    # Upload an image and bind it in ProjectSetup
    upload = await api_client.post(
        f"/api/v1/projects/{project_id}/uploads",
        data={"command_id": "cmd_up_setup", "role": "reference", "reference_kind": "product"},
        files={"file": ("cup.png", png_bytes(256, 256), "image/png")},
    )
    assert upload.status_code == 201
    version_id = upload.json()["result"]["asset_version"]["asset_version_id"]

    setup_cmd = SaveProjectSetupFactory.build(expected_revision=0, product_reference_ids=[version_id])
    saved_setup = await api_client.put(
        f"/api/v1/projects/{project_id}/setup", json=setup_cmd.model_dump(mode="json")
    )
    assert saved_setup.status_code == 200
    assert saved_setup.json()["result"]["revision"] == 1

    # Stale setup revision -> 409
    stale_setup = await api_client.put(
        f"/api/v1/projects/{project_id}/setup",
        json=SaveProjectSetupFactory.build(expected_revision=0).model_dump(mode="json"),
    )
    assert stale_setup.status_code == 409

    # Duplicate channels -> 422
    bad_setup = setup_cmd.model_dump(mode="json")
    bad_setup["command_id"] = "cmd_bad_setup"
    bad_setup["expected_revision"] = 1
    bad_setup["default_channels"] = ["taobao", "taobao"]
    assert (await api_client.put(f"/api/v1/projects/{project_id}/setup", json=bad_setup)).status_code == 422

    # Product revision CAS
    rev_cmd = ReviseProductFactory.build(expected_revision=1, references=[version_id])
    revised = await api_client.post(
        f"/api/v1/projects/{project_id}/product-revisions", json=rev_cmd.model_dump(mode="json")
    )
    assert revised.status_code == 201

    stale_rev = await api_client.post(
        f"/api/v1/projects/{project_id}/product-revisions",
        json=ReviseProductFactory.build(expected_revision=1).model_dump(mode="json"),
    )
    assert stale_rev.status_code == 409

    # Add multiple messages & check snapshot SQL count stays strictly O(1)
    for idx in range(15):
        resp = await api_client.post(
            f"/api/v1/projects/{project_id}/messages",
            json={
                "command_id": f"cmd_snap_msg_{idx}",
                "text": f"测试消息 {idx}",
                "attachment_version_ids": [],
            },
        )
        assert resp.status_code == 202

    snap_full = (await api_client.get(f"/api/v1/projects/{project_id}/snapshot")).assert_metrics(
        max_sql=12, max_ms=250
    )
    assert snap_full.status_code == 200
    assert snap_full.sql_count == baseline_snap_sql
    assert snap_full.json()["project_setup"]["product_reference_ids"] == [version_id]
    user_messages = [m for m in snap_full.json()["messages"] if m["role"] == "user"]
    assert len(user_messages) == 15

    # Archiving while executions are active is rejected with 409 state_conflict
    busy_archive = await api_client.patch(
        f"/api/v1/projects/{project_id}",
        json=UpdateProjectFactory.build(expected_revision=2, archived=True).model_dump(mode="json"),
    )
    assert busy_archive.status_code == 409
    assert busy_archive.json()["error"]["code"] == "state_conflict"

    # Archive an idle project -> subsequent setup write rejected with 409 state_conflict
    idle_id = (
        await api_client.post("/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json"))
    ).json()["result"]["project_id"]
    archived = await api_client.patch(
        f"/api/v1/projects/{idle_id}",
        json=UpdateProjectFactory.build(expected_revision=1, archived=True).model_dump(mode="json"),
    )
    assert archived.status_code == 200
    archived_setup = await api_client.put(
        f"/api/v1/projects/{idle_id}/setup",
        json=SaveProjectSetupFactory.build(expected_revision=0).model_dump(mode="json"),
    )
    assert archived_setup.status_code == 409
    assert archived_setup.json()["error"]["code"] == "state_conflict"
