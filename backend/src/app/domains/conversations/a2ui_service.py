"""Accept one validated surface action and append the resulting turn atomically."""

from app.core.db.connection import Connection
from app.core.exceptions import CanvasError
from app.core.types import JsonMap
from app.domains.conversations.a2ui_models import A2UISurface, SurfaceDefinition, SurfaceSubmission
from app.domains.conversations.a2ui_repo import close_surface, store_surface, surface_for_execution
from app.domains.conversations.a2ui_values import ConfirmedAnswers, validate_values
from app.domains.conversations.execution_models import Execution
from app.domains.conversations.models import Message
from app.domains.projects.commands import SendMessage, SubmitSurfaceAction
from app.domains.projects.creative_models import SavedBrief
from app.domains.projects.models import REFERENCE_FIELDS, REFERENCE_LIMITS, TurnOverrides
from app.domains.projects.responses import Receipt
from app.domains.projects.service import ModelBinding, OptionalModelBinding, Projects
from app.domains.system.credits_service import CreditService

SURFACE_GUIDANCE = "请确认卡片中的创作要求。"


def newer_user_turn(projects: Projects, connection: Connection, execution: Execution) -> bool:
    """Detect an accepted user reply while the source execution still owns the session."""
    original = projects.database.get(connection, execution.message_id, Message)
    return any(
        item.role == "user" and item.chat_sequence > original.chat_sequence
        for item in projects.database.records(connection, execution.project_id, "message", Message)
    )


def fallback_definition(open_questions: list[str]) -> SurfaceDefinition:
    """Translate unresolved questions into editable fields if the agent skipped its tool."""
    questions = [item.strip()[:300] for item in open_questions if item.strip()]
    if not questions:
        questions = ["请补充本次创作必须明确的要求"]
    inputs = [
        {
            "id": f"question_{index}",
            "type": "TextField",
            "label": question,
            "bind": f"/answers/question_{index}",
            "required": True,
            "multiline": True,
        }
        for index, question in enumerate(questions, start=1)
    ]
    return SurfaceDefinition.model_validate(
        {
            "title": "补充创作要求",
            "root_id": "root",
            "components": [
                {"id": "root", "type": "Column", "children": [*(item["id"] for item in inputs), "submit"]},
                *inputs,
                {
                    "id": "submit",
                    "type": "Button",
                    "label": "确认并继续",
                    "variant": "primary",
                    "actionId": "submit_clarification",
                },
            ],
        }
    )


