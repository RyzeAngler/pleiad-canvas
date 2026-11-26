import hashlib
import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from canvas.contracts.http.commands import CreateProject, ReviseProduct, SendMessage, UpdateProject
from canvas.domain.errors import CanvasError
from canvas.domain.executions import Execution
from pydantic import ValidationError

from tests.conftest import image_bytes


def create(projects, name="杯具", command_id="create"):
    return projects.create(CreateProject(command_id=command_id, title=name)).result["project_id"]


def test_command_replay_and_payload_conflict(projects):
    command = CreateProject(command_id="same", title="杯具")
    original = projects.create(command)
    replayed = projects.create(command)
    assert replayed.duplicate is True
    assert replayed.result == original.result
    assert replayed.event_sequence == original.event_sequence
    with pytest.raises(CanvasError, match="different input") as captured:
        projects.create(CreateProject(command_id="same", title="收纳"))
    assert captured.value.code == "command_conflict"


def test_concurrent_command_identity_is_atomic(projects):
    barrier = threading.Barrier(2)

    def send():
        barrier.wait()
        return projects.create(CreateProject(command_id="same", title="杯具"))

    with ThreadPoolExecutor(2) as pool:
        values = list(pool.map(lambda value: send(), range(2)))
    assert values[0].result == values[1].result
    assert sorted(v.duplicate for v in values) == [False, True]
    assert len(projects.database.events(0, None)) == 1


def test_product_revision_cas_and_immutable_input_snapshot(projects):
    project_id = create(projects)
    first = ReviseProduct(
        command_id="facts",
        expected_revision=1,
        facts=[
            {
                "name": "容量",
                "value": "500ml",
                "source": "产品包装",
            }
        ],
        references=[],
    )
    projects.revise(project_id, first)
    receipt = projects.send(
        project_id, SendMessage(command_id="msg", text="先做方案", attachment_version_ids=[])
    )
    with pytest.raises(CanvasError) as captured:
        projects.revise(project_id, first.model_copy(update={"command_id": "stale"}))
    assert captured.value.code == "revision_conflict"
    assert captured.value.message == "项目已被其他操作更新，请核对最新版本后重试。"
    projects.revise(
        project_id, first.model_copy(update={"command_id": "new", "expected_revision": 2, "facts": []})
    )
    snapshot = projects.snapshot(project_id)
    assert snapshot.product_revision.facts == []
    assert snapshot.executions[0].input_snapshot["product_revision"]["facts"][0]["value"] == "500ml"
    assert snapshot.executions[0].execution_id == receipt.result["execution_id"]
    assert projects.revise(project_id, first).duplicate is True


def test_competing_project_revisions_have_one_winner(projects):
    project_id = create(projects)
    barrier = threading.Barrier(2)

    def revise(command_id):
        barrier.wait()
        try:
            projects.revise(
                project_id, ReviseProduct(command_id=command_id, expected_revision=1, facts=[], references=[])
            )
            return "accepted"
        except CanvasError as error:
            return error.code

    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(revise, ["a", "b"]))
    assert sorted(results) == ["accepted", "revision_conflict"]
    assert projects.snapshot(project_id).project.revision == 2


def test_project_update_revision_conflict_has_actionable_chinese_message(projects):
    project_id = create(projects)
    projects.update(
        project_id,
        UpdateProject(command_id="rename", expected_revision=1, title="新标题", archived=False),
    )

    with pytest.raises(CanvasError) as captured:
        projects.update(
            project_id,
            UpdateProject(command_id="stale-rename", expected_revision=1, title="旧标题", archived=False),
        )

    assert captured.value.code == "revision_conflict"
    assert captured.value.message == "项目已被其他操作更新，请核对最新版本后重试。"


