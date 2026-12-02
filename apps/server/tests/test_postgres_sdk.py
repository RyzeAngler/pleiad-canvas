import asyncio
import os
from collections.abc import Iterator
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from canvas.infrastructure.persistence.pg_sdk import PostgresCollaborationStore, PostgresSessionStore
from pleiad.events.contracts import Event
from pleiad.orchestration.collaboration.contracts import CollaborationLimits
from pleiad.orchestration.collaboration.errors import CollaborationStorageError
from pleiad.orchestration.collaboration.state import CollaborationState, MemberRecord, MessageRecord
from pleiad.sessions.errors import SessionConflictError, SessionDataCorruptedError
from pleiad.sessions.input import InputEnvelope
from pleiad.sessions.records import RunReceipt, RunStart
from psycopg import Connection, sql


@pytest.fixture
def sdk_postgres() -> Iterator[tuple[str, str]]:
    conninfo = os.environ.get("CANVAS_TEST_POSTGRES_DSN")
    if not conninfo:
        pytest.skip("Set CANVAS_TEST_POSTGRES_DSN to run PostgreSQL integration tests.")
    schema = f"canvas_sdk_test_{uuid4().hex}"
    with Connection.connect(conninfo) as connection:
        connection.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
    try:
        yield conninfo, schema
    finally:
        with Connection.connect(conninfo) as connection:
            connection.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


def _input(input_id: str = "input") -> InputEnvelope:
    return InputEnvelope(input_id=input_id, kind="user", source="test", content="测试\x00内容")


async def _start(store: PostgresSessionStore, session_id: str, parent_run_id: str | None = None) -> RunStart:
    return await store.start(
        session_id,
        invocation_id="invocation",
        parameters_digest="a" * 64,
        input_ids=("input",),
        input_mode="batch",
        agent_id="test-agent",
        parent_run_id=parent_run_id,
    )


def _collaboration() -> CollaborationState:
    return CollaborationState(
        scope_id="project",
        root_member_id="root",
        revision=1,
        limits=CollaborationLimits(),
        members={
            "root": MemberRecord(
                member_id="root", session_id="session", profile_id="agent", title="协调者", depth=0
            )
        },
        messages={
            "input": MessageRecord(message_id="input", actor_id="root", member_id="root", envelope=_input())
        },
    )


async def test_first_session_write_and_duplicate_delivery_are_atomic(sdk_postgres: tuple[str, str]) -> None:
    conninfo, schema = sdk_postgres
    first = PostgresSessionStore(conninfo, schema=schema)
    second = PostgresSessionStore(conninfo, schema=schema)
    await asyncio.gather(asyncio.to_thread(first.initialize), asyncio.to_thread(second.initialize))

    receipts = await asyncio.gather(
        first.enqueue("session", _input()),
        second.enqueue("session", _input()),
        second.enqueue("session", _input("second")),
    )
    original, duplicate = sorted(receipts[:2], key=lambda receipt: receipt.duplicate)
    assert original.duplicate is False
    assert duplicate.duplicate is True
    assert duplicate.model_copy(update={"duplicate": False}) == original

    snapshot = await second.snapshot("session")
    assert snapshot.revision == 2
    assert tuple(record.sequence for record in snapshot.inputs) == (1, 2)
    assert {record.envelope for record in snapshot.inputs} == {_input(), _input("second")}


async def test_session_run_claim_is_idempotent_and_protects_active_history(
    sdk_postgres: tuple[str, str],
) -> None:
    conninfo, schema = sdk_postgres
    first = PostgresSessionStore(conninfo, schema=schema)
    second = PostgresSessionStore(conninfo, schema=schema)
    first.initialize()
    await first.enqueue("session", _input())

    claims = await asyncio.gather(_start(first, "session"), _start(second, "session"))
    original, duplicate = sorted(claims, key=lambda claim: claim.duplicate)
    assert original.duplicate is False
    assert duplicate.duplicate is True
    assert original.snapshot == duplicate.snapshot
    with pytest.raises(SessionConflictError, match="active or paused"):
        await second.delete("session")

    stored = await second.snapshot("session")
    assert stored.current_run_id == original.snapshot.run_id
    assert stored.inputs[0].run_id == original.snapshot.run_id


