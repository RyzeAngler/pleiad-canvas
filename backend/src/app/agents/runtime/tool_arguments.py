import json
import re
from collections.abc import Mapping, Sequence
from typing import cast

from jsonschema import Draft202012Validator, ValidationError
from pleiad.contracts import JsonObject, JsonSchema, JsonValue


class ToolArgumentNormalizer:
    """Normalize model-serialized containers according to one tool schema."""

    def __init__(self, schema: JsonSchema) -> None:
        """Bind local references and validation decisions to the root schema."""
        self.schema = schema
        self.validator = Draft202012Validator(schema)

    def normalize(self, arguments: JsonObject) -> JsonObject:
        """Return a normalized copy without coercing schema-valid strings."""
        normalized = self._normalize(arguments, self.schema)
        if not isinstance(normalized, dict):
            raise ValueError("Tool arguments must remain a JSON object")
        return cast(JsonObject, normalized)

    def _normalize(self, value: JsonValue, schema: object) -> JsonValue:
        if not isinstance(schema, dict):
            return value
        reference = schema.get("$ref")
        if isinstance(reference, str):
            value = self._normalize(value, self._resolve_reference(reference))
            siblings = {key: item for key, item in schema.items() if key != "$ref"}
            return self._normalize(value, siblings) if siblings else value

        for keyword in ("allOf",):
            branches = schema.get(keyword)
            if isinstance(branches, list):
                for branch in branches:
                    value = self._normalize(value, branch)

        for keyword in ("anyOf", "oneOf"):
            branches = schema.get(keyword)
            if isinstance(branches, list):
                value = self._normalize_composition(value, schema, branches)

        value = self._decode_container(value, schema)
        if isinstance(value, dict) and "object" in self._container_kinds(schema):
            return self._normalize_object(value, schema)
        if isinstance(value, list) and "array" in self._container_kinds(schema):
            return self._normalize_array(value, schema)
        return value

    def _normalize_composition(
        self, value: JsonValue, schema: JsonSchema, branches: list[object]
    ) -> JsonValue:
        if self._is_valid(schema, value):
            return value
        decoded = self._decode_for_branches(value, branches)
        candidates = [
            (self._branch_score(branch, decoded), index, self._normalize(decoded, branch), branch)
            for index, branch in enumerate(branches)
            if self._value_matches_container(decoded, branch)
        ]
        if not candidates:
            return value
        valid = [candidate for candidate in candidates if self._is_valid(candidate[3], candidate[2])]
        selected = max(valid or candidates, key=lambda candidate: (candidate[0], -candidate[1]))
        return selected[2]

    def _normalize_object(self, value: JsonObject, schema: JsonSchema) -> JsonObject:
        properties = schema.get("properties")
        declared = properties if isinstance(properties, dict) else {}
        pattern_properties = schema.get("patternProperties")
        patterns = pattern_properties if isinstance(pattern_properties, dict) else {}
        additional = schema.get("additionalProperties")
        normalized: JsonObject = {}
        for key, item in value.items():
            property_schema = declared.get(key)
            if property_schema is None:
                property_schema = next(
                    (
                        candidate
                        for pattern, candidate in patterns.items()
                        if isinstance(pattern, str) and self._matches_pattern(pattern, key)
                    ),
                    additional if isinstance(additional, dict) else None,
                )
            normalized[key] = item if property_schema is None else self._normalize(item, property_schema)
        return normalized

    def _normalize_array(self, value: list[JsonValue], schema: JsonSchema) -> list[JsonValue]:
        prefix = schema.get("prefixItems")
        prefix_items = prefix if isinstance(prefix, list) else []
        items = schema.get("items")
        normalized = []
        for index, item in enumerate(value):
            item_schema = prefix_items[index] if index < len(prefix_items) else items
            normalized.append(
                item if not isinstance(item_schema, dict) else self._normalize(item, item_schema)
            )
        return normalized

    def _decode_for_branches(self, value: JsonValue, branches: list[object]) -> JsonValue:
        if not isinstance(value, str):
            return value
        kinds = set().union(*(self._container_kinds(branch) for branch in branches))
        return self._decode_json_container(value, kinds)

    def _decode_container(self, value: JsonValue, schema: JsonSchema) -> JsonValue:
        if not isinstance(value, str) or self._is_valid(schema, value):
            return value
        return self._decode_json_container(value, self._container_kinds(schema))

    @staticmethod
    def _decode_json_container(value: str, kinds: set[str]) -> JsonValue:
        if not kinds:
            return value
        try:
            decoded = json.loads(value)
        except (json.JSONDecodeError, TypeError):
            return value
        if isinstance(decoded, dict) and "object" in kinds:
            return cast(JsonObject, decoded)
        if isinstance(decoded, list) and "array" in kinds:
            return cast(list[JsonValue], decoded)
        return value

    def _container_kinds(self, schema: object) -> set[str]:
        if not isinstance(schema, dict):
            return set()
        reference = schema.get("$ref")
        if isinstance(reference, str):
            kinds = self._container_kinds(self._resolve_reference(reference))
            siblings = {key: item for key, item in schema.items() if key != "$ref"}
            return kinds | self._container_kinds(siblings)
        declared = schema.get("type")
        types = {declared} if isinstance(declared, str) else set(declared or ())
        kinds = {item for item in types if item in {"object", "array"}}
        if "properties" in schema or "required" in schema:
            kinds.add("object")
        if "items" in schema or "prefixItems" in schema:
            kinds.add("array")
        for keyword in ("allOf", "anyOf", "oneOf"):
            branches = schema.get(keyword)
            if isinstance(branches, list):
                kinds.update(*(self._container_kinds(branch) for branch in branches))
        return kinds

    def _value_matches_container(self, value: JsonValue, schema: object) -> bool:
        kinds = self._container_kinds(schema)
        if not kinds:
            return True
        return isinstance(value, dict) and "object" in kinds or isinstance(value, list) and "array" in kinds

    def _branch_score(self, schema: object, value: JsonValue) -> int:
        if not isinstance(schema, dict):
            return 0
        reference = schema.get("$ref")
        if isinstance(reference, str):
            return self._branch_score(self._resolve_reference(reference), value)
        score = 10 if self._value_matches_container(value, schema) else 0
        if isinstance(value, dict):
            properties = self._properties(schema)
            score += len(set(value).intersection(properties))
            for key, property_schema in properties.items():
                if (
                    key not in value
                    or not isinstance(property_schema, dict)
                    or "const" not in property_schema
                ):
                    continue
                score += 20 if value[key] == property_schema["const"] else -20
        return score

    def _properties(self, schema: JsonSchema) -> dict[str, object]:
        properties: dict[str, object] = {}
        declared = schema.get("properties")
        if isinstance(declared, dict):
            properties.update(declared)
        for keyword in ("allOf", "anyOf", "oneOf"):
            branches = schema.get(keyword)
            if isinstance(branches, list):
                for branch in branches:
                    if isinstance(branch, dict):
                        properties.update(self._properties(branch))
        return properties

    def _is_valid(self, schema: object, value: JsonValue) -> bool:
        return isinstance(schema, dict) and self.validator.evolve(schema=schema).is_valid(value)

    def _resolve_reference(self, reference: str) -> JsonSchema:
        if not reference.startswith("#/"):
            return {}
        resolved: object = self.schema
        for raw_token in reference[2:].split("/"):
            token = raw_token.replace("~1", "/").replace("~0", "~")
            if not isinstance(resolved, dict) or token not in resolved:
                return {}
            resolved = resolved[token]
        return cast(JsonSchema, resolved) if isinstance(resolved, dict) else {}

    @staticmethod
    def _matches_pattern(pattern: str, value: str) -> bool:
        return re.search(pattern, value) is not None


