"""Polyfactory factories for authentication payloads."""

from polyfactory import Use

from app.domains.system.schemas import LoginRequest
from tests.factories.base import CanvasModelFactory


class LoginRequestFactory(CanvasModelFactory[LoginRequest]):
    """Generate LoginRequest payloads."""

    __model__ = LoginRequest

    username = Use(lambda: "admin")
    password = Use(lambda: "test-admin-password")