async def test_session_run_and_event_cursor_survive_store_reopen(sdk_postgres: tuple[str, str]) -> None:
    conninfo, schema = sdk_postgres
    store = PostgresSessionStore(conninfo, schema=schema)
    store.initialize()
    await store.enqueue("session", _input())
    run = (await _start(store, "session")).snapshot
    events = tuple(Event(kind=kind, run_id=run.run_id) for kind in ("run.started", "run.finished"))
    for event in events:
        await store.record_event(
            "session",
            run_id=run.run_id,
            expected_epoch=run.writer_epoch,
            expected_revision=run.revision,
            event=event,
        )
    receipt = RunReceipt(
        run_id=run.run_id,
        input_ids=run.input_ids,
        state="succeeded",
        final_output="已完成",
        completed_at=datetime.now(UTC),
    )
    await store.finish(
        "session", receipt=receipt, expected_epoch=run.writer_epoch, expected_revision=run.revision
    )

    reopened = PostgresSessionStore(conninfo, schema=schema)
    reopened.initialize()
    recovered = await reopened.run_for_invocation("session", "invocation")
    assert recovered is not None
    assert recovered.accepted_at == run.accepted_at
    assert recovered.receipt == receipt
    tail = await reopened.read_events("session", run.run_id, after_sequence=1)
    assert [(event.sequence, event.event_id, event.timestamp) for event in tail] == [
        (2, events[1].event_id, events[1].timestamp)
    ]
    await reopened.delete("session")
    assert (await store.snapshot("session")).revision == 0


async def test_session_descendants_include_recursive_child_runs(sdk_postgres: tuple[str, str]) -> None:
    conninfo, schema = sdk_postgres
    store = PostgresSessionStore(conninfo, schema=schema)
    store.initialize()
    for session_id in ("child", "grandchild", "independent"):
        await store.enqueue(session_id, _input())
    child = await _start(store, "child", parent_run_id="parent-run")
    await _start(store, "grandchild", parent_run_id=child.snapshot.run_id)
    await _start(store, "independent")

    assert await store.descendant_sessions(("parent-run",)) == ("child", "grandchild")


async def test_session_rejects_mismatched_journal_revision(sdk_postgres: tuple[str, str]) -> None:
    conninfo, schema = sdk_postgres
    store = PostgresSessionStore(conninfo, schema=schema)
    store.initialize()
    await store.enqueue("session", _input())
    with Connection.connect(conninfo) as connection:
        table = sql.Identifier(schema, "pleiad_session_journals")
        connection.execute(sql.SQL("UPDATE {} SET revision = revision + 1").format(table))

    with pytest.raises(SessionDataCorruptedError, match="identity or revision"):
        await store.enqueue("session", _input("second"))


async def test_collaboration_first_write_and_next_revision_have_one_winner(
    sdk_postgres: tuple[str, str],
) -> None:
    conninfo, schema = sdk_postgres
    first = PostgresCollaborationStore(conninfo, schema=schema)
    second = PostgresCollaborationStore(conninfo, schema=schema)
    first.initialize()
    state = _collaboration()
    assert await first.read(state.scope_id) is None
    for revision in (1, 2):
        candidate = state.model_copy(update={"revision": revision})
        results = await asyncio.gather(
            first.write(candidate), second.write(candidate), return_exceptions=True
        )
        assert results.count(None) == 1
        assert isinstance(next(result for result in results if result is not None), CollaborationStorageError)
        assert await second.read(state.scope_id) == candidate


async def test_collaboration_claim_fences_previous_owner_and_preserves_outbox(
    sdk_postgres: tuple[str, str],
) -> None:
    conninfo, schema = sdk_postgres
    first = PostgresCollaborationStore(conninfo, schema=schema)
    first.initialize()
    state = _collaboration()
    await first.write(state)
    reopened = PostgresCollaborationStore(conninfo, schema=schema)

    claims = await asyncio.gather(
        first.claim(state.scope_id, expected_epoch=1),
        reopened.claim(state.scope_id, expected_epoch=1),
        return_exceptions=True,
    )
    assert sum(isinstance(claim, CollaborationStorageError) for claim in claims) == 1
    owner = next(claim for claim in claims if isinstance(claim, CollaborationState))
    assert owner == state.model_copy(update={"owner_epoch": 2, "revision": 2})
    assert await reopened.read(state.scope_id) == owner
    with pytest.raises(CollaborationStorageError, match="stale"):
        await first.write(state.model_copy(update={"revision": 3}))

    delivered = owner.messages["input"].model_copy(update={"delivered": True})
    updated = owner.model_copy(update={"revision": 3, "messages": {"input": delivered}})
    await reopened.write(updated)
    assert await first.read(state.scope_id) == updated
