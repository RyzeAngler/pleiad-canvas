import base64
import ctypes
import hashlib
import hmac
import json
import os
import secrets
import sys
import threading
from pathlib import Path
from typing import Protocol

from canvas.domain.errors import CanvasError

_FILE_STORE_VERSION = 1
_PBKDF2_ITERATIONS = 120_000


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


def _keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    """Derive a SHA-256 counter-mode keystream for authenticated symmetric encryption."""
    blocks: list[bytes] = []
    counter = 0
    produced = 0
    while produced < length:
        block = hashlib.sha256(enc_key + nonce + counter.to_bytes(8, "big")).digest()
        blocks.append(block)
        produced += len(block)
        counter += 1
    return b"".join(blocks)[:length]


def _xor_bytes(left: bytes, right: bytes) -> bytes:
    """XOR two equal-length byte sequences."""
    return bytes(a ^ b for a, b in zip(left, right, strict=True))


class FileCredentials:
    """Persist encrypted credentials in the workspace for Linux / CloudBase deployments."""

    def __init__(self, workspace: Path, secret: str | None = None) -> None:
        """Bind an encrypted file store and its master key within the workspace."""
        self.workspace = workspace.resolve()
        self.store_path = self.workspace / ".credentials.enc"
        self.key_path = self.workspace / ".credential_key"
        self._explicit_secret = secret
        self._lock = threading.Lock()

    def _master_secret(self) -> bytes:
        """Resolve the master secret from argument, env var, or workspace key file."""
        if self._explicit_secret is not None:
            return self._explicit_secret.encode("utf-8")
        configured = os.environ.get("CANVAS_CREDENTIAL_SECRET", "").strip()
        if configured:
            return configured.encode("utf-8")
        self.workspace.mkdir(parents=True, exist_ok=True)
        if self.key_path.is_file():
            stored = self.key_path.read_text(encoding="utf-8").strip()
            if stored:
                return stored.encode("utf-8")
        generated = secrets.token_urlsafe(48)
        fd = os.open(self.key_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        try:
            os.write(fd, generated.encode("utf-8"))
        finally:
            os.close(fd)
        return generated.encode("utf-8")

    def _derive_keys(self, salt: bytes) -> tuple[bytes, bytes]:
        """Derive independent encryption and authentication keys using PBKDF2-HMAC-SHA256."""
        derived = hashlib.pbkdf2_hmac("sha256", self._master_secret(), salt, _PBKDF2_ITERATIONS, dklen=64)
        return derived[:32], derived[32:]

    def _read_store(self) -> dict[str, dict[str, str]]:
        """Read the encrypted JSON envelope from disk."""
        if not self.store_path.is_file():
            return {}
        try:
            payload = json.loads(self.store_path.read_text(encoding="utf-8"))
            items = payload.get("items")
            if payload.get("version") != _FILE_STORE_VERSION or not isinstance(items, dict):
                raise ValueError("Invalid credential store structure")
            return items
        except (OSError, ValueError) as error:
            raise CanvasError(503, "credential_store_unavailable", "无法读取加密密钥库。") from error

    def _write_store(self, items: dict[str, dict[str, str]]) -> None:
        """Atomically persist the encrypted JSON envelope with owner-only permissions."""
        self.workspace.mkdir(parents=True, exist_ok=True)
        payload = json.dumps({"version": _FILE_STORE_VERSION, "items": items}, sort_keys=True).encode("utf-8")
        temp_path = self.workspace / f".credentials.{secrets.token_hex(6)}.tmp"
        fd = os.open(temp_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        try:
            os.write(fd, payload)
        finally:
            os.close(fd)
        os.replace(temp_path, self.store_path)
        os.chmod(self.store_path, 0o600)

    def put(self, reference: str, value: str) -> None:
        """Encrypt and save an immutable credential version."""
        salt = secrets.token_bytes(16)
        nonce = secrets.token_bytes(16)
        enc_key, mac_key = self._derive_keys(salt)
        plaintext = value.encode("utf-8")
        ciphertext = _xor_bytes(plaintext, _keystream(enc_key, nonce, len(plaintext)))
        mac = hmac.new(
            mac_key,
            f"v{_FILE_STORE_VERSION}:{reference}:".encode() + salt + nonce + ciphertext,
            hashlib.sha256,
        ).digest()
        entry = {
            "salt": base64.b64encode(salt).decode("ascii"),
            "nonce": base64.b64encode(nonce).decode("ascii"),
            "ciphertext": base64.b64encode(ciphertext).decode("ascii"),
            "mac": base64.b64encode(mac).decode("ascii"),
        }
        with self._lock:
            items = self._read_store()
            if reference in items:
                raise CanvasError(503, "credential_store_unavailable", "密钥版本已存在。")
            items[reference] = entry
            self._write_store(items)

    def get(self, reference: str) -> str:
        """Authenticate and decrypt a stored credential version."""
        with self._lock:
            items = self._read_store()
        entry = items.get(reference)
        if not isinstance(entry, dict):
            raise CanvasError(503, "credential_missing", "无法读取或保存密钥。")
        try:
            salt = base64.b64decode(entry["salt"])
            nonce = base64.b64decode(entry["nonce"])
            ciphertext = base64.b64decode(entry["ciphertext"])
            provided_mac = base64.b64decode(entry["mac"])
        except (KeyError, ValueError) as error:
            raise CanvasError(503, "credential_store_unavailable", "密钥记录格式损坏。") from error
        enc_key, mac_key = self._derive_keys(salt)
        expected_mac = hmac.new(
            mac_key,
            f"v{_FILE_STORE_VERSION}:{reference}:".encode() + salt + nonce + ciphertext,
            hashlib.sha256,
        ).digest()
        if not hmac.compare_digest(provided_mac, expected_mac):
            raise CanvasError(503, "credential_store_unavailable", "无法解密密钥，请检查主密钥配置。")
        try:
            return _xor_bytes(ciphertext, _keystream(enc_key, nonce, len(ciphertext))).decode("utf-8")
        except UnicodeDecodeError as error:
            raise CanvasError(503, "credential_store_unavailable", "无法解密密钥。") from error


def default_credentials(workspace: Path) -> Credentials:
    """Choose macOS Keychain locally on Darwin and encrypted file storage in Linux containers."""
    backend = os.environ.get("CANVAS_CREDENTIAL_BACKEND", "").strip().lower()
    if backend == "file" or (not backend and sys.platform != "darwin"):
        return FileCredentials(workspace)
    return KeychainCredentials(workspace)
