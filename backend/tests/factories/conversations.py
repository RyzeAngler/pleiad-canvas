"""Polyfactory factories for conversation messages, task controls, and A2UI surface actions."""

from polyfactory import Use

from app.domains.projects.commands import (
    ControlTask,
    ResumeExecution,
    SendMessage,
    SubmitSurfaceAction,
)
from tests.factories.base import CanvasModelFactory, next_id
from tests.factories.projects import TurnOverridesFactory


class SendMessageFactory(CanvasModelFactory[SendMessage]):
    """Generate valid SendMessage commands."""

    __model__ = SendMessage

    command_id = Use(next_id, "cmd_msg")
    text = Use(lambda: f"请为商品生成极简棚拍主图与小红书文案 ({next_id('turn')})")
    attachment_version_ids = Use(list)
    target_execution_id = None
    referenced_task_ids = Use(list)
    annotation_references = Use(list)
    turn_overrides = Use(TurnOverridesFactory.build)


class ControlTaskFactory(CanvasModelFactory[ControlTask]):
    """Generate valid ControlTask followup commands."""

    __model__ = ControlTask

    command_id = Use(next_id, "cmd_ctrl")
    action = "followup"
    expected_run_id = Use(next_id, "run")
    text = "请保持包装字体清晰"


class ResumeExecutionFactory(CanvasModelFactory[ResumeExecution]):
    """Generate valid ResumeExecution CAS commands."""

    __model__ = ResumeExecution

    command_id = Use(next_id, "cmd_res")
    expected_revision = 1


class SubmitSurfaceActionFactory(CanvasModelFactory[SubmitSurfaceAction]):
    """Generate valid SubmitSurfaceAction clarification confirmation payloads."""

    __model__ = SubmitSurfaceAction

    command_id = Use(next_id, "cmd_act")
    expected_revision = 1
    action_id = "submit_clarification"
    values = Use(lambda: {"answers": {"question_1": "保持极简自然光背景"}})
    attachment_version_ids = Use(list)
