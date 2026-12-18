"""Polyfactory factories for Delivery, Artwork, and TextLayer contracts."""

from polyfactory import Use

from app.domains.deliveries.models import Artwork, Delivery, TextLayer
from app.domains.projects.commands import PreviewArtwork, SaveDelivery
from tests.factories.base import CanvasModelFactory, next_id


class TextLayerFactory(CanvasModelFactory[TextLayer]):
    """Generate valid non-destructive TextLayer entries within [0, 1] bounds."""

    __model__ = TextLayer

    layer_id = Use(next_id, "layer")
    kind = "title"
    text = "极简质感 · 上新主推"
    x = 0.06
    y = 0.08
    width = 0.72
    height = 0.24
    font_size = 36
    line_height = 1.3
    font_family = "sans"
    color = "#183c2b"
    align = "left"


class ArtworkFactory(CanvasModelFactory[Artwork]):
    """Generate valid Artwork entries referencing a generated asset version."""

    __model__ = Artwork

    artwork_id = Use(next_id, "artwork")
    title = Use(lambda: f"主图方案-{next_id('art')}")
    asset_version_id = Use(next_id, "av")
    layers = Use(lambda: [TextLayerFactory.build()])


class SaveDeliveryFactory(CanvasModelFactory[SaveDelivery]):
    """Generate valid SaveDelivery CAS commands."""

    __model__ = SaveDelivery

    command_id = Use(next_id, "cmd_deliv")
    expected_revision = 1
    title = "品牌上新作品集"
    publication_format = "plain"
    publication_text = "新品上市：哑光陶瓷保温杯，极简棚拍质感呈现。"
    artworks = Use(lambda: [ArtworkFactory.build()])


class PreviewArtworkFactory(CanvasModelFactory[PreviewArtwork]):
    """Generate valid PreviewArtwork request payloads."""

    __model__ = PreviewArtwork

    artwork = Use(ArtworkFactory.build)


class DeliveryFactory(CanvasModelFactory[Delivery]):
    """Generate valid Delivery domain records."""

    __model__ = Delivery

    delivery_id = Use(next_id, "delivery")
    project_id = Use(next_id, "project")
    execution_id = Use(next_id, "exec")
    title = "品牌上新作品集"
    revision = 1
    publication_format = "plain"
    publication_text = "新品上市：哑光陶瓷保温杯。"
    artworks = Use(lambda: [ArtworkFactory.build()])
    edited_by_user = False
