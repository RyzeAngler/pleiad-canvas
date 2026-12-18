"""Persist validated clarification surfaces and their user confirmation provenance."""

from typing import Literal, Self

from pydantic import Field, model_validator

from app.core.types import Identifier, JsonMap, Record, now
from app.domains.conversations.a2ui_catalog import (
    ActionId,
    AnswerPath,
    AssetSlotPicker,
    Button,
    ChoicePicker,
    Column,
    Component,
    DisplayText,
    InputComponent,
    Row,
    TextField,
    Toggle,
    answer_key,
    path,
    validate_intent_binding,
)
from app.domains.conversations.a2ui_values import bound_defaults, bound_values, validate_values

type SurfaceState = Literal["open", "submitted", "superseded", "dismissed"]


class SurfaceDefinition(Record):
    """Describe a complete renderable surface without granting persistence authority."""

    catalog_id: Literal["pleiad.canvas.clarification.v1"] = "pleiad.canvas.clarification.v1"
    title: DisplayText
    root_id: Identifier
    components: list[Component] = Field(min_length=1, max_length=40)
    data_model: JsonMap = Field(default_factory=dict)

    @property
    def inputs(self) -> dict[AnswerPath, InputComponent]:
        """Index editable component bindings by their tokenized object path."""
        return {
            path(component.bind): component
            for component in self.components
            if isinstance(component, (ChoicePicker, TextField, Toggle, AssetSlotPicker))
        }

    @property
    def actions(self) -> set[ActionId]:
        """Read the actual actions rendered by the surface."""
        return {component.actionId for component in self.components if isinstance(component, Button)}

    @property
    def defaults(self) -> JsonMap:
        """Expose the portion of the data model that the user can confirm."""
        return bound_defaults(self, self.data_model)

    @model_validator(mode="after")
    def validate_catalog(self) -> Self:
        """Enforce a single rooted tree and safe, unambiguous bindings and defaults."""
        components = {component.id: component for component in self.components}
        if len(components) != len(self.components):
            raise ValueError("Component IDs must be unique")
        if not isinstance(components.get(self.root_id), (Column, Row)):
            raise ValueError("The root must be a layout component")

        visited: set[str] = set()

        def visit(component_id: str) -> None:
            if component_id not in components or component_id in visited:
                raise ValueError("Layout references must form a tree without missing or repeated children")
            visited.add(component_id)
            component = components[component_id]
            if isinstance(component, (Column, Row)):
                for child_id in component.children:
                    visit(child_id)

        visit(self.root_id)
        if visited != set(components):
            raise ValueError("Every component must be reachable from the root")

        inputs = self.inputs
        if len(inputs) != sum(
            isinstance(component, (ChoicePicker, TextField, Toggle, AssetSlotPicker))
            for component in self.components
        ):
            raise ValueError("Input bindings must be unique")
        canonical_fields: set[str] = set()
        for parts, component in inputs.items():
            key = answer_key(component.bind)
            if key in {"person_mode", "channels", "text_overlay_preference", "aspect_ratio", "product_notes"}:
                if key in canonical_fields:
                    raise ValueError("Each creative intent may be confirmed only once")
                canonical_fields.add(key)
            if any(parts[:index] in inputs for index in range(1, len(parts))):
                raise ValueError("Input bindings cannot contain other input bindings")
            if any(token in {"__proto__", "constructor", "prototype"} for token in parts):
                raise ValueError("Reserved object keys cannot be bound")
            validate_intent_binding(component)

        if not self.actions.intersection({"submit_clarification", "use_defaults"}) or not inputs:
            raise ValueError("Clarification needs input and a confirmation action")
        model_defaults = self.defaults
        bound = bound_values(self, model_defaults)
        for parts, component in inputs.items():
            if answer_key(component.bind) == "product_notes" and bound.get(parts):
                raise ValueError("Product notes cannot be prefilled by the agent")
        validate_values(self, model_defaults, require_answers="use_defaults" in self.actions)
        return self


class A2UISurface(SurfaceDefinition):
    """Persist the originating execution, revisions, and confirmed user input."""

    surface_id: Identifier
    project_id: Identifier
    execution_id: Identifier
    revision: int = Field(default=1, ge=1)
    state: SurfaceState = "open"
    submitted_values: JsonMap | None = None
    submitted_message_id: Identifier | None = None
    created_at: str = Field(default_factory=now)

    @model_validator(mode="after")
    def validate_submission(self) -> Self:
        """Keep confirmed answers and their user message in the same state."""
        if self.state == "submitted":
            if self.submitted_values is None or self.submitted_message_id is None:
                raise ValueError("A submitted surface needs confirmed answers and a user message")
        elif self.submitted_values is not None or self.submitted_message_id is not None:
            raise ValueError("Only a submitted surface can carry confirmed answers")
        return self


class SurfaceSubmission(Record):
    """Retain the exact card action and the original turn in the user message."""

    surface_id: Identifier
    execution_id: Identifier
    action_id: Literal["submit_clarification", "use_defaults"]
    values: JsonMap
