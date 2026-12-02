import asyncio
import threading
from types import SimpleNamespace

import httpx
import pytest
from canvas.agents.tools.images import ImageTools
from canvas.application.assets.resolver import ProjectImageResolver
from canvas.application.credits.service import CreditService
from canvas.application.projects.service import Projects
from canvas.contracts.tools.images import CreateImages
from canvas.domain.images import ImageOperation, ImagePlan
from canvas.infrastructure.content.store import ContentStore
from canvas.infrastructure.persistence.database import Database
from pleiad.models.images.client import ImageClient
from pleiad.models.images.contracts import ImageRecovery
from pleiad.tools.contracts import ToolCall, ToolContext
from pleiad.tools.runtime import ToolRuntime

from tests.conftest import generated_image
from tests.test_creative_workflow import image_tools, plan_item, png, save_ready, upload
from tests.test_owner import enqueue


async def planned_operation(projects, tmp_path, *, edit=False):
    project_id, execution = enqueue(projects)
    await save_ready(projects, execution)
    tool = image_tools(projects, tmp_path, execution)
    context = ToolContext(call_id="image", run_id="original-run")
    await tool.plan(context, {"images": [plan_item(width=40, height=20)]})
    arguments = {"purpose": "cover", "prompt": "A green cup"}
    if edit:
        reference = upload(projects, project_id)
        version = generated_image(projects, project_id, reference, execution.execution_id)
        arguments.update(
            reference_version_ids=[version.asset_version_id], revises_version_id=version.asset_version_id
        )
    return tool, context, arguments


def retained_operation(projects, project_id):
    with projects.database.connect() as connection:
        records = projects.database.records(connection, project_id, "image_operation", ImageOperation)
    assert len(records) == 1
    return records[0]


def restarted_tool(tool, projects):
    """Reopen product/content stores with no live client, provider credential, or operation cache."""
    restarted = Projects(Database(projects.database.path), ContentStore(projects.content.root))

    def no_credential(configuration):
        pytest.fail("Recovering a paid image must not access its provider credential")

    management = SimpleNamespace(
        configuration=tool.service.management.configuration, credential=no_credential
    )
    return ImageTools(management, tool.execution, ProjectImageResolver(restarted, tool.execution.project_id))


def install_provider(monkeypatch, provider):
    monkeypatch.setattr(
        "canvas.application.creative.images.ImageClient",
        lambda **kwargs: ImageClient(
            **kwargs,
            transport=httpx.MockTransport(provider),
            download_transport=httpx.MockTransport(provider),
        ),
    )


async def credited_image_tool(
    projects,
    tmp_path,
    credits,
    *,
    actor_role="guest",
    actor_username="guest",
):
    project_id, execution = enqueue(projects, f"{actor_role}-credit-image")
    execution = execution.model_copy(
        update={
            "input_snapshot": {
                **execution.input_snapshot,
                "actor_username": actor_username,
                "actor_role": actor_role,
            }
        }
    )
    await save_ready(projects, execution)
    base = image_tools(projects, tmp_path, execution)
    tool = ImageTools(
        base.service.management,
        base.execution,
        ProjectImageResolver(projects, project_id),
        credits=credits,
    )
    return project_id, tool, ToolContext(call_id="image-credit", run_id="credit-run")


def image_credit_rows(projects, username="guest"):
    with projects.database.connect() as connection:
        rows = connection.execute(
            "SELECT entry_id,delta,reason FROM account_credit_ledger "
            "WHERE username=? ORDER BY created_at,entry_id",
            (username,),
        ).fetchall()
    return [dict(row) for row in rows]


