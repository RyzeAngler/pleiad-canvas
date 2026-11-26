import io
from zipfile import ZipFile

import pytest
from canvas.application.assets.service import Assets
from canvas.application.deliveries.service import Deliveries
from canvas.contracts.http.commands import CreateExport, CreateProject, SaveDelivery, SendMessage
from canvas.domain.deliveries import Artwork, TextLayer
from canvas.domain.errors import CanvasError
from canvas.infrastructure.imaging.composition import render_artwork
from PIL import Image

from tests.conftest import generated_image


def portfolio(projects):
    project_id = projects.create(CreateProject(command_id="create", title="随行杯")).result["project_id"]
    buffer = io.BytesIO()
    Image.new("RGB", (800, 800), "#d5e0ce").save(buffer, format="PNG")
    prepared = projects.content.prepare(buffer.getvalue(), "image/png")
    uploaded = projects.upload(project_id, "upload", prepared).result["asset_version"]
    projects.send(project_id, SendMessage(command_id="send", text="做一套图文", attachment_version_ids=[]))
    execution = projects.snapshot(project_id).executions[0]
    version = generated_image(projects, project_id, uploaded["asset_version_id"], execution.execution_id)
    artwork = Artwork(
        artwork_id="cover",
        title="社交封面",
        asset_version_id=version.asset_version_id,
        layers=[TextLayer(layer_id="headline", text="把清新放在手边", height=0.3)],
    )
    service = Deliveries(projects)
    receipt = service.submit(execution, "submit", "上新图文", "独立发布正文", [artwork])
    return project_id, execution, artwork, service, receipt.result["delivery_id"]


def test_delivery_edit_retry_conflict_refresh_and_late_submit_preserve_user(projects):
    project_id, execution, artwork, service, delivery_id = portfolio(projects)
    edited = artwork.model_copy(
        update={"layers": [artwork.layers[0].model_copy(update={"text": "新的标题"})]}
    )
    command = SaveDelivery(
        command_id="edit",
        expected_revision=1,
        title="上新图文",
        publication_text="人工正文",
        artworks=[edited],
    )
    assert service.save(project_id, delivery_id, command).result["revision"] == 2
    assert service.save(project_id, delivery_id, command).duplicate
    with pytest.raises(CanvasError, match="已更新"):
        service.save(project_id, delivery_id, command.model_copy(update={"command_id": "conflict"}))
    service.submit(execution, "late-ai", "过时AI", "过时文案", [artwork])
    saved = projects.snapshot(project_id).deliveries[0]
    assert saved.revision == 2 and saved.edited_by_user
    assert saved.publication_text == "人工正文" and saved.artworks[0].layers[0].text == "新的标题"


def test_delivery_preview_download_zip_and_saved_composition_share_pixels(projects):
    project_id, execution, artwork, service, delivery_id = portfolio(projects)
    rendered = service.render(project_id, delivery_id, artwork.artwork_id)
    assert rendered == service.render(project_id, delivery_id, artwork.artwork_id, artwork)
    assert Image.open(io.BytesIO(rendered)).size == (800, 800)
    changed = artwork.model_copy(
        update={"layers": [artwork.layers[0].model_copy(update={"text": "立刻变更"})]}
    )
    assert rendered != service.render(project_id, delivery_id, artwork.artwork_id, changed)
    assert projects.snapshot(project_id).deliveries[0].revision == 1
    assets = Assets(projects)
    export = assets.export(
        project_id,
        CreateExport(command_id="zip", delivery_id=delivery_id, execution_id=execution.execution_id),
    )
    with ZipFile(io.BytesIO(assets.archive(project_id, export.result["export_id"]))) as archive:
        assert archive.read("images/cover.png") == rendered
        assert "独立发布正文" in archive.read("copy/publication.txt").decode()
        assert "把清新放在手边" not in archive.read("copy/publication.txt").decode()


