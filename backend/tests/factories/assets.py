"""Polyfactory factories for asset versions, annotations, selections, and exports."""

from hashlib import sha256

from polyfactory import Use

from app.domains.assets.models import AssetVersion, ImageNote
from app.domains.projects.commands import CreateExport, SaveAnnotations, SelectAsset
from tests.factories.base import CanvasModelFactory, next_id


class PointImageNoteFactory(CanvasModelFactory[ImageNote]):
    """Generate valid point modification notes."""

    __model__ = ImageNote

    note_id = Use(next_id, "note_pt")
    kind = "point"
    x = 0.25
    y = 0.35
    width = None
    height = None
    text = "提亮商品表面高光细节"


class RectImageNoteFactory(CanvasModelFactory[ImageNote]):
    """Generate valid bounded rectangle modification notes."""

    __model__ = ImageNote

    note_id = Use(next_id, "note_rect")
    kind = "rectangle"
    x = 0.1
    y = 0.15
    width = 0.3
    height = 0.25
    text = "在此区域预留标题排版留白"


class SaveAnnotationsFactory(CanvasModelFactory[SaveAnnotations]):
    """Generate SaveAnnotations commands with unique note IDs."""

    __model__ = SaveAnnotations

    command_id = Use(next_id, "cmd_ann")
    expected_revision = 0
    notes = Use(lambda: [PointImageNoteFactory.build(), RectImageNoteFactory.build()])


class SelectAssetFactory(CanvasModelFactory[SelectAsset]):
    """Generate SelectAsset CAS commands."""

    __model__ = SelectAsset

    command_id = Use(next_id, "cmd_sel")
    expected_revision = 0
    asset_version_id = Use(next_id, "av")


class CreateExportFactory(CanvasModelFactory[CreateExport]):
    """Generate CreateExport commands."""

    __model__ = CreateExport

    command_id = Use(next_id, "cmd_exp")
    asset_version_ids = Use(lambda: [next_id("av")])
    delivery_id = None
    task_ids = Use(list)
    execution_id = None


class AssetVersionFactory(CanvasModelFactory[AssetVersion]):
    """Generate AssetVersion domain records with valid sha256 content hashes."""

    __model__ = AssetVersion

    asset_version_id = Use(next_id, "av")
    asset_id = Use(next_id, "asset")
    project_id = Use(next_id, "project")
    parent_version_id = None
    content_hash = Use(lambda: sha256(next_id("blob").encode()).hexdigest())
    mime = "image/png"
    width = 512
    height = 512
    role = "generated"
    reference_kind = None
    availability = "ready"
    provenance = Use(lambda: {"source": "factory"})