def format_schema_validation_error(error: ValidationError) -> str:
    """Describe one validation failure without echoing untrusted values or keys."""
    if error.validator in {"anyOf", "oneOf", "allOf"} and error.context:
        nested = max(error.context, key=lambda item: (len(item.absolute_path), -len(item.context)))
        return format_schema_validation_error(nested)

    location = _safe_error_path(error)
    if error.validator == "required":
        missing = _missing_required_field(error)
        return f"missing required field {_join_path(location, missing)}"
    if error.validator == "type":
        expected = _expected_types(error.validator_value)
        actual = _json_type(error.instance)
        return f"{location} must be {expected}, not {actual}"
    if error.validator == "enum":
        allowed = _schema_values(error.validator_value)
        return f"{location} must be one of {allowed}"
    if error.validator == "const":
        return f"{location} must equal {_schema_values([error.validator_value])}"
    if error.validator == "additionalProperties":
        return f"{location} contains unsupported fields"
    if error.validator in {"minItems", "maxItems", "minLength", "maxLength", "minimum", "maximum"}:
        return f"{location} violates {error.validator}={error.validator_value}"
    return f"{location} does not satisfy the {error.validator} requirement"


def _safe_error_path(error: ValidationError) -> str:
    schema_path = list(error.absolute_schema_path)
    allowed = {
        str(schema_path[index + 1]) for index, item in enumerate(schema_path[:-1]) if item == "properties"
    }
    path = ""
    for part in error.absolute_path:
        if isinstance(part, int):
            path = f"{path}[{part}]"
        elif str(part) in allowed:
            path = _join_path(path, str(part))
        else:
            path = _join_path(path, "<field>")
    return path or "root"


def _missing_required_field(error: ValidationError) -> str:
    required = error.validator_value
    instance = error.instance
    if isinstance(required, Sequence) and not isinstance(required, str) and isinstance(instance, Mapping):
        missing = next((item for item in required if isinstance(item, str) and item not in instance), None)
        if missing is not None:
            return missing
    return "<required>"


def _join_path(prefix: str, field: str) -> str:
    return field if prefix in {"", "root"} else f"{prefix}.{field}"


def _expected_types(value: object) -> str:
    types = [value] if isinstance(value, str) else list(value) if isinstance(value, Sequence) else []
    labels = {
        "object": "a JSON object",
        "array": "a JSON array",
        "string": "a string",
        "integer": "an integer",
        "number": "a number",
        "boolean": "a boolean",
        "null": "null",
    }
    return " or ".join(labels.get(str(item), str(item)) for item in types) or "the expected type"


def _json_type(value: object) -> str:
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "a boolean"
    if isinstance(value, dict):
        return "a JSON object"
    if isinstance(value, list):
        return "a JSON array"
    if isinstance(value, str):
        return "a string"
    if isinstance(value, int):
        return "an integer"
    if isinstance(value, float):
        return "a number"
    return "an unsupported type"


def _schema_values(values: object) -> str:
    if not isinstance(values, Sequence) or isinstance(values, str):
        values = [values]
    rendered = [json.dumps(value, ensure_ascii=False, separators=(",", ":")) for value in values]
    return ", ".join(rendered[:10])