def test_delivery_draft_rejects_reference_cross_project_and_overflow(projects):
    project_id, _, artwork, service, delivery_id = portfolio(projects)
    reference = next(v for v in projects.snapshot(project_id).asset_versions if v.role == "reference")
    with pytest.raises(CanvasError, match="底图"):
        service.render(
            project_id,
            delivery_id,
            artwork.artwork_id,
            artwork.model_copy(update={"asset_version_id": reference.asset_version_id}),
        )
    other = projects.create(CreateProject(command_id="other", title="其他项目")).result["project_id"]
    with pytest.raises(CanvasError, match="不属于"):
        service.render(other, delivery_id, artwork.artwork_id)
    overflowing = artwork.model_copy(
        update={"layers": [TextLayer(layer_id="long", text="非常长的文字" * 300, width=0.01, height=0.01)]}
    )
    with pytest.raises(CanvasError) as error:
        service.render(project_id, delivery_id, artwork.artwork_id, overflowing)
    assert error.value.code == "text_overflow"


def test_chinese_wrap_and_composition_text_are_visible(projects):
    _, _, artwork, _, _ = portfolio(projects)
    background = io.BytesIO()
    Image.new("RGB", (800, 800), "white").save(background, format="PNG")
    pixels = render_artwork(background.getvalue(), artwork)
    assert Image.open(io.BytesIO(pixels)).getpixel((0, 0)) == (255, 255, 255)
    assert pixels != render_artwork(background.getvalue(), artwork.model_copy(update={"layers": []}))


def test_coordinator_submission_waits_for_owned_children_and_rejects_cancelled_work(projects):
    project_id, execution, artwork, service, _ = portfolio(projects)
    from canvas.domain.tasks import AgentTask

    # A new turn has no previously published portfolio to reuse.
    projects.send(project_id, SendMessage(command_id="next", text="再做一版", attachment_version_ids=[]))
    execution = projects.snapshot(project_id).executions[-1]
    task = AgentTask(
        task_id="working",
        project_id=project_id,
        execution_id=execution.execution_id,
        title="效果图",
        instructions="生成底图",
        state="running",
    )
    with projects.database.connect(write=True) as connection:
        projects.database.put(connection, "agent_task", task.task_id, task)
    with pytest.raises(CanvasError, match="子任务"):
        service.submit(execution, "premature", "未完成", "正文", [artwork])
    with projects.database.connect(write=True) as connection:
        projects.database.put(
            connection, "agent_task", task.task_id, task.model_copy(update={"state": "succeeded"})
        )
        projects.database.put(
            connection,
            "execution",
            execution.execution_id,
            execution.model_copy(update={"state": "cancelled"}),
        )
    with pytest.raises(CanvasError, match="已停止"):
        service.submit(execution, "cancelled", "停止后", "正文", [artwork])
    assert len(projects.snapshot(project_id).deliveries) == 1


def test_followup_freezes_available_backgrounds_and_saved_delivery(projects):
    project_id, _, artwork, service, delivery_id = portfolio(projects)
    projects.send(
        project_id, SendMessage(command_id="reuse", text="沿用这组图修改标题", attachment_version_ids=[])
    )
    accepted = projects.snapshot(project_id).executions[-1]
    assert accepted.input_snapshot["available_artworks"][0]["asset_version_id"] == artwork.asset_version_id
    assert accepted.input_snapshot["saved_deliveries"][0]["publication_text"] == "独立发布正文"
    service.save(
        project_id,
        delivery_id,
        SaveDelivery(
            command_id="later-edit",
            expected_revision=1,
            title="上新图文",
            publication_text="后来修改的正文",
            artworks=[artwork],
        ),
    )
    frozen = projects.snapshot(project_id).executions[-1]
    assert frozen.input_snapshot["saved_deliveries"][0]["publication_text"] == "独立发布正文"