async def test_guest_image_plan_reports_total_required_and_remaining_credits(projects, tmp_path):
    credits = CreditService(projects.database, guest_credits=30, cost_turn=10, cost_image=20)
    _, tool, context = await credited_image_tool(projects, tmp_path, credits)

    result = await tool.plan(
        context,
        {"images": [plan_item(width=40, height=20, count=2)]},
    )

    assert result == {
        "status": "limited",
        "code": "insufficient_credits",
        "reason": "当前账号剩余模型积分（30 积分）不足以生成计划中的 2 张图片"
        "（每张 20 积分），请减少出图张数或联系管理员补充额度。",
        "remaining_credits": 30,
        "required_credits": 40,
    }
    with projects.database.connect() as connection:
        assert (
            projects.database.find(
                connection,
                f"image_plan_{tool.execution.execution_id}",
                ImagePlan,
            )
            is None
        )
    assert image_credit_rows(projects) == []


async def test_guest_image_admission_charges_requested_count_once_for_existing_operation(projects, tmp_path):
    credits = CreditService(projects.database, guest_credits=60, cost_turn=10, cost_image=20)
    project_id, tool, context = await credited_image_tool(projects, tmp_path, credits)
    assert (await tool.plan(context, {"images": [plan_item(width=40, height=20, count=2)]}))[
        "status"
    ] == "planned"
    request = CreateImages(
        purpose="cover",
        prompt="A green cup",
        count=2,
        reference_version_ids=[],
    )

    admitted = tool.service.admit(request)
    replay = tool.service.admit(request)

    assert isinstance(admitted, tuple)
    assert replay["status"] == "unknown"
    assert credits.summary_for_account(username="guest", unlimited=False).model_dump() == {
        "unlimited": False,
        "total": 60,
        "used": 40,
        "remaining": 20,
        "cost_turn": 10,
        "cost_image": 20,
    }
    rows = image_credit_rows(projects)
    assert len(rows) == 1
    assert rows[0]["delta"] == -40 and rows[0]["reason"] == "image_generation"
    with projects.database.connect() as connection:
        operations = projects.database.records(connection, project_id, "image_operation", ImageOperation)
    assert len(operations) == 1 and operations[0].requested_count == 2


async def test_guest_image_edit_admission_charges_the_same_per_image_cost(projects, tmp_path):
    credits = CreditService(projects.database, guest_credits=40, cost_turn=10, cost_image=20)
    project_id, tool, context = await credited_image_tool(projects, tmp_path, credits)
    reference_id = upload(projects, project_id, "edit-credit-reference")
    source = generated_image(
        projects,
        project_id,
        reference_id,
        execution_id=tool.execution.execution_id,
    )
    assert (await tool.plan(context, {"images": [plan_item(width=40, height=20)]}))["status"] == "planned"

    admitted = tool.service.admit(
        CreateImages(
            purpose="cover",
            prompt="Make the background warmer",
            count=1,
            reference_version_ids=[source.asset_version_id],
            revises_version_id=source.asset_version_id,
        )
    )

    assert isinstance(admitted, tuple)
    assert credits.summary_for_account(username="guest", unlimited=False).used == 20
    assert image_credit_rows(projects)[0]["delta"] == -20


async def test_guest_image_admission_rejects_before_operation_or_provider_call(
    projects, tmp_path, monkeypatch
):
    credits = CreditService(projects.database, guest_credits=20, cost_turn=10, cost_image=20)
    project_id, tool, context = await credited_image_tool(projects, tmp_path, credits)
    assert (await tool.plan(context, {"images": [plan_item(width=40, height=20)]}))["status"] == "planned"
    with projects.database.connect(write=True) as connection:
        credits.charge_in_tx(
            connection,
            username="guest",
            unlimited=False,
            entry_id=f"turn:{project_id}:already-spent",
            cost=10,
            reason="execution_turn",
            project_id=project_id,
            execution_id=tool.execution.execution_id,
        )

    def unexpected_provider(**kwargs):
        pytest.fail("Insufficient image credits must stop before constructing a provider client")

    monkeypatch.setattr("canvas.application.creative.images.ImageClient", unexpected_provider)
    result = await tool.create(
        context,
        {
            "purpose": "cover",
            "prompt": "A green cup",
            "count": 1,
            "reference_version_ids": [],
        },
    )

    assert result["status"] == "limited"
    assert result["code"] == "insufficient_credits"
    assert result["remaining_credits"] == 10
    assert result["required_credits"] == 20
    assert "剩余 10 积分" in result["reason"]
    with projects.database.connect() as connection:
        assert projects.database.records(connection, project_id, "image_operation", ImageOperation) == []
    assert [row["reason"] for row in image_credit_rows(projects)] == ["execution_turn"]