def test_exif_original_preserved_and_cross_project_reference_rejected(projects):
    first = create(projects)
    second = create(projects, "另一个商品", "second")
    data = image_bytes("JPEG", orientation=6)
    prepared = projects.content.prepare(data, "image/jpeg")
    receipt = projects.upload(first, "upload", prepared)
    version = receipt.result["asset_version"]
    assert (version["width"], version["height"]) == (20, 40)
    snapshot = projects.snapshot(first)
    assert snapshot.asset_versions[0].content_hash == hashlib.sha256(data).hexdigest()
    assert projects.content.read(snapshot.asset_versions[0]) == data
    with pytest.raises(CanvasError) as captured:
        projects.send(
            second,
            SendMessage(command_id="cross", text="", attachment_version_ids=[version["asset_version_id"]]),
        )
    assert captured.value.status == 404
    assert projects.snapshot(second).messages == []
    assert projects.snapshot(second).executions == []
    with pytest.raises(CanvasError):
        projects.database.receipt("cross")
    accepted = projects.send(
        first,
        SendMessage(command_id="image_only", text="", attachment_version_ids=[version["asset_version_id"]]),
    )
    assert accepted.result["state"] == "queued"
    assert projects.snapshot(first).messages[0].attachment_version_ids == [version["asset_version_id"]]
    assert projects.upload(first, "upload", prepared).duplicate is True


def test_content_corruption_prevents_message_acceptance(projects):
    project_id = create(projects)
    projects.upload(project_id, "upload", projects.content.prepare(image_bytes(), "image/png"))
    version = projects.snapshot(project_id).asset_versions[-1]
    path = projects.content.root / version.content_hash[:2] / version.content_hash
    path.write_bytes(b"corrupt")
    with pytest.raises(CanvasError, match="checksum"):
        projects.send(
            project_id,
            SendMessage(command_id="message", text="", attachment_version_ids=[version.asset_version_id]),
        )
    assert projects.snapshot(project_id).messages == []


@pytest.mark.parametrize(
    "mime,data", [("image/png", b"invalid"), ("image/jpeg", image_bytes()), ("image/svg+xml", b"<svg/>")]
)
def test_actual_image_bytes_are_validated(projects, mime, data):
    with pytest.raises(CanvasError) as captured:
        projects.content.prepare(data, mime)
    assert captured.value.status == 415


def test_empty_message_and_unsourced_fact_rejected():
    with pytest.raises(ValidationError):
        SendMessage(command_id="empty", text="  ", attachment_version_ids=[])
    with pytest.raises(ValidationError):
        ReviseProduct(
            command_id="fact",
            expected_revision=1,
            facts=[{"name": "容量", "value": "500ml", "source": ""}],
            references=[],
        )


def test_archive_preserves_content_and_rejects_new_writes(projects):
    project_id = create(projects)
    projects.update(
        project_id, UpdateProject(command_id="archive", expected_revision=1, title="杯具", archived=True)
    )
    with pytest.raises(CanvasError, match="项目已归档，请先恢复项目再继续编辑。") as archived:
        projects.send(project_id, SendMessage(command_id="message", text="你好", attachment_version_ids=[]))
    assert archived.value.code == "state_conflict"
    projects.update(
        project_id, UpdateProject(command_id="restore", expected_revision=2, title="新标题", archived=False)
    )
    assert projects.snapshot(project_id).project.title == "新标题"
    projects.send(project_id, SendMessage(command_id="message", text="你好", attachment_version_ids=[]))
    with pytest.raises(CanvasError, match="项目仍有进行中的任务，请等待完成或停止任务后再归档。") as active:
        projects.update(
            project_id,
            UpdateProject(command_id="archive2", expected_revision=3, title="新标题", archived=True),
        )
    assert active.value.code == "state_conflict"


def test_snapshot_watermark_and_project_filtered_gaps(projects):
    first = create(projects)
    projects.create(CreateProject(command_id="second", title="另一个商品"))
    projects.send(first, SendMessage(command_id="msg", text="你好", attachment_version_ids=[]))
    events = projects.database.events(0, first)
    assert [e.sequence for e in events] == [1, 3, 4]
    assert projects.snapshot(first).event_sequence == 4
    assert projects.database.events(5, first) is None
    assert projects.database.events(0, first, limit=1) is None


def test_terminal_execution_cannot_restart():
    execution = Execution(
        execution_id="exec", project_id="p", message_id="m", invocation_id="inv", input_snapshot={}
    )
    completed = execution.transition("running").transition("succeeded")
    with pytest.raises(ValueError, match="Illegal"):
        completed.transition("running")