def test_legacy_delivery_reads_and_command_replays_are_plain_without_rewriting_evidence(projects):
    import json

    from canvas.contracts.http.responses import Receipt
    from canvas.domain.deliveries import Delivery

    project_id, execution, artwork, service, delivery_id = portfolio(projects)
    markdown = "### 发布标题\n\n**浅绿色杯身**\n\n- 黑色杯盖\n\n#随行杯 #日常"
    expected = "发布标题\n\n浅绿色杯身\n\n• 黑色杯盖\n\n#随行杯 #日常"
    with projects.database.connect(write=True) as connection:
        raw = json.loads(
            connection.execute("SELECT payload FROM records WHERE id=?", (delivery_id,)).fetchone()[0]
        )
        raw.pop("publication_format", None)
        raw["publication_text"] = markdown
        original = json.dumps(raw, ensure_ascii=False)
        connection.execute("UPDATE records SET payload=? WHERE id=?", (original, delivery_id))
        command_raw = json.loads(
            connection.execute("SELECT payload FROM commands WHERE id='submit'").fetchone()[0]
        )
        command_raw["result"] = raw
        command_original = json.dumps(command_raw, ensure_ascii=False)
        connection.execute("UPDATE commands SET payload=? WHERE id='submit'", (command_original,))
    saved = projects.snapshot(project_id).deliveries[0]
    assert saved.publication_text == expected and saved.publication_format == "plain"
    assert saved.artworks == [artwork]
    assert projects.database.receipt("submit").result["publication_text"] == expected
    nested = Receipt(
        command_id="nested", event_sequence=1, result={"status": "already_submitted", "delivery": raw}
    )
    assert nested.result["delivery"]["publication_text"] == expected
    assert Delivery.model_validate(saved.model_dump()).publication_text == expected
    assets = Assets(projects)
    exported = assets.export(project_id, CreateExport(command_id="legacy-zip", delivery_id=delivery_id))
    with ZipFile(io.BytesIO(assets.archive(project_id, exported.result["export_id"]))) as archive:
        assert "copy/publication.md" not in archive.namelist()
        assert archive.read("copy/publication.txt").decode() == f"上新图文\n\n{expected}\n"
        assert json.loads(archive.read("manifest.json"))["delivery"]["publication_format"] == "plain"
    assert assets.export(project_id, CreateExport(command_id="legacy-zip", delivery_id=delivery_id)).duplicate
    with projects.database.connect() as connection:
        assert (
            connection.execute("SELECT payload FROM records WHERE id=?", (delivery_id,)).fetchone()[0]
            == original
        )
        assert (
            connection.execute("SELECT payload FROM commands WHERE id='submit'").fetchone()[0]
            == command_original
        )
    late = service.submit(execution, "late-legacy", "late", "ignored", [])
    assert late.result["delivery"]["publication_text"] == expected


def test_model_publication_is_normalized_and_manual_plain_save_preserves_literal_characters(projects):
    from canvas.contracts.tools.deliveries import SubmitDelivery
    from pydantic import ValidationError

    project_id, _, artwork, service, delivery_id = portfolio(projects)
    projects.send(project_id, SendMessage(command_id="new-copy", text="写文案", attachment_version_ids=[]))
    execution = projects.snapshot(project_id).executions[-1]
    source = "### 新标题\n\n**清新日常**\n\n#随行杯"
    submitted = service.submit(execution, "markdown-submit", "文案", source, [])
    assert submitted.result["publication_text"] == "新标题\n\n清新日常\n\n#随行杯"
    assert submitted.result["publication_format"] == "plain"
    assert service.submit(execution, "markdown-submit", "文案", source, []).duplicate
    with pytest.raises(ValidationError):
        SubmitDelivery.model_validate(
            {"title": "文案", "publication_text": source, "publication_format": "plain"}
        )
    literal = "**用户要保留字面星号**\n#话题\n90*60*10，¥39 * 2\n1. 第一项"
    command = SaveDelivery(
        command_id="literal-save",
        expected_revision=1,
        title="上新图文",
        publication_format="plain",
        publication_text=literal,
        artworks=[artwork],
    )
    saved = service.save(project_id, delivery_id, command)
    assert saved.result["publication_text"] == literal
    assert saved.result["publication_format"] == "plain"
    assert service.save(project_id, delivery_id, command).duplicate
    assert projects.snapshot(project_id).deliveries[0].publication_text == literal
    assert (
        service.submit(execution, "late-model", "过时标题", "**过时文案**", []).result["delivery"][
            "publication_text"
        ]
        == submitted.result["publication_text"]
    )


def test_unmarked_legacy_edit_is_normalized_with_old_command_identity_and_plain_code_roundtrip(projects):
    from canvas.domain.deliveries import Delivery

    project_id, _, artwork, service, delivery_id = portfolio(projects)
    command = SaveDelivery(
        command_id="legacy-save",
        expected_revision=1,
        title="上新图文",
        publication_text="```text\n**按字面保留**\n```",
        artworks=[artwork],
    )
    raw_payload = command.model_dump(mode="json", exclude={"publication_format"})
    receipt = service.save(project_id, delivery_id, command)
    assert receipt.result["publication_text"] == "**按字面保留**"
    assert receipt.result["publication_format"] == "plain"
    assert Delivery.model_validate(receipt.result).publication_text == "**按字面保留**"
    saved = projects.snapshot(project_id).deliveries[0]
    assert saved.publication_text == "**按字面保留**"
    with projects.database.connect() as connection:
        digest = projects.database.command_digest(
            f"POST /projects/{project_id}/deliveries/{delivery_id}", raw_payload
        )
        assert projects.database.replay(connection, command.command_id, digest).duplicate


