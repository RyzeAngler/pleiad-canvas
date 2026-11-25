import ctypes
import sys
from pathlib import Path
from typing import Protocol

from canvas.domain.errors import CanvasError


class Credentials(Protocol):
    """Store secret values separately from configuration records."""

    def put(self, reference: str, value: str) -> None:
        """Install one immutable credential version."""
        ...

    def get(self, reference: str) -> str:
        """Read an installed version or raise a credential error."""
        ...


class KeychainCredentials:
    """Use macOS Keychain without exposing secrets in subprocess arguments."""

    def __init__(self, workspace: Path) -> None:
        """Scope credential items to the absolute Canvas workspace."""
        self.service = f"Pleiad Canvas {workspace.resolve()}".encode()
        self.security: ctypes.CDLL | None = None

    def framework(self) -> ctypes.CDLL:
        """Load native Keychain entry points when the first secret is accessed.

        Raises:
            CanvasError: If the operating system does not provide macOS Keychain.
        """
        if sys.platform != "darwin":
            raise CanvasError(503, "credential_store_unavailable", "当前密钥存储需要 macOS Keychain。")
        if self.security is None:
            security = ctypes.CDLL("/System/Library/Frameworks/Security.framework/Security")
            security.SecKeychainAddGenericPassword.argtypes = [
                ctypes.c_void_p,
                ctypes.c_uint32,
                ctypes.c_char_p,
                ctypes.c_uint32,
                ctypes.c_char_p,
                ctypes.c_uint32,
                ctypes.c_void_p,
                ctypes.c_void_p,
            ]
            security.SecKeychainAddGenericPassword.restype = ctypes.c_int32
            security.SecKeychainFindGenericPassword.argtypes = [
                ctypes.c_void_p,
                ctypes.c_uint32,
                ctypes.c_char_p,
                ctypes.c_uint32,
                ctypes.c_char_p,
                ctypes.c_void_p,
                ctypes.c_void_p,
                ctypes.c_void_p,
            ]
            security.SecKeychainFindGenericPassword.restype = ctypes.c_int32
            security.SecKeychainItemFreeContent.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
            security.SecKeychainItemFreeContent.restype = ctypes.c_int32
            self.security = security
        return self.security

    def check(self, status: int) -> None:
        """Translate native failure codes without including secret data."""
        if status != 0:
            code = "credential_missing" if status == -25300 else "credential_store_unavailable"
            raise CanvasError(503, code, "无法读取或保存密钥。", {"keychain_status": status})

    def put(self, reference: str, value: str) -> None:
        """Install a new version in the login Keychain."""
        account = reference.encode()
        data = value.encode()
        status = self.framework().SecKeychainAddGenericPassword(
            None,
            len(self.service),
            self.service,
            len(account),
            account,
            len(data),
            data,
            None,
        )
        self.check(status)

    def get(self, reference: str) -> str:
        """Read and free native password memory before returning the value."""
        account = reference.encode()
        size = ctypes.c_uint32()
        data = ctypes.c_void_p()
        security = self.framework()
        self.check(
            security.SecKeychainFindGenericPassword(
                None,
                len(self.service),
                self.service,
                len(account),
                account,
                ctypes.byref(size),
                ctypes.byref(data),
                None,
            )
        )
        try:
            return ctypes.string_at(data, size.value).decode()
        finally:
            self.check(security.SecKeychainItemFreeContent(None, data))
