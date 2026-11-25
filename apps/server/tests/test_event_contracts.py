import pytest
from canvas.contracts.events import ProjectEvent, RunEvent, product_change_adapter
from canvas.contracts.http.commands import CreateProject
from pleiad.events.message import MessageTextDeltaEvent
from pydantic import TypeAdapter, ValidationError


def test_product_change_requires_the_entity_model_selected_by_its_kind(projects):
    receipt = projects.create(CreateProject(command_id="create", title="Event contract"))
    project = projects.snapshot(receipt.result["project_id"]).project
    payload = {
        "source": "product",
        "sequence": 1,
        "project_id": project.project_id,
        "type": "project.created",
        "entity_id": project.project_id,
        "revision": project.revision,
        "entity_kind": "project",
        "entity": project.model_dump(mode="json"),
        "project": project.model_dump(mode="json"),
    }
    change = product_change_adapter.validate_python(payload)
    assert change.entity == project
    assert TypeAdapter(ProjectEvent).validate_python(payload) == change
    with pytest.raises(ValidationError):
        product_change_adapter.validate_python({**payload, "entity_kind": "message"})
    with pytest.raises(ValidationError):
        TypeAdapter(ProjectEvent).validate_python({**payload, "entity_kind": "message"})


def test_run_transport_preserves_the_original_message_event_type():
    delta = MessageTextDeltaEvent(
        run_id="run", agent_name="coordinator", step_id="step", message_id="message", delta="hello"
    )
    envelope = RunEvent(
        project_id="project", execution_id="execution", session_id="session", sequence=1, event=delta
    )
    restored = TypeAdapter(ProjectEvent).validate_json(envelope.model_dump_json())
    assert isinstance(restored, RunEvent)
    assert type(restored.event) is MessageTextDeltaEvent
    assert restored.event == delta