def test_http_delivery_snapshot_legacy_save_and_plain_literal_save_share_publication_contract(
    projects, client
):
    import json

    project_id, _, artwork, _, delivery_id = portfolio(projects)
    with projects.database.connect(write=True) as connection:
        row = connection.execute("SELECT payload FROM records WHERE id=?", (delivery_id,)).fetchone()
        legacy = json.loads(row[0])
        legacy.pop("publication_format", None)
        legacy["publication_text"] = "### 标题\n\n**正文**\n\n#生活"
        original = json.dumps(legacy, ensure_ascii=False)
        connection.execute("UPDATE records SET payload=? WHERE id=?", (original, delivery_id))
    response = client.get(f"/api/v1/projects/{project_id}/snapshot")
    assert response.status_code == 200
    publication = response.json()["deliveries"][0]
    assert publication["publication_text"] == "标题\n\n正文\n\n#生活"
    assert publication["publication_format"] == "plain"
    with projects.database.connect() as connection:
        assert (
            connection.execute("SELECT payload FROM records WHERE id=?", (delivery_id,)).fetchone()[0]
            == original
        )
    path = f"/api/v1/projects/{project_id}/deliveries/{delivery_id}"
    old_body = {
        "command_id": "http-legacy",
        "expected_revision": 1,
        "title": "上新图文",
        "publication_text": "**新正文**\n#生活",
        "artworks": [artwork.model_dump(mode="json")],
    }
    saved = client.put(path, json=old_body)
    assert saved.status_code == 200
    assert saved.json()["result"]["publication_text"] == "新正文\n#生活"
    assert client.put(path, json=old_body).json()["duplicate"]
    literal = "**字面符号**\n90*60*10，¥39 * 2\n#生活"
    new_body = {
        **old_body,
        "command_id": "http-plain",
        "expected_revision": 2,
        "publication_format": "plain",
        "publication_text": literal,
    }
    plain = client.put(path, json=new_body)
    assert plain.status_code == 200
    assert plain.json()["result"]["publication_text"] == literal
    assert plain.json()["result"]["publication_format"] == "plain"
    restored = client.get("/api/v1/commands/http-plain").json()["result"]
    assert restored["publication_text"] == literal and restored["publication_format"] == "plain"
    assert client.get(f"/api/v1/projects/{project_id}/snapshot").json()["deliveries"][0] == restored


def test_http_artwork_content_sets_safe_inline_download_filename(projects, client):
    from urllib.parse import quote

    project_id, _, artwork, _, delivery_id = portfolio(projects)
    response = client.get(
        f"/api/v1/projects/{project_id}/deliveries/{delivery_id}/artworks/{artwork.artwork_id}/content"
    )
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    disposition = response.headers["content-disposition"]
    assert disposition.startswith(f'inline; filename="{artwork.artwork_id}.png"; ')
    assert f"filename*=UTF-8''{quote(artwork.title + '.png', safe='')}" in disposition

    unsafe = artwork.model_copy(update={"title": '秋冬/主图:"测试"\r\n封面'})
    saved = client.put(
        f"/api/v1/projects/{project_id}/deliveries/{delivery_id}",
        json={
            "command_id": "unsafe-title",
            "expected_revision": 1,
            "title": "上新图文",
            "publication_format": "plain",
            "publication_text": "正文",
            "artworks": [unsafe.model_dump(mode="json")],
        },
    )
    assert saved.status_code == 200
    sanitized = client.get(
        f"/api/v1/projects/{project_id}/deliveries/{delivery_id}/artworks/{artwork.artwork_id}/content"
    ).headers["content-disposition"]
    assert "\r" not in sanitized and "\n" not in sanitized
    assert f"filename*=UTF-8''{quote('秋冬 主图 测试 封面.png', safe='')}" in sanitized
