import json

import pytest
from canvas.application.creative.service import CreativeService
from canvas.application.projects.service import Projects
from canvas.contracts.http.commands import CreateProject, SaveProjectSetup, SendMessage
from canvas.contracts.tools.creative import SaveBrief
from canvas.domain.assets import ReferenceKind
from canvas.domain.creative import CreativeBrief, UserDecisionSource
from canvas.domain.errors import CanvasError
from canvas.domain.projects import TurnOverrides
from canvas.runtime.coordinator import Coordinator
from canvas.streaming.cursor import ProjectCursor
from canvas.streaming.projects import ProjectStream
from fastapi.testclient import TestClient
from pleiad.messages.images import ImageBlock
from pleiad.messages.message import TextBlock

from tests.conftest import image_bytes


def create_project(projects: Projects, command_id: str = "create") -> str:
    return str(projects.create(CreateProject(command_id=command_id, title="茶具")).result["project_id"])


def upload_reference(projects: Projects, project_id: str, kind: ReferenceKind) -> str:
    prepared = projects.content.prepare(image_bytes(), "image/png")
    projects.upload(project_id, f"{project_id}-{kind}", prepared, kind)
    return projects.snapshot(project_id).asset_versions[-1].asset_version_id


def test_setup_http_save_cas_replay_and_role_sse(client: TestClient, projects: Projects) -> None:
    project_id = create_project(projects)
    url = f"/api/v1/projects/{project_id}"
    upload = client.post(
        f"{url}/uploads",
        data={"command_id": "typed-upload", "role": "reference", "reference_kind": "product"},
        files={"file": ("cup.jpg", image_bytes("JPEG", orientation=6), "image/jpeg")},
    )
    assert upload.status_code == 201
    version = upload.json()["result"]["asset_version"]
    assert version["reference_kind"] == "product"
    assert (version["width"], version["height"]) == (20, 40)
    assert [asset["reference_kind"] for asset in client.get(f"{url}/snapshot").json()["asset_versions"]] == [
        "product",
        "product",
    ]

    command = {
        "command_id": "set",
        "expected_revision": 0,
        "product_reference_ids": [version["asset_version_id"]],
    }
    saved = client.put(f"{url}/setup", json=command).json()
    assert saved["result"]["revision"] == 1
    assert saved["result"]["default_person_mode"] == "none"
    assert set(saved["result"]["sources"]) == {"product_reference_ids"}
    replay = client.put(f"{url}/setup", json=command).json()
    assert replay == {**saved, "duplicate": True}
    stale = client.put(f"{url}/setup", json={**command, "command_id": "stale"})
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "revision_conflict"
    assert client.get(f"{url}/snapshot").json()["project_setup"] == saved["result"]

    coordinator = Coordinator(projects, None)
    stream = ProjectStream(
        projects.database, coordinator.sessions, coordinator.task_records, ProjectCursor(project_id)
    )
    events = projects.database.events(saved["event_sequence"] - 1, project_id)
    assert events is not None and len(events) == 1
    change = stream.product_event(events[0])
    assert change.entity_kind == "project_setup"
    assert change.entity.model_dump(mode="json") == saved["result"]


@pytest.mark.parametrize("invalid", ["wrong_role", "wrong_project", "unavailable"])
def test_setup_rejects_invalid_references(projects: Projects, invalid: str) -> None:
    project_id = create_project(projects)
    if invalid == "wrong_project":
        version_id = upload_reference(projects, create_project(projects, "other"), "product")
    else:
        version_id = upload_reference(projects, project_id, "style" if invalid == "wrong_role" else "product")
    if invalid == "unavailable":
        with projects.database.connect(write=True) as connection:
            version = projects.version(connection, project_id, version_id)
            projects.database.put(
                connection,
                "asset_version",
                version_id,
                version.model_copy(update={"availability": "unavailable"}),
            )
    with pytest.raises(CanvasError) as error:
        projects.save_setup(
            project_id,
            SaveProjectSetup(command_id="invalid", expected_revision=0, product_reference_ids=[version_id]),
        )
    expected = "resource_not_found" if invalid == "wrong_project" else "invalid_reference"
    assert error.value.code == expected
    assert projects.snapshot(project_id).project_setup is None


def test_execution_freezes_setup_roles_and_override_provenance(projects: Projects) -> None:
    project_id = create_project(projects)
    product = upload_reference(projects, project_id, "product")
    person = upload_reference(projects, project_id, "person")
    style = upload_reference(projects, project_id, "style")
    setup = projects.save_setup(
        project_id,
        SaveProjectSetup(
            command_id="setup",
            expected_revision=0,
            product_reference_ids=[product],
            person_reference_ids=[person],
            style_reference_ids=[style],
            default_person_mode="body_without_face",
            default_channels=["ecommerce_main"],
            product_notes="标签标注容量 500 mL",
        ),
    )
    accepted = projects.send(
        project_id,
        SendMessage(
            command_id="send",
            text="做一张封面",
            attachment_version_ids=[product],
            turn_overrides=TurnOverrides(
                channels=["xiaohongshu"],
                person_mode="none",
                aspect_ratio="3:4",
                text_overlay_preference="clean_no_text",
            ),
        ),
    )
    projects.save_setup(
        project_id,
        SaveProjectSetup(command_id="update", expected_revision=1, product_notes="标签标注容量 600 mL"),
    )
    snapshot = projects.snapshot(project_id)
    assert snapshot.project_setup is not None and snapshot.project_setup.revision == 2
    inputs = snapshot.executions[0].input_snapshot
    assert inputs["project_setup"] == setup.result
    assert inputs["creative_intent"]["person_mode"] == "none"
    assert inputs["creative_intent"]["channels"] == ["xiaohongshu"]
    assert inputs["creative_intent"]["aspect_ratio"] == "3:4"
    assert inputs["creative_intent"]["text_overlay_preference"] == "clean_no_text"
    assert inputs["creative_intent"]["product_notes"] == "标签标注容量 500 mL"
    person_source = inputs["creative_intent_sources"]["person_mode"]
    assert person_source["kind"] == "turn_override"
    assert person_source["message_id"] == accepted.result["message_id"]
    assert inputs["creative_intent_sources"]["product_notes"]["command_id"] == "setup"
    assert {image["reference"]: image["reference_kind"] for image in inputs["reference_images"]} == {
        product: "product",
        person: "person",
        style: "style",
    }
    assert [image["reference"] for image in inputs["images"]] == [product]
    assert "reference_kind" not in inputs["images"][0]


