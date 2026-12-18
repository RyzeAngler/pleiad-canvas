"""Integration tests for delivery editing, Pillow artwork rendering, previews, and CAS."""

import allure

from tests.conftest import seed_delivery, seed_generated_asset
from tests.factories import (
    ArtworkFactory,
    CreateProjectFactory,
    PreviewArtworkFactory,
    SaveDeliveryFactory,
    TextLayerFactory,
)
from tests.fixtures import png_bytes


@allure.feature("Deliveries")
@allure.story("Delivery Save, Pillow Render & Preview")
async def test_delivery_save_render_preview_and_error_branches(api_client):
    project_id = (
        await api_client.post("/api/v1/projects", json=CreateProjectFactory.build().model_dump(mode="json"))
    ).json()["result"]["project_id"]

    generated = seed_generated_asset(api_client.app, project_id)
    delivery = seed_delivery(api_client.app, project_id, generated.asset_version_id)
    artwork_id = delivery.artworks[0].artwork_id

    # Render saved artwork content (<= 3 SQL)
    rendered = (
        await api_client.get(
            f"/api/v1/projects/{project_id}/deliveries/{delivery.delivery_id}/artworks/{artwork_id}/content"
        )
    ).assert_metrics(max_sql=3, max_ms=300)
    assert rendered.status_code == 200
    assert rendered.headers["content-type"] == "image/png"
    assert rendered.content.startswith(b"\x89PNG\r\n\x1a\n")
    assert "attachment" not in rendered.headers["content-disposition"]
    assert "filename*=" in rendered.headers["content-disposition"]

    # Non-destructive preview render (<= 3 SQL)
    preview_payload = PreviewArtworkFactory.build(
        artwork=ArtworkFactory.build(
            artwork_id=artwork_id,
            title="预览标题",
            asset_version_id=generated.asset_version_id,
            layers=[TextLayerFactory.build(text="草稿叠加文字")],
        )
    )
    preview = (
        await api_client.post(
            f"/api/v1/projects/{project_id}/deliveries/{delivery.delivery_id}/artworks/{artwork_id}/previews",
            json=preview_payload.model_dump(mode="json"),
        )
    ).assert_metrics(max_sql=3, max_ms=300)
    assert preview.status_code == 200
    assert preview.content.startswith(b"\x89PNG\r\n\x1a\n")

    # Save delivery revision
    save_cmd = SaveDeliveryFactory.build(
        expected_revision=1,
        artworks=[
            ArtworkFactory.build(
                artwork_id=artwork_id,
                title="终版主图",
                asset_version_id=generated.asset_version_id,
                layers=[TextLayerFactory.build(text="已保存的新标题")],
            )
        ],
    )
    saved = await api_client.put(
        f"/api/v1/projects/{project_id}/deliveries/{delivery.delivery_id}",
        json=save_cmd.model_dump(mode="json"),
    )
    assert saved.status_code == 200
    assert saved.json()["result"]["revision"] == 2
    assert saved.json()["result"]["edited_by_user"] is True

    # Stale revision -> 409
    stale = await api_client.put(
        f"/api/v1/projects/{project_id}/deliveries/{delivery.delivery_id}",
        json=save_cmd.model_copy(update={"command_id": "cmd_deliv_stale"}).model_dump(mode="json"),
    )
    assert stale.status_code == 409
    assert stale.json()["error"]["code"] == "revision_conflict"

    # Using non-generated uploaded reference image as artwork background -> 409 state_conflict
    upload = await api_client.post(
        f"/api/v1/projects/{project_id}/uploads",
        data={"command_id": "cmd_ref_bg", "role": "reference"},
        files={"file": ("ref.png", png_bytes(256, 256), "image/png")},
    )
    ref_version_id = upload.json()["result"]["asset_version"]["asset_version_id"]
    bad_bg = save_cmd.model_copy(
        update={
            "command_id": "cmd_deliv_bad_bg",
            "expected_revision": 2,
            "artworks": [
                ArtworkFactory.build(artwork_id=artwork_id, asset_version_id=ref_version_id)
            ],
        }
    )
    assert (
        await api_client.put(
            f"/api/v1/projects/{project_id}/deliveries/{delivery.delivery_id}",
            json=bad_bg.model_dump(mode="json"),
        )
    ).status_code == 409

    # Missing delivery / artwork -> 404; invalid text layer coordinates -> 422
    assert (
        await api_client.get(
            f"/api/v1/projects/{project_id}/deliveries/delivery_missing/artworks/{artwork_id}/content"
        )
    ).status_code == 404
    assert (
        await api_client.get(
            f"/api/v1/projects/{project_id}/deliveries/{delivery.delivery_id}/artworks/art_missing/content"
        )
    ).status_code == 404
    bad_preview = preview_payload.model_dump(mode="json")
    bad_preview["artwork"]["layers"][0]["x"] = 0.9
    bad_preview["artwork"]["layers"][0]["width"] = 0.5
    assert (
        await api_client.post(
            f"/api/v1/projects/{project_id}/deliveries/{delivery.delivery_id}/artworks/{artwork_id}/previews",
            json=bad_preview,
        )
    ).status_code == 422