async def test_concurrent_guest_image_admission_charges_and_inserts_once(projects, tmp_path):
    credits = CreditService(projects.database, guest_credits=100, cost_turn=10, cost_image=20)
    project_id, tool, context = await credited_image_tool(projects, tmp_path, credits)
    assert (await tool.plan(context, {"images": [plan_item(width=40, height=20, count=2)]}))[
        "status"
    ] == "planned"
    request = CreateImages(
        purpose="cover",
        prompt="A green cup",
        count=2,
        reference_version_ids=[],
    )
    barrier = threading.Barrier(2)

    def admit():
        barrier.wait()
        return tool.service.admit(request)

    first, second = await asyncio.gather(asyncio.to_thread(admit), asyncio.to_thread(admit))

    assert sum(isinstance(result, tuple) for result in (first, second)) == 1
    assert credits.summary_for_account(username="guest", unlimited=False).used == 40
    assert len(image_credit_rows(projects)) == 1
    with projects.database.connect() as connection:
        operations = projects.database.records(connection, project_id, "image_operation", ImageOperation)
    assert len(operations) == 1


async def test_admin_image_admission_bypasses_credit_ledger(projects, tmp_path):
    credits = CreditService(projects.database, guest_credits=0, cost_turn=10, cost_image=20)
    project_id, tool, context = await credited_image_tool(
        projects,
        tmp_path,
        credits,
        actor_role="admin",
        actor_username="admin",
    )
    assert (await tool.plan(context, {"images": [plan_item(width=40, height=20)]}))["status"] == "planned"
    admitted = tool.service.admit(
        CreateImages(
            purpose="cover",
            prompt="A green cup",
            count=1,
            reference_version_ids=[],
        )
    )

    assert isinstance(admitted, tuple)
    assert credits.summary_for_account(username="admin", unlimited=True).unlimited is True
    assert image_credit_rows(projects, "admin") == []
    with projects.database.connect() as connection:
        assert len(projects.database.records(connection, project_id, "image_operation", ImageOperation)) == 1


