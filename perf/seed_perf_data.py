"""Seed production-scale skewed dataset (12,000+ records) for k6 load testing."""

from __future__ import annotations

import argparse
import json
import shutil
from pathlib import Path

from app.domains.model_settings.service import ModelManagement
from app.core.types import identity
from app.domains.conversations.models import Message
from app.domains.conversations.execution_models import Execution
from app.domains.projects.models import Project
from app.integrations.storage import ContentStore
from app.integrations.credentials import FileCredentials
from app.core.db.database import Database


def seed_perf_dataset(data_dir: Path, project_count: int = 200, hot_ratio: float = 0.05) -> dict:
    """Populate SQLite workspace with skewed hot/cold project records."""
    if data_dir.exists():
        shutil.rmtree(data_dir)
    data_dir.mkdir(parents=True, exist_ok=True)

    database = Database(data_dir / "product.sqlite3")
    database.initialize()
    content = ContentStore(data_dir / "content" / "sha256")
    ModelManagement(database, content, credentials=FileCredentials(data_dir)).initialize()

    hot_count = max(1, int(project_count * hot_ratio))
    hot_records_per_project = 600  # 10 * 600 = 6,000 (50% of 12,080)
    cold_records_per_project = 32  # 190 * 32 = 6,080 (50% of 12,080)

    hot_project_ids: list[str] = []
    cold_project_ids: list[str] = []
    total_records = 0

    for idx in range(1, project_count + 1):
        is_hot = idx <= hot_count
        project_id = f"project_perf_{idx:04d}"
        record_target = hot_records_per_project if is_hot else cold_records_per_project
        msg_count = record_target - 20
        exec_count = 20

        with database.connect(write=True) as conn:
            project = Project(
                project_id=project_id,
                title=f"{'热点' if is_hot else '常规'}压测项目-{idx:04d}",
                main_session_id=f"session_perf_{idx:04d}",
                chat_sequence=msg_count,
            )
            database.put(conn, "project", project_id, project)

            for m_idx in range(1, msg_count + 1):
                msg_id = f"msg_perf_{idx:04d}_{m_idx:04d}"
                exec_id = f"exec_perf_{idx:04d}_{min(m_idx, exec_count):04d}"
                message = Message(
                    message_id=msg_id,
                    project_id=project_id,
                    chat_sequence=m_idx,
                    role="user" if m_idx % 2 == 1 else "assistant",
                    text=f"压测消息内容 #{m_idx} ({'热点商品' if is_hot else '普通商品'})",
                    attachment_version_ids=[],
                    execution_id=exec_id,
                )
                database.put(conn, "message", msg_id, message)

            for e_idx in range(1, exec_count + 1):
                exec_id = f"exec_perf_{idx:04d}_{e_idx:04d}"
                execution = Execution(
                    execution_id=exec_id,
                    project_id=project_id,
                    state="succeeded",
                    message_id=f"msg_perf_{idx:04d}_{e_idx:04d}",
                    input_snapshot={"text": f"压测执行 {e_idx}"},
                    invocation_id=identity("inv"),
                )
                database.put(conn, "execution", exec_id, execution)

            database.emit(conn, project_id, "project.created", project_id, 1, {})

        total_records += msg_count + exec_count
        if is_hot:
            hot_project_ids.append(project_id)
        else:
            cold_project_ids.append(project_id)

    manifest = {
        "data_dir": str(data_dir.resolve()),
        "total_projects": project_count,
        "total_records": total_records,
        "hot_project_ids": hot_project_ids,
        "cold_project_ids": cold_project_ids,
    }
    manifest_path = Path(__file__).with_name("perf_seed_manifest.json")
    manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    return manifest


def main() -> None:
    """Parse CLI arguments and seed the performance database."""
    parser = argparse.ArgumentParser(description="Seed skewed performance test data.")
    parser.add_argument("--data-dir", type=Path, default=Path("/tmp/pleiad-canvas-perf"))
    parser.add_argument("--projects", type=int, default=200)
    args = parser.parse_args()
    manifest = seed_perf_dataset(args.data_dir, project_count=args.projects)
    print(
        f"Seeded {manifest['total_projects']} projects and {manifest['total_records']} records "
        f"({len(manifest['hot_project_ids'])} hot projects) in {manifest['data_dir']}"
    )


if __name__ == "__main__":
    main()
