"""Validate and compile the exact answers to one declared clarification surface."""

from dataclasses import dataclass
from typing import Protocol, cast

from pydantic import JsonValue, TypeAdapter

from app.core.types import Identifier, JsonMap
from app.domains.assets.models import ReferenceSlot
from app.domains.conversations.a2ui_catalog import (
    PERSON_LABELS,
    AnswerPath,
    AssetSlotPicker,
    ChoicePicker,
    InputComponent,
    TextField,
    answer_key,
)
from app.domains.projects.creative_models import PersonMode

ASSET_IDS = TypeAdapter(list[Identifier])


class BoundInputs(Protocol):
    """Expose the catalog's input fields without depending on surface persistence."""

    @property
    def inputs(self) -> dict[AnswerPath, InputComponent]:
        """Return the editable components by model path."""
        ...


@dataclass(frozen=True)
class ConfirmedAnswers:
    """Represent validated choices in the forms used by the UI and next turn."""

    text: str
    assets: dict[ReferenceSlot, list[str]]
    intent: JsonMap


def bound_values(
    surface: BoundInputs, values: JsonMap, *, allow_unused: bool = False
) -> dict[AnswerPath, JsonValue]:
    """Read declared leaves and optionally allow noninteractive model fields."""
    inputs = surface.inputs
    containers = {parts[:index] for parts in inputs for index in range(1, len(parts))}
    found: dict[AnswerPath, JsonValue] = {}

    def read(node: JsonMap, prefix: AnswerPath = ()) -> None:
        for name, value in node.items():
            parts = (*prefix, name)
            if parts in inputs:
                found[parts] = value
            elif parts in containers:
                if not isinstance(value, dict):
                    raise ValueError(f"Expected an answer object at /{'/'.join(parts)}")
                read(value, parts)
            elif not allow_unused:
                raise ValueError(f"Undeclared clarification answer: /{'/'.join(parts)}")

    read(values)
    return found


def bound_defaults(surface: BoundInputs, values: JsonMap) -> JsonMap:
    """Project model defaults to the exact nested values a card can confirm."""
    result: JsonMap = {}
    for parts, value in bound_values(surface, values, allow_unused=True).items():
        parent = result
        for key in parts[:-1]:
            child = parent.setdefault(key, {})
            if not isinstance(child, dict):
                raise ValueError("An answer cannot contain another binding")
            parent = child
        parent[parts[-1]] = value
    return result


def choice_answers(component: ChoicePicker, value: JsonValue, *, require_answers: bool) -> list[str]:
    """Validate exact choice keys and bounded optional custom text."""
    if component.selectionMode == "single":
        selected = [] if value is None or value == "" else [value]
    elif isinstance(value, list):
        selected = value
    elif value is None:
        selected = []
    else:
        raise ValueError(f"{component.id} requires a choice list")
    if require_answers and component.required and not selected:
        raise ValueError(f"{component.label}需要选择")
    limit = 6 if answer_key(component.bind) == "channels" else 12
    if component.selectionMode == "single":
        limit = 1
    valid_options = {option.value for option in component.options}
    if len(selected) > limit or any(
        not isinstance(item, str)
        or not item.strip()
        or item.strip() != item
        or len(item) > 120
        or (not component.allowCustom and item not in valid_options)
        for item in selected
    ):
        raise ValueError(f"{component.id} contains an invalid choice")
    choices = cast(list[str], selected)
    if len(set(choices)) != len(choices):
        raise ValueError(f"{component.id} contains duplicate choices")
    return choices


def validate_values(
    surface: BoundInputs, values: JsonMap, *, require_answers: bool = True
) -> ConfirmedAnswers:
    """Validate answer shape and compile typed intent, asset references and user labels."""
    provided = bound_values(surface, values)
    lines: list[str] = []
    assets: dict[ReferenceSlot, list[str]] = {}
    intent: JsonMap = {}
    for parts, component in surface.inputs.items():
        value = provided.get(parts)
        label: str | None = None
        key = answer_key(component.bind)
        if isinstance(component, ChoicePicker):
            selected = choice_answers(component, value, require_answers=require_answers)
            labels = {option.value: option.label for option in component.options}
            if selected:
                label = "、".join(labels.get(choice, choice) for choice in selected)
                if key == "person_mode":
                    canonical_label = PERSON_LABELS[cast(PersonMode, selected[0])]
                    if label != canonical_label:
                        label = f"{label}（{canonical_label}）"
                    intent[key] = selected[0]
                elif key == "channels":
                    intent[key] = list(selected)
                elif key in {"aspect_ratio", "text_overlay_preference"}:
                    intent[key] = selected[0]
        elif isinstance(component, TextField):
            if value is not None and (not isinstance(value, str) or len(value) > component.maxLength):
                raise ValueError(f"{component.id} contains invalid text")
            label = value.strip() if isinstance(value, str) else ""
            if require_answers and component.required and not label:
                raise ValueError(f"{component.label}需要填写")
        elif isinstance(component, AssetSlotPicker):
            selected = [] if value is None else ASSET_IDS.validate_python(value, strict=True)
            if len(selected) > component.maxFiles or len(set(selected)) != len(selected):
                raise ValueError(f"{component.id} contains too many or duplicate images")
            current = assets.setdefault(component.referenceKind, [])
            current.extend(version_id for version_id in selected if version_id not in current)
            if selected:
                label = f"已补充 {len(selected)} 张"
        elif value is not None:
            if type(value) is not bool:
                raise ValueError(f"{component.id} requires a boolean")
            label = "是" if value else "否"

        if label:
            lines.append(f"{component.label}：{label}")
    if sum(map(len, assets.values())) > 12:
        raise ValueError("A clarification can confirm at most 12 images")
    text = "\n".join(["已确认创作要求", *lines])
    if len(text) > 20000:
        raise ValueError("The confirmation text exceeds the message limit")
    return ConfirmedAnswers(text, assets, intent)