async def test_vision_reads_frozen_setup_pixels_with_role_labels(projects: Projects) -> None:
    project_id = create_project(projects)
    product = upload_reference(projects, project_id, "product")
    style = upload_reference(projects, project_id, "style")
    projects.save_setup(
        project_id,
        SaveProjectSetup(
            command_id="setup",
            expected_revision=0,
            product_reference_ids=[product],
            style_reference_ids=[style],
        ),
    )
    projects.send(project_id, SendMessage(command_id="send", text="检查原图", attachment_version_ids=[]))
    snapshot = projects.snapshot(project_id)
    projects.save_setup(
        project_id,
        SaveProjectSetup(command_id="remove", expected_revision=1, style_reference_ids=[]),
    )
    coordinator = Coordinator(projects, None)
    try:
        scope = await coordinator.scope(snapshot.project)
        blocks = scope.work_input(snapshot.executions[0], "vision", "确认构图与商品", [])
        assert isinstance(blocks, tuple) and isinstance(blocks[0], TextBlock)
        context = json.loads(blocks[0].text)
        assert context["image_version_ids"] == [product, style]
        references = context["product_context"]["selected_image_references"]
        assert [(item["reference"], item["reference_kind"]) for item in references] == [
            (product, "product"),
            (style, "style"),
        ]
        assert [block.image.reference for block in blocks if isinstance(block, ImageBlock)] == [
            product,
            style,
        ]
    finally:
        await coordinator.close()


def test_creative_brief_enforces_frozen_product_and_confirmed_people(projects: Projects) -> None:
    project_id = create_project(projects)
    product = upload_reference(projects, project_id, "product")
    person = upload_reference(projects, project_id, "person")
    projects.save_setup(
        project_id,
        SaveProjectSetup(
            command_id="setup",
            expected_revision=0,
            product_reference_ids=[product],
            person_reference_ids=[person],
            default_person_mode="body_without_face",
        ),
    )
    projects.send(project_id, SendMessage(command_id="send", text="做一张主图", attachment_version_ids=[]))
    execution = projects.snapshot(project_id).executions[0]
    service = CreativeService(projects, execution)
    source = UserDecisionSource.model_validate(
        execution.input_snapshot["creative_intent_sources"]["person_mode"]
    )
    brief = CreativeBrief(
        status="ready",
        requirements="生成主图",
        person_mode="body_without_face",
        person_source=source,
        source_message_ids=[execution.message_id],
        product_reference_ids=[product],
    )
    for bad, code in [
        (brief.model_copy(update={"product_reference_ids": []}), "invalid_reference"),
        (brief.model_copy(update={"product_reference_ids": [product, person]}), "invalid_reference"),
        (brief.model_copy(update={"person_mode": "model_with_face"}), "invalid_source"),
        (
            brief.model_copy(update={"person_source": source.model_copy(update={"command_id": "fake"})}),
            "invalid_source",
        ),
    ]:
        with pytest.raises(CanvasError) as error:
            service.save(SaveBrief(expected_revision=0, brief=bad))
        assert error.value.code == code
    saved = service.save(SaveBrief(expected_revision=0, brief=brief))
    assert saved["brief"]["person_source"] == source.model_dump(mode="json")
    assert saved["brief"]["product_reference_ids"] == [product]


def test_version_one_assets_and_existing_command_receipts_remain_readable(projects: Projects) -> None:
    project_id = create_project(projects)
    version_id = upload_reference(projects, project_id, "general")
    with projects.database.connect(write=True) as connection:
        assert connection.execute("PRAGMA user_version").fetchone()[0] == 1
        connection.execute(
            "UPDATE records SET payload=json_remove(payload, '$.reference_kind') WHERE kind='asset_version'"
        )
    before = projects.snapshot(project_id)
    assert before.project_setup is None
    assert before.asset_versions[-1].reference_kind is None

    send = SendMessage(command_id="old-message", text="旧项目", attachment_version_ids=[version_id])
    cached_send = projects.database.command(
        send.command_id,
        f"POST /projects/{project_id}/messages",
        send.model_dump(mode="json", exclude={"turn_overrides"}),
        lambda connection: {"message_id": "old"},
    )
    assert projects.send(project_id, send).result == cached_send.result
    assert projects.send(project_id, send).duplicate

    prepared = projects.content.prepare(image_bytes(), "image/png")
    cached_upload = projects.database.command(
        "old-upload",
        f"POST /projects/{project_id}/uploads",
        {"original_hash": prepared.original_hash, "mime": prepared.mime, "role": "reference"},
        lambda connection: {"original_version_id": version_id},
    )
    replayed = projects.upload(project_id, "old-upload", prepared)
    assert replayed.duplicate and replayed.result == cached_upload.result
