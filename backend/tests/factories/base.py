"""Base Polyfactory configuration and deterministic ID/seed helpers."""

from itertools import count

from polyfactory.factories.pydantic_factory import ModelFactory
from pydantic import BaseModel

_SEQ = count(1)


def reset_sequences() -> None:
    """Reset the deterministic identifier sequence for reproducible test runs."""
    global _SEQ
    _SEQ = count(1)


def next_id(prefix: str = "id") -> str:
    """Produce a deterministic Identifier matching ^[a-zA-Z0-9_-]{1,128}$."""
    return f"{prefix}_{next(_SEQ):05d}"


def seed_all(seed: int = 42) -> None:
    """Pin Polyfactory random seed and reset ID sequence counters."""
    CanvasModelFactory.seed_random(seed)
    reset_sequences()


class CanvasModelFactory[T: BaseModel](ModelFactory[T]):
    """Shared Polyfactory base for all Canvas Pydantic contracts and domain models."""

    __is_base_factory__ = True
    __allow_none_optionals__ = False
    __check_model__ = False
