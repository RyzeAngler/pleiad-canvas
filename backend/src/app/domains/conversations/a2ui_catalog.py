"""Typed declarations and validation for the Canvas clarification catalog."""

from typing import Annotated, Literal, Self, get_args

from pydantic import Field, StrictBool, StringConstraints, model_validator

from app.core.types import Identifier, Record
from app.domains.assets.models import ReferenceSlot
from app.domains.projects.creative_models import AspectRatio, PersonMode, TextOverlayPreference

type ActionId = Literal["submit_clarification", "use_defaults", "dismiss"]
type Binding = Annotated[str, StringConstraints(pattern=r"^(/[a-zA-Z0-9_-]+)+$", max_length=160)]
type DisplayText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
type OptionValue = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
type AnswerPath = tuple[str, ...]

PERSON_LABELS: dict[PersonMode, str] = {
    "none": "无人物",
    "hands_only": "仅手部",
    "body_without_face": "不露脸",
    "model_with_face": "露脸模特",
}
PERSON_OPTION_LABELS = {
    "none": {"无人物", "不需要人物"},
    "hands_only": {"仅手部", "仅手部互动"},
    "body_without_face": {"不露脸", "不露脸穿搭"},
    "model_with_face": {"露脸模特"},
}
OVERLAY_VALUES = set(get_args(TextOverlayPreference.__value__))
ASPECT_RATIOS = set(get_args(AspectRatio.__value__))


class ComponentBase(Record):
    """Identify an element within one surface."""

    id: Identifier


class Column(ComponentBase):
    """Stack children vertically."""

    type: Literal["Column"]
    children: list[Identifier] = Field(max_length=40)
    gap: Literal["sm", "md"] = "md"


class Row(ComponentBase):
    """Arrange children horizontally."""

    type: Literal["Row"]
    children: list[Identifier] = Field(max_length=40)
    gap: Literal["sm", "md"] = "md"


class Text(ComponentBase):
    """Render plain instructional text."""

    type: Literal["Text"]
    text: DisplayText
    variant: Literal["title", "subtitle", "body", "caption"] = "body"


class Divider(ComponentBase):
    """Separate groups within a surface."""

    type: Literal["Divider"]


class ChoiceOption(Record):
    """Give a choice a stable submitted value and a readable label."""

    value: OptionValue
    label: DisplayText
    description: DisplayText | None = None
    recommended: StrictBool = False


class ChoicePicker(ComponentBase):
    """Select one or several options at a declared model path."""

    type: Literal["ChoicePicker"]
    label: DisplayText
    description: DisplayText | None = None
    selectionMode: Literal["single", "multiple"]
    bind: Binding
    required: StrictBool = False
    allowCustom: StrictBool = False
    customPlaceholder: DisplayText | None = None
    options: list[ChoiceOption] = Field(min_length=1, max_length=12)

    @model_validator(mode="after")
    def validate_options(self) -> Self:
        """Reject ambiguous values and labels."""
        if len({option.value for option in self.options}) != len(self.options):
            raise ValueError("Choice values must be unique")
        if len({option.label for option in self.options}) != len(self.options):
            raise ValueError("Choice labels must be unique")
        return self


class TextField(ComponentBase):
    """Collect bounded plain text."""

    type: Literal["TextField"]
    label: DisplayText
    placeholder: DisplayText | None = None
    multiline: StrictBool = False
    bind: Binding
    required: StrictBool = False
    maxLength: int = Field(default=500, ge=1, le=2000, strict=True)


class Toggle(ComponentBase):
    """Collect a boolean at a declared model path."""

    type: Literal["Toggle"]
    label: DisplayText
    description: DisplayText | None = None
    bind: Binding


class AssetSlotPicker(ComponentBase):
    """Select exact image versions with a declared reference role."""

    type: Literal["AssetSlotPicker"]
    label: DisplayText
    description: DisplayText | None = None
    referenceKind: ReferenceSlot
    maxFiles: int = Field(default=2, ge=1, le=6, strict=True)
    bind: Binding

    @model_validator(mode="after")
    def validate_slot_capacity(self) -> Self:
        """Keep each slot within its project setup capacity."""
        if self.referenceKind != "product" and self.maxFiles > 4:
            raise ValueError("Person and style slots may accept at most four images")
        return self


class Button(ComponentBase):
    """Expose only supported user actions."""

    type: Literal["Button"]
    label: DisplayText
    variant: Literal["primary", "secondary", "ghost"]
    actionId: ActionId


type Component = Annotated[
    Column | Row | Text | Divider | ChoicePicker | TextField | Toggle | AssetSlotPicker | Button,
    Field(discriminator="type"),
]
type InputComponent = ChoicePicker | TextField | Toggle | AssetSlotPicker


def path(pointer: Binding) -> AnswerPath:
    """Split a JSON Pointer from the catalog's object-key subset of RFC 6901."""
    return tuple(pointer.split("/")[1:])


def answer_key(pointer: Binding) -> str | None:
    """Identify bindings with predefined creative intent meanings."""
    parts = path(pointer)
    if len(parts) == 1 or (len(parts) == 2 and parts[0] == "answers"):
        return "text_overlay_preference" if parts[-1] == "text_overlay" else parts[-1]
    return None


def validate_intent_binding(component: InputComponent) -> None:
    """Constrain predefined creative intents to compatible choice controls."""
    key = answer_key(component.bind)
    allowed = {
        "person_mode": set(PERSON_LABELS),
        "text_overlay_preference": OVERLAY_VALUES,
        "aspect_ratio": ASPECT_RATIOS,
    }
    if key == "product_notes":
        if not isinstance(component, TextField):
            raise ValueError("Product notes require plain text supplied by the user")
        return
    if key not in {*allowed, "channels"}:
        return
    if not isinstance(component, ChoicePicker):
        raise ValueError(f"{key} must be a choice picker")
    if key == "channels":
        if component.selectionMode != "multiple" or len(component.options) > 6:
            raise ValueError("Channels require a choice picker for up to six channels")
    elif (
        component.selectionMode != "single"
        or component.allowCustom
        or any(option.value not in allowed[key] for option in component.options)
    ):
        raise ValueError(f"Invalid options for {key}")

    if key == "person_mode" and any(
        option.label not in PERSON_OPTION_LABELS[option.value] for option in component.options
    ):
        raise ValueError("Person choices must use explicit person mode labels")