class Clarifications:
    """Publish a single execution-owned surface and turn submitted values into user input."""

    def __init__(self, projects: Projects, credits: CreditService | None = None) -> None:
        """Use the same workspace transaction and turn acceptance as ordinary messages."""
        self.projects = projects
        self.database = projects.database
        self.credits = credits

    def open(self, execution: Execution, definition: SurfaceDefinition) -> A2UISurface:
        """Persist a card only for the running source with a current needs-input brief."""
        with self.database.connect(write=True) as connection:
            self.projects.project(connection, execution.project_id, writable=True)
            current = self.database.get(connection, execution.execution_id, Execution)
            if current.project_id != execution.project_id:
                raise CanvasError(404, "resource_not_found", "执行不属于这个项目。")
            prior = surface_for_execution(self.database, connection, current.project_id, current.execution_id)
            if prior is not None:
                if prior.model_dump(include=set(SurfaceDefinition.model_fields)) != definition.model_dump():
                    raise CanvasError(409, "state_conflict", "本轮已经发布了澄清表单。")
                return prior
            brief = self.database.find(connection, f"brief_{current.project_id}", SavedBrief)
            if (
                current.state != "running"
                or brief is None
                or brief.execution_id != current.execution_id
                or brief.brief.status != "needs_input"
                or newer_user_turn(self.projects, connection, current)
            ):
                raise CanvasError(409, "state_conflict", "请先保存本轮仍需用户确认的创作简报。")
            return self.publish(connection, current, definition)

    def publish(
        self, connection: Connection, execution: Execution, definition: SurfaceDefinition
    ) -> A2UISurface:
        """Write an already authorized definition using the source execution's stable ID."""
        defaults = validate_values(definition, definition.defaults, require_answers=False)
        self.check_assets(connection, execution.project_id, defaults)
        surface = A2UISurface.model_validate(
            {
                **definition.model_dump(),
                "surface_id": f"surface_{execution.execution_id}",
                "project_id": execution.project_id,
                "execution_id": execution.execution_id,
            }
        )
        store_surface(self.database, connection, surface)
        return surface

    def check_assets(self, connection: Connection, project_id: str, answers: ConfirmedAnswers) -> None:
        """Check each exact image against its recorded project and reference role."""
        for kind, version_ids in answers.assets.items():
            for version_id in version_ids:
                self.projects.reference_version(connection, project_id, version_id, kind)

    def sync_setup(
        self,
        connection: Connection,
        surface: A2UISurface,
        command_id: str,
        answers: ConfirmedAnswers,
    ) -> None:
        """Persist the person's confirmed intent and additive typed image selections."""
        project_id = surface.project_id
        current = self.projects.setup(connection, project_id)
        changes: JsonMap = {}
        if "person_mode" in answers.intent:
            changes["default_person_mode"] = answers.intent["person_mode"]
        for kind, version_ids in answers.assets.items():
            if version_ids:
                key = REFERENCE_FIELDS[kind]
                limit = REFERENCE_LIMITS[kind]
                previous = [] if current is None else getattr(current, key)
                merged = list(dict.fromkeys([*previous, *version_ids]))
                if len(merged) > limit:
                    confirmed = list(dict.fromkeys(version_ids))[-limit:]
                    remaining = limit - len(confirmed)
                    kept_previous = [item for item in previous if item not in confirmed][:remaining]
                    merged = [*kept_previous, *confirmed]
                changes[key] = merged
        if changes:
            self.projects.write_setup(
                connection, project_id, changes, command_id=command_id, surface_id=surface.surface_id
            )

    def submit(
        self,
        project_id: str,
        surface_id: str,
        command: SubmitSurfaceAction,
        *,
        bind_model: ModelBinding | None = None,
        bind_image: OptionalModelBinding | None = None,
        bind_vision: OptionalModelBinding | None = None,
        actor_username: str | None = None,
        actor_role: str | None = None,
    ) -> Receipt:
        """Commit one action, its resulting product records, and stable receipt."""
        if (actor_username is None) != (actor_role is None):
            raise ValueError("Actor username and role must be provided together")

        def mutate(connection: Connection) -> JsonMap:
            self.projects.project(connection, project_id, writable=True)
            surface = self.database.find(connection, surface_id, A2UISurface, project_id)
            if surface is None:
                raise CanvasError(404, "resource_not_found", "澄清卡片不属于这个项目。")
            if surface.revision != command.expected_revision:
                raise CanvasError(
                    409,
                    "revision_conflict",
                    "澄清卡片已更新。",
                    {"current_revision": surface.revision},
                )
            if surface.state != "open":
                raise CanvasError(409, "state_conflict", "澄清卡片已经关闭。")
            if command.action_id not in surface.actions:
                raise CanvasError(422, "invalid_surface_action", "当前卡片没有这个操作。")
            source = self.database.get(connection, surface.execution_id, Execution)
            if source.project_id != project_id or source.state not in {"running", "waiting_input"}:
                raise CanvasError(409, "state_conflict", "原任务当前无法继续。")
            if command.action_id == "dismiss":
                closed = close_surface(self.database, connection, surface, state="dismissed")
                if source.state == "waiting_input":
                    settled = source.transition("succeeded", reason="clarification_dismissed")
                    self.database.put(connection, "execution", settled.execution_id, settled)
                    self.database.emit(
                        connection,
                        project_id,
                        "execution.updated",
                        settled.execution_id,
                        settled.revision,
                        {"state": settled.state},
                    )
                return {"surface_id": surface_id, "state": closed.state, "revision": closed.revision}

            values = surface.defaults if command.action_id == "use_defaults" else command.values
            try:
                answers = validate_values(surface, values)
            except ValueError as error:
                raise CanvasError(422, "invalid_surface_values", str(error)) from error
            self.check_assets(connection, project_id, answers)
            attachment_ids = list(
                dict.fromkeys(value for items in answers.assets.values() for value in items)
            )
            if command.action_id == "submit_clarification" and set(command.attachment_version_ids) != set(
                attachment_ids
            ):
                raise CanvasError(422, "invalid_surface_values", "附图必须与卡片中的参考图一致。")
            self.sync_setup(connection, surface, command.command_id, answers)
            turn = self.projects.append_turn(
                connection,
                project_id,
                SendMessage(
                    command_id=command.command_id,
                    text=answers.text,
                    attachment_version_ids=attachment_ids,
                    turn_overrides=TurnOverrides.model_validate(answers.intent),
                ),
                bind_model=bind_model,
                bind_image=bind_image,
                bind_vision=bind_vision,
                original_execution=source,
                a2ui_submission=SurfaceSubmission(
                    surface_id=surface_id,
                    execution_id=source.execution_id,
                    action_id=command.action_id,
                    values=values,
                ),
                actor_username=actor_username,
                actor_role=actor_role,
                credits=self.credits,
            )
            message_id = turn["message_id"]
            if not isinstance(message_id, str):
                raise RuntimeError("Turn acceptance must allocate a message ID")
            closed = close_surface(
                self.database, connection, surface, state="submitted", values=values, message_id=message_id
            )
            return {**turn, "surface_id": surface_id, "state": closed.state, "revision": closed.revision}

        payload = command.model_dump(mode="json")
        if actor_username is not None and actor_role is not None:
            payload.update(actor_username=actor_username, actor_role=actor_role)
        return self.database.command(
            command.command_id,
            f"POST /projects/{project_id}/surfaces/{surface_id}/actions",
            payload,
            mutate,
        )