@pytest.mark.parametrize("interruption", ["timeout", "cancel"])
@pytest.mark.parametrize("edit", [False, True])
async def test_image_recovery_survives_interruption_and_restart(
    projects, tmp_path, monkeypatch, interruption, edit
):
    tool, context, arguments = await planned_operation(projects, tmp_path, edit=edit)
    downloads = 0
    submissions = []
    download_started = asyncio.Event()

    async def provider(request):
        nonlocal downloads
        if request.method == "POST":
            submissions.append(request)
            assert request.url.path.endswith("/images/edits" if edit else "/images/generations")
            return httpx.Response(
                200,
                headers={"x-request-id": "original-provider-request"},
                json={"data": [{"url": "https://result.invalid/original.png"}]},
            )
        assert request.method == "GET"
        assert "authorization" not in request.headers
        downloads += 1
        saved = await asyncio.to_thread(retained_operation, projects, tool.execution.project_id)
        assert saved.recovery_hash is not None
        recovery = ImageRecovery.model_validate_json(projects.content.read_blob(saved.recovery_hash))
        assert recovery.provider_request_id == "original-provider-request"
        if downloads == 1:
            download_started.set()
            if interruption == "timeout":
                raise httpx.ReadTimeout("Result exists but download timed out")
            await asyncio.Event().wait()
        return httpx.Response(200, content=png(40, 20), headers={"content-type": "image/png"})

    install_provider(monkeypatch, provider)
    first = asyncio.create_task(tool.create(context, arguments))
    await asyncio.wait_for(download_started.wait(), 5)
    if interruption == "cancel":
        first.cancel()
        with pytest.raises(asyncio.CancelledError):
            await first
    else:
        pending = await first
        assert pending["status"] == "download_pending" and pending["can_recover"] is True
        assert "完全相同" in pending["message"]
    saved = retained_operation(projects, tool.execution.project_id)
    assert saved.state == "unknown"
    assert saved.reason == ("cancelled" if interruption == "cancel" else "download_failed")
    assert saved.recovery_hash is not None and saved.asset_version_ids == []
    with projects.database.connect() as connection:
        pending = tool.service.operation_result(connection, saved)
    assert pending["status"] == "download_pending" and pending["can_recover"] is True
    fresh = restarted_tool(tool, projects)
    result = await fresh.create(context.model_copy(update={"run_id": "later-run"}), arguments)
    replay = await restarted_tool(tool, projects).create(context, arguments)
    assert result == replay
    assert result["status"] == "succeeded"
    assert result["can_recover"] is False
    assert len(submissions) == 1 and downloads == 2
    assert len(result["asset_version_ids"]) == 1
    final = retained_operation(projects, tool.execution.project_id)
    assert final.recovery_hash == saved.recovery_hash
    assert final.provider_request_id == "original-provider-request"
    with projects.database.connect() as connection:
        version = projects.version(connection, tool.execution.project_id, result["asset_version_ids"][0])
        assert (version.width, version.height) == (40, 20)
        assert fresh.service.projects.content.read(version)
        assert version.provenance["prompt"] == arguments["prompt"]
        if edit:
            original = projects.version(
                connection, tool.execution.project_id, arguments["revises_version_id"]
            )
            assert version.asset_id == original.asset_id
            assert version.parent_version_id == original.asset_version_id


async def test_cancellation_during_recovery_persistence_still_retains_original_response(
    projects, tmp_path, monkeypatch
):
    tool, context, arguments = await planned_operation(projects, tmp_path)
    submissions = 0
    downloads = 0
    saving = threading.Event()
    continue_saving = threading.Event()
    install = projects.content.install

    def delayed_install(data):
        if data.startswith(b'{"operation_id"'):
            saving.set()
            assert continue_saving.wait(5)
        return install(data)

    async def provider(request):
        nonlocal submissions, downloads
        if request.method == "POST":
            submissions += 1
            return httpx.Response(200, json={"data": [{"url": "https://result.invalid/image.png"}]})
        downloads += 1
        return httpx.Response(200, content=png(40, 20))

    install_provider(monkeypatch, provider)
    monkeypatch.setattr(projects.content, "install", delayed_install)
    first = asyncio.create_task(tool.create(context, arguments))
    assert await asyncio.to_thread(saving.wait, 5)
    first.cancel()
    continue_saving.set()
    with pytest.raises(asyncio.CancelledError):
        await first
    saved = retained_operation(projects, tool.execution.project_id)
    assert saved.recovery_hash is not None and saved.state == "unknown"
    assert downloads == 0
    recovered = await restarted_tool(tool, projects).create(context, arguments)
    assert recovered["status"] == "succeeded"
    assert submissions == 1 and downloads == 1


