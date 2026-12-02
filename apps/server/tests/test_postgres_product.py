import os
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from canvas.application.credits.service import CreditService
from canvas.application.projects.service import Projects
from canvas.contracts.http.commands import CreateProject, SendMessage
from canvas.domain.errors import CanvasError
from canvas.infrastructure.content.store import ContentStore
from canvas.infrastructure.persistence.database import Database
from canvas.infrastructure.persistence.model_settings import ModelSettingsRepository
from canvas.infrastructure.persistence.postgres import PostgresEngine
from psycopg import connect, sql


@pytest.fixture
def postgres_database(tmp_path):
    dsn = os.environ.get("CANVAS_TEST_POSTGRES_DSN")
    if dsn is None:
        pytest.skip("CANVAS_TEST_POSTGRES_DSN is required for PostgreSQL integration tests")
    schema = f"canvas_test_product_{uuid4().hex}"
    database = Database(tmp_path / "product.sqlite3", engine=PostgresEngine(dsn, schema=schema))
    try:
        yield database
    finally:
        with connect(dsn) as connection:
            connection.execute(sql.SQL("DROP SCHEMA IF EXISTS {} CASCADE").format(sql.Identifier(schema)))


@pytest.fixture
def postgres_projects(postgres_database):
    postgres_database.initialize()
    content = ContentStore(postgres_database.workspace / "content")
    return Projects(postgres_database, content)


def test_postgres_bootstrap_is_idempotent_under_concurrency(postgres_database):
    barrier = Barrier(2, timeout=5)

    def initialize():
        barrier.wait()
        postgres_database.initialize()

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(initialize)
        second = pool.submit(initialize)
        first.result(timeout=10)
        second.result(timeout=10)

    with postgres_database.connect() as connection:
        assert postgres_database.watermark(connection) == 0
    assert not postgres_database.path.exists()


def test_postgres_concurrent_command_retries_commit_one_project_and_event(postgres_projects):
    barrier = Barrier(2, timeout=5)
    command = CreateProject(command_id="create_same", title="产品画册 ? 100% '现场'")

    def create():
        barrier.wait()
        return postgres_projects.create(command)

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(create)
        second = pool.submit(create)
        results = [first.result(timeout=10), second.result(timeout=10)]

    assert sorted(receipt.duplicate for receipt in results) == [False, True]
    assert results[0].result == results[1].result
    assert results[0].event_sequence == results[1].event_sequence == 1
    project_id = results[0].result["project_id"]
    assert postgres_projects.snapshot(project_id).project.title == command.title
    assert [event.sequence for event in postgres_projects.database.events(0, project_id)] == [1]


def test_postgres_snapshot_does_not_advance_mid_read(postgres_projects):
    database = postgres_projects.database
    with database.connect() as snapshot:
        assert snapshot.in_transaction
        assert database.watermark(snapshot) == 0
        accepted = postgres_projects.create(CreateProject(command_id="create", title="产品画册"))
        assert accepted.event_sequence == 1
        assert database.watermark(snapshot) == 0
        assert database.all_projects(snapshot) == []

    with database.connect() as current:
        assert database.watermark(current) == 1
        assert [item.project_id for item in database.all_projects(current)] == [accepted.result["project_id"]]
    assert [event.sequence for event in database.events(0, None)] == [1]


def test_postgres_command_failure_rolls_back_credits_events_and_receipt(postgres_projects):
    database = postgres_projects.database
    created = postgres_projects.create(CreateProject(command_id="create", title="产品画册"))
    project_id = created.result["project_id"]
    credits = CreditService(database)

    def mutate(connection):
        credits.charge_in_tx(
            connection,
            username="guest",
            unlimited=False,
            entry_id="charge",
            cost=10,
            reason="test",
            project_id=project_id,
        )
        database.emit(connection, project_id, "project.updated", project_id, 2, {})
        raise RuntimeError("interrupt after event allocation")

    with pytest.raises(RuntimeError, match="interrupt after event allocation"):
        database.command("charge_rollback", "test", {}, mutate)

    assert credits.summary_for_account(username="guest", unlimited=False).used == 0
    assert database.events(created.event_sequence, project_id) == []
    with pytest.raises(CanvasError) as error:
        database.receipt("charge_rollback")
    assert error.value.code == "resource_not_found"


def test_postgres_pages_messages_and_counts_queued_execution(postgres_projects):
    created = postgres_projects.create(CreateProject(command_id="create", title="产品画册"))
    project_id = created.result["project_id"]
    for number in (1, 2):
        postgres_projects.send(
            project_id,
            SendMessage(command_id=f"send_{number}", text=f"第 {number} 条消息", attachment_version_ids=[]),
        )
    with postgres_projects.database.connect() as connection:
        assert postgres_projects.database.queued_execution_count(connection) == 2
    assert [item["text"] for item in postgres_projects.messages(project_id, after=1, limit=1)["items"]] == [
        "第 2 条消息"
    ]


@pytest.mark.parametrize("project_fixture", ["projects", "postgres_projects"], ids=["sqlite", "postgres"])
def test_json_projections_preserve_message_nul_and_literal_escape(project_fixture, request):
    projects = request.getfixturevalue(project_fixture)
    created = projects.create(CreateProject(command_id="create", title="产品画册"))
    project_id = created.result["project_id"]
    text = "含有\x00和字面量 \\u0000 的输入"
    projects.send(project_id, SendMessage(command_id="send_nul", text=text, attachment_version_ids=[]))
    projects.send(project_id, SendMessage(command_id="send_next", text="后续消息", attachment_version_ids=[]))

    assert [item["text"] for item in projects.messages(project_id, after=0, limit=2)["items"]] == [
        text,
        "后续消息",
    ]
    with projects.database.connect() as connection:
        assert projects.database.queued_execution_count(connection) == 2


def test_postgres_model_settings_preserve_test_order_and_digest_key(postgres_database):
    postgres_database.initialize()
    repository = ModelSettingsRepository()
    with postgres_database.connect(write=True) as connection:
        repository.initialize(connection)
        digest = repository.digest_key(connection)
        repository.add_test(connection, "text_first", "text", {"state": "passed"})
        queued = {"state": "queued", "message": "queue\x00 \\u0000"}
        repository.add_test(connection, "vision_second", "vision", queued)
        repository.add_test(connection, "text_third", "text", {"state": "retrying_preview"})

    postgres_database.initialize()
    with postgres_database.connect(write=True) as connection:
        repository.initialize(connection)
        assert repository.digest_key(connection) == digest
        assert repository.get_role(connection, "vision") == {"revision": 1, "draft": None, "active": None}
        assert repository.tests(connection, limit=2) == [
            {"state": "retrying_preview"},
            queued,
        ]
        assert repository.tests(connection, "text") == [
            {"state": "retrying_preview"},
            {"state": "passed"},
        ]
        assert set(repository.pending_tests(connection)) == {"vision_second", "text_third"}
