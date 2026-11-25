from canvas.domain.common import JsonMap, Record


class ProductEvent(Record):
    """Publish durable product changes independently of SDK diagnostics."""

    event_id: str
    sequence: int
    project_id: str
    type: str
    entity_id: str
    revision: int
    data: JsonMap
