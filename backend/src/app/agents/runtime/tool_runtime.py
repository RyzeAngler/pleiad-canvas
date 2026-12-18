from datetime import UTC, datetime

from jsonschema import Draft202012Validator, SchemaError
from pleiad.schemas import validate_json_schema
from pleiad.tools.base import BackgroundAdmission, BaseTool
from pleiad.tools.contracts import ToolCall, ToolContext
from pleiad.tools.errors import InvalidToolArgumentsError, ToolSystemFault
from pleiad.tools.interruption import ToolAuthorization, ToolExecutionOutcome
from pleiad.tools.runtime import ToolRuntime

from app.agents.runtime.tool_arguments import ToolArgumentNormalizer, format_schema_validation_error


class CanvasToolRuntime(ToolRuntime):
    """Extend the SDK runtime with schema-aware model argument recovery."""

    async def prepare(
        self,
        tool: BaseTool,
        call: ToolCall,
        context: ToolContext,
        *,
        authorization: ToolAuthorization | None = None,
    ) -> ToolExecutionOutcome | None:
        """Normalize once before SDK validation, permission checks, and authorization."""
        normalized = self._normalized_call(tool, call, context)
        validation = Draft202012Validator(tool.input_schema)
        input_errors = sorted(validation.iter_errors(normalized.arguments), key=self._error_sort_key)
        if input_errors:
            return self.failure(
                call.call_id,
                datetime.now(UTC),
                InvalidToolArgumentsError(format_schema_validation_error(input_errors[0])),
            )
        return await super().prepare(tool, normalized, context, authorization=authorization)

    async def execute(
        self,
        tool: BaseTool,
        call: ToolCall,
        context: ToolContext,
        *,
        admission: BackgroundAdmission | None = None,
        authorization: ToolAuthorization | None = None,
    ) -> ToolExecutionOutcome:
        """Execute the exact normalized arguments admitted by the SDK contract."""
        normalized = self._normalized_call(tool, call, context)
        return await super().execute(
            tool,
            normalized,
            context,
            admission=admission,
            authorization=authorization,
        )

    @staticmethod
    def _normalized_call(tool: BaseTool, call: ToolCall, context: ToolContext) -> ToolCall:
        if call.tool_code != tool.descriptor.code:
            raise ValueError("Tool call code must match the executable Tool")
        if context.call_id != call.call_id:
            raise ValueError("Tool context call_id must match the Tool call")
        try:
            validate_json_schema(tool.input_schema)
        except (SchemaError, ValueError) as error:
            raise ToolSystemFault("The Tool input schema is invalid.") from error
        arguments = ToolArgumentNormalizer(tool.input_schema).normalize(call.arguments)
        return call.model_copy(update={"arguments": arguments})

    @staticmethod
    def _error_sort_key(error: object) -> tuple[tuple[int, str], ...]:
        path = getattr(error, "path", ())
        return tuple((0, f"{part:020d}") if isinstance(part, int) else (1, str(part)) for part in path)
