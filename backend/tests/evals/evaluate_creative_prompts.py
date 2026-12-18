"""Opt-in real-model evaluation in an isolated workspace; image spending is explicit."""

import argparse
import asyncio
import json
import tempfile
from pathlib import Path

from pleiad.runtime.limits import RunLimits
from pleiad.tools.base import FunctionTool

from app.agents.prompts import PROMPT_REVISION
from app.agents.runtime.coordinator import Coordinator
from app.agents.runtime.host import Owner
from app.agents.tools.deliveries import delivery_tool
from app.agents.tools.images import ImageTools
from app.core.config import Settings
from app.core.db.database import Database
from app.domains.assets.resolver import ProjectImageResolver
from app.domains.conversations.creative_service import current_brief
from app.domains.conversations.execution_models import Execution
from app.domains.deliveries.service import Deliveries
from app.domains.model_settings.service import ModelManagement
from app.domains.projects.commands import CreateProject, SendMessage
from app.domains.projects.service import Projects
from app.integrations.storage import ContentStore
from tests.evals.evaluate_prompts import RecordingModel
from tests.evals.paths import evaluation_directory


async def evaluate(args: argparse.Namespace) -> bool:
    """Keep real credentials in the existing resolver and all evaluation data in temp storage."""
    management = ModelManagement(
        Database(args.workspace / "product.sqlite3"), ContentStore(args.workspace / "content" / "sha256")
    )
    configs = {role: management.active(role) for role in ("text", "vision", "image")}
    if any(config is None for config in configs.values()):
        raise RuntimeError("Configure text, vision and image roles before evaluation")
    traces: list[dict] = []
    report: dict = {
        "prompt_revision": PROMPT_REVISION,
        "isolated": True,
        "real_image_generation": args.images,
        "turns": [],
    }
    args.output.mkdir(parents=True, exist_ok=True)

    def lookup(execution: Execution) -> tuple[RecordingModel, RunLimits]:
        config = management.configuration(execution.model_configuration_id)
        model = RecordingModel(
            provider="volcengine" if config.api_type == "volcengine_chat" else "openai",
            model=config.model_name,
            api_key=management.credential(config),
            base_url=config.base_url,
            timeout_seconds=min(config.timeout_seconds, 120),
            max_retries=0,
            image_input="supported" if config.role == "vision" else "unsupported",
            provider_options={"extra_body": {"thinking": {"type": "disabled"}}}
            if config.api_type == "volcengine_chat"
            else None,
        )
        model.traces = traces
        return model, RunLimits(max_model_steps=30, max_response_output_tokens=4096)

    with tempfile.TemporaryDirectory(prefix="canvas-creative-live-") as directory:
        root = Path(directory)
        database = Database(root / "product.sqlite3")
        database.initialize()
        projects = Projects(database, ContentStore(root / "content" / "sha256"))
        project_id = projects.create(CreateProject(command_id="create", title="创作决策隔离评测")).result[
            "project_id"
        ]
        prepared = projects.content.prepare(args.reference.read_bytes(), "image/png")
        uploaded = projects.upload(project_id, "reference", prepared)
        reference_id = uploaded.result["asset_version"]["asset_version_id"]
        deliveries = Deliveries(projects)

        def images(execution: Execution) -> tuple[FunctionTool, ...]:
            if not args.images:
                return ()
            bound = ImageTools(management, execution, ProjectImageResolver(projects, project_id))
            return bound.plan_tool(), bound.tool()

        coordinator = Coordinator(
            projects,
            None,
            model_lookup=lookup,
            image_tool=images,
            delivery_tool=lambda execution: delivery_tool(deliveries, execution),
        )
        owner = Owner(projects, coordinator)
        turns = [
            (
                "clarify",
                "这款羽绒服准备上新，帮我做一套适合商品页和小红书发布的宣传图文。"
                "整体简洁、有质感，带一点冬日城市通勤的生活感，衣服颜色、版型和细节保持原样。",
                [reference_id],
            )
        ]
        if args.images:
            turns.append(
                (
                    "produce",
                    "这次先做商品详情页首屏，只要1张1024×1024的方图。纯商品展示，不要任何人物。"
                    "保留原衣服颜色和细节，浅灰背景带一点冷调冬日自然光。上方留出干净的标题区，"
                    "衣服在下方完整展示。图上只放标题‘冬日的一抹蓝’，不要副标题、卖点或发布正文。",
                    [],
                )
            )
        try:
            for name, text, attachments in turns:
                start = len(traces)
                projects.send(
                    project_id,
                    SendMessage(command_id=name, text=text, attachment_version_ids=attachments),
                    bind_model=lambda connection: (
                        configs["text"].configuration_id,
                        configs["text"].binding_fingerprint,
                    ),
                    bind_vision=lambda connection: (
                        configs["vision"].configuration_id,
                        configs["vision"].binding_fingerprint,
                    ),
                    bind_image=lambda connection: (
                        configs["image"].configuration_id,
                        configs["image"].binding_fingerprint,
                    ),
                )
                await asyncio.wait_for(
                    owner.execute(projects.snapshot(project_id).executions[-1]), timeout=600
                )
                snapshot = projects.snapshot(project_id)
                brief = current_brief(projects, project_id)
                calls = [call["name"] for trace in traces[start:] for call in trace["calls"].values()]
                check = (
                    snapshot.executions[-1].state == "waiting_input" and "create_images" not in calls
                    if name == "clarify"
                    else bool(snapshot.deliveries)
                )
                item = {
                    "name": name,
                    "passed": check,
                    "state": snapshot.executions[-1].state,
                    "answer": snapshot.messages[-1].text,
                    "calls": calls,
                    "brief": None if brief is None else brief.model_dump(mode="json"),
                    "tasks": [task.model_dump(mode="json") for task in snapshot.agent_tasks],
                    "traces": traces[start:],
                }
                report["turns"].append(item)
                for delivery in snapshot.deliveries:
                    for artwork in delivery.artworks:
                        data = deliveries.render(project_id, delivery.delivery_id, artwork.artwork_id)
                        (args.output / f"{artwork.artwork_id}.png").write_bytes(data)
                (args.output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
                print(
                    json.dumps(
                        {"turn": name, "passed": check, "state": item["state"], "calls": calls},
                        ensure_ascii=False,
                    ),
                    flush=True,
                )
                if not check:
                    break
        finally:
            snapshot = projects.snapshot(project_id)
            report["traces"] = traces
            report["final_executions"] = [item.model_dump(mode="json") for item in snapshot.executions]
            for version in snapshot.asset_versions:
                if version.role in {"generated", "preview"}:
                    (args.output / f"{version.role}-{version.asset_version_id}.png").write_bytes(
                        projects.content.read(version)
                    )
            (args.output / "report.json").write_text(json.dumps(report, ensure_ascii=False, indent=2))
            await coordinator.close()
    return all(turn["passed"] for turn in report["turns"]) and bool(report["turns"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="Allow configured real text and vision calls")
    parser.add_argument("--images", action="store_true", help="Also generate and review one real image")
    parser.add_argument("--workspace", type=Path, default=Settings.load().workspace)
    parser.add_argument("--reference", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=evaluation_directory("creative-prompts"))
    options = parser.parse_args()
    if not options.live:
        parser.error("Use --live to explicitly enable provider usage")
    raise SystemExit(0 if asyncio.run(evaluate(options)) else 1)
