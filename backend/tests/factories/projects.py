"""Polyfactory factories for project, revision, and setup schemas."""

from polyfactory import Use

from app.domains.projects.commands import (
    CreateProject,
    ReviseProduct,
    SaveProjectSetup,
    UpdateProject,
)
from app.domains.projects.models import Fact, Project, TurnOverrides
from tests.factories.base import CanvasModelFactory, next_id


class CreateProjectFactory(CanvasModelFactory[CreateProject]):
    """Generate valid CreateProject command payloads."""

    __model__ = CreateProject

    command_id = Use(next_id, "cmd_proj")
    title = Use(lambda: f"商品视觉项目-{next_id('p')}")


class UpdateProjectFactory(CanvasModelFactory[UpdateProject]):
    """Generate valid UpdateProject CAS command payloads."""

    __model__ = UpdateProject

    command_id = Use(next_id, "cmd_upd")
    expected_revision = 1
    title = Use(lambda: f"更新项目-{next_id('u')}")
    archived = False


class FactFactory(CanvasModelFactory[Fact]):
    """Generate verified user-sourced product Fact items."""

    __model__ = Fact

    name = Use(lambda: f"规格-{next_id('spec')}")
    value = "500ml 磨砂玻璃瓶"
    source = "商品实拍包装"


class ReviseProductFactory(CanvasModelFactory[ReviseProduct]):
    """Generate valid ReviseProduct command payloads."""

    __model__ = ReviseProduct

    command_id = Use(next_id, "cmd_rev")
    expected_revision = 1
    facts = Use(lambda: [FactFactory.build()])
    references = Use(list)


class SaveProjectSetupFactory(CanvasModelFactory[SaveProjectSetup]):
    """Generate valid SaveProjectSetup command payloads with unique slots and channels."""

    __model__ = SaveProjectSetup

    command_id = Use(next_id, "cmd_setup")
    expected_revision = 0
    product_reference_ids = Use(list)
    person_reference_ids = Use(list)
    style_reference_ids = Use(list)
    default_person_mode = "none"
    default_channels = Use(lambda: ["xiaohongshu", "taobao"])
    text_overlay_preference = "auto"
    default_prompt = "极简棚拍光影，突出商品结构与真实材质，预留左上角标题留白。"
    brand_constraints = "禁止改动包装字样，禁止夸大功效词。"
    product_notes = "500ml 陶瓷保温杯，哑光釉面。"


class TurnOverridesFactory(CanvasModelFactory[TurnOverrides]):
    """Generate per-turn intent override objects."""

    __model__ = TurnOverrides

    person_mode = "none"
    channels = Use(lambda: ["xiaohongshu"])
    text_overlay_preference = "with_text"
    aspect_ratio = "3:4"


class ProjectFactory(CanvasModelFactory[Project]):
    """Generate Project domain records."""

    __model__ = Project

    project_id = Use(next_id, "project")
    title = Use(lambda: f"测试项目-{next_id('title')}")
    revision = 1
    main_session_id = Use(next_id, "session")
    chat_sequence = 0
    archived_at = None