@pytest.mark.parametrize("rival_outcome", ["success", "timeout", "cancel"])
async def test_concurrent_image_recovery_installs_once_and_preserves_success(
    projects, tmp_path, monkeypatch, rival_outcome
):
    tool, context, arguments = await planned_operation(projects, tmp_path)
    submissions = 0
    recovering = False
    waiting = set()
    both_started = asyncio.Event()
    release_success = asyncio.Event()
    release_rival = asyncio.Event()

    async def provider(request):
        nonlocal submissions
        if request.method == "POST":
            submissions += 1
            return httpx.Response(200, json={"data": [{"url": "https://result.invalid/image.png"}]})
        if not recovering:
            raise httpx.ReadTimeout("Initial materialization failed")
        task = asyncio.current_task()
        assert task is not None
        name = task.get_name()
        waiting.add(name)
        if len(waiting) == 2:
            both_started.set()
        await (release_success if name == "successful-recovery" else release_rival).wait()
        if name == "rival-recovery" and rival_outcome == "timeout":
            raise httpx.ReadTimeout("A late download failure must not overwrite installed outputs")
        return httpx.Response(200, content=png(40, 20))

    install_provider(monkeypatch, provider)
    pending = await tool.create(context, arguments)
    assert pending["status"] == "download_pending" and pending["can_recover"] is True
    recovering = True
    successful = asyncio.create_task(
        restarted_tool(tool, projects).create(context, arguments), name="successful-recovery"
    )
    rival = asyncio.create_task(
        restarted_tool(tool, projects).create(context, arguments), name="rival-recovery"
    )
    await asyncio.wait_for(both_started.wait(), 5)
    release_success.set()
    result = await successful
    assert result["status"] == "succeeded"
    if rival_outcome == "cancel":
        rival.cancel()
        with pytest.raises(asyncio.CancelledError):
            await rival
    else:
        release_rival.set()
        assert await rival == result
    saved = retained_operation(projects, tool.execution.project_id)
    assert saved.state == "succeeded" and saved.reason is None
    assert saved.asset_version_ids == result["asset_version_ids"]
    assert submissions == 1
    snapshot = projects.snapshot(tool.execution.project_id)
    generated = [v for v in snapshot.asset_versions if v.provenance.get("operation_id") == saved.operation_id]
    assert len(generated) == 1
    assert await restarted_tool(tool, projects).create(context, arguments) == result


async def test_sdk_image_validation_rejects_request_before_submission(projects, tmp_path, monkeypatch):
    tool, context, arguments = await planned_operation(projects, tmp_path)
    configuration = tool.service.management.configuration(tool.execution.image_configuration_id)
    tool.service.management.configuration = lambda key: configuration.model_copy(
        update={"model_name": "dall-e-3"}
    )

    async def provider(request):
        pytest.fail("The SDK rejects unsupported native options before any paid request")

    install_provider(monkeypatch, provider)
    result = await tool.create(context, arguments)
    assert result["status"] == "failed" and result["reason"] == "invalid_request"
    replay = await restarted_tool(tool, projects).create(context, arguments)
    assert replay["status"] == "failed" and replay["reason"] == "invalid_request"
    saved = retained_operation(projects, tool.execution.project_id)
    assert saved.recovery_hash is None and saved.asset_version_ids == []


async def test_image_tool_runtime_reports_download_pending_and_recovers(projects, tmp_path, monkeypatch):
    tool, context, arguments = await planned_operation(projects, tmp_path)
    submissions = 0
    downloads = 0

    async def provider(request):
        nonlocal submissions, downloads
        if request.method == "POST":
            submissions += 1
            return httpx.Response(200, json={"data": [{"url": "https://result.invalid/image.png"}]})
        downloads += 1
        if downloads == 1:
            raise httpx.ReadTimeout("The first download failed")
        return httpx.Response(200, content=png(40, 20))

    install_provider(monkeypatch, provider)
    runtime = ToolRuntime()
    registered = tool.tool()
    pending = await runtime.execute(
        registered,
        ToolCall(call_id=context.call_id, tool_code=registered.descriptor.code, arguments=arguments),
        context,
    )
    assert pending.ok is True
    assert pending.output["status"] == "download_pending" and pending.output["can_recover"] is True
    assert "can_recover" in registered.descriptor.description
    assert "identical arguments" in registered.descriptor.description
    recovered_tool = restarted_tool(tool, projects).tool()
    recovered = await runtime.execute(
        recovered_tool,
        ToolCall(call_id="recover", tool_code=recovered_tool.descriptor.code, arguments=arguments),
        context.model_copy(update={"call_id": "recover"}),
    )
    assert recovered.ok is True and recovered.output["status"] == "succeeded"
    assert recovered.output["can_recover"] is False
    assert len(recovered.output["asset_version_ids"]) == 1
    assert submissions == 1 and downloads == 2
