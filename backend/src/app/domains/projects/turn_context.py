"""Build durable creative input from the user's project defaults and turn decisions."""

from typing import cast

from app.core.types import JsonMap
from app.domains.assets.models import AssetVersion, ReferenceKind
from app.domains.projects.creative_models import UserDecisionSource
from app.domains.projects.models import ProjectSetup, TurnOverrides

SETUP_INTENT_FIELDS = {
    "person_mode": "default_person_mode",
    "channels": "default_channels",
    "text_overlay_preference": "text_overlay_preference",
    "default_prompt": "default_prompt",
    "brand_constraints": "brand_constraints",
    "product_notes": "product_notes",
}


def creative_context(
    setup: ProjectSetup | None,
    overrides: TurnOverrides | None,
    override_source: UserDecisionSource,
    original_snapshot: JsonMap,
) -> JsonMap:
    """Resolve selected values and retain exact provenance separately from effective defaults."""
    setup_values = {} if setup is None else setup.model_dump(mode="json")
    selected: JsonMap = {
        field: setup_values[key] for field, key in SETUP_INTENT_FIELDS.items() if key in setup_values
    }
    sources: JsonMap = {
        field: setup.sources[key].model_dump(mode="json")
        for field, key in SETUP_INTENT_FIELDS.items()
        if setup is not None and key in setup.sources
    }
    original_overrides = original_snapshot.get("turn_overrides")
    effective_overrides: JsonMap = dict(original_overrides) if isinstance(original_overrides, dict) else {}
    original_sources = original_snapshot.get("creative_intent_sources")
    if isinstance(original_sources, dict):
        sources.update(
            {field: original_sources[field] for field in effective_overrides if field in original_sources}
        )
    if overrides is not None:
        new_overrides = overrides.model_dump(mode="json", exclude_none=True)
        effective_overrides.update(new_overrides)
        sources.update({field: override_source.model_dump(mode="json") for field in new_overrides})
    selected.update(effective_overrides)
    return {
        "project_setup": None if setup is None else setup_values,
        "turn_overrides": effective_overrides,
        "creative_intent": selected,
        "creative_intent_sources": sources,
    }


def image_descriptor(version: AssetVersion) -> JsonMap:
    """Describe immutable pixels in the SDK ImageReference shape."""
    return {
        "reference": version.asset_version_id,
        "sha256": version.content_hash,
        "mime": version.mime,
        "width": version.width,
        "height": version.height,
    }


def reference_descriptor(version: AssetVersion, *, kind: ReferenceKind, source: str) -> JsonMap:
    """Describe the purpose of exact pixels without changing the SDK image format."""
    return {
        **image_descriptor(version),
        "asset_id": version.asset_id,
        "reference_kind": kind,
        "source": source,
    }


def indexed_references(snapshot: JsonMap) -> dict[str, JsonMap]:
    """Look up frozen labeled references by exact version identity."""
    references = snapshot.get("reference_images")
    if not isinstance(references, list):
        return {}
    return {
        cast(str, image["reference"]): image
        for image in references
        if isinstance(image, dict) and isinstance(image.get("reference"), str)
    }
