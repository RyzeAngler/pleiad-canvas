"""Cookie-backed authentication, RBAC policy, and login rate limiting."""

import base64
import hashlib
import hmac
import ipaddress
import json
import logging
import os
import re
import secrets
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from fastapi import Request

from canvas.application.credits.service import CreditService
from canvas.contracts.http.auth import AuthPermissions, AuthRole, AuthUser
from canvas.contracts.http.model_settings import ModelConfigurationView, ModelSettingsSnapshot
from canvas.domain.errors import CanvasError

LOGGER = logging.getLogger(__name__)

SESSION_COOKIE = "pleiad_canvas_session"
_FALSEY = {"0", "false", "no", "off"}
_TRUTHY = {"1", "true", "yes", "on"}
_GUEST_MODEL_READS = (
    re.compile(r"^/api/v1/admin/model-api-types$"),
    re.compile(r"^/api/v1/admin/models$"),
    re.compile(r"^/api/v1/admin/models/[^/]+$"),
    re.compile(r"^/api/v1/admin/model-tests/[^/]+$"),
    re.compile(r"^/api/v1/admin/model-test-fixture$"),
    re.compile(r"^/api/v1/admin/model-tests/[^/]+/previews/[^/]+$"),
    re.compile(r"^/api/v1/model-settings/events$"),
)


@dataclass(frozen=True)
class AccountRecord:
    """Configured credential entry backed by environment configuration."""

    username: str
    password: str
    display_name: str
    role: AuthRole
    role_title: str
    credits: CreditService = field(repr=False, compare=False)

    def to_user(self) -> AuthUser:
        """Project the account record onto its public role capability view."""
        is_admin = self.role == "admin"
        return AuthUser(
            username=self.username,
            display_name=self.display_name,
            role=self.role,
            role_title=self.role_title,
            permissions=AuthPermissions(
                can_create=True,
                can_edit=True,
                can_export=True,
                can_view_models=True,
                can_manage_models=is_admin,
            ),
            credits=self.credits.summary_for_account(username=self.username, unlimited=is_admin),
        )


def _mask_hostname(hostname: str) -> str:
    """Mask every private hostname label while retaining only a final domain suffix."""
    try:
        address = ipaddress.ip_address(hostname)
    except ValueError:
        address = None
    if address is not None:
        return "•••.•••.•••.•••" if address.version == 4 else "•••"
    labels = hostname.split(".")
    masked = [f"{label[0]}***{label[-1]}" if len(label) > 2 else "•••" for label in labels]
    if len(labels) > 1:
        masked[-1] = labels[-1]
    return ".".join(masked)


def mask_base_url(url: str) -> str:
    """Return a deterministic service URL that cannot reveal private routing details."""
    try:
        parsed = urlsplit(url)
    except ValueError:
        return "•••"
    scheme = parsed.scheme.lower()
    if scheme not in {"http", "https"} or parsed.hostname is None:
        return "•••"
    path = "/•••" if parsed.path or parsed.query else ""
    return urlunsplit((scheme, _mask_hostname(parsed.hostname), path, "", ""))


def _mask_configuration(configuration: ModelConfigurationView | None) -> ModelConfigurationView | None:
    """Mask one optional model configuration without mutating the source snapshot."""
    if configuration is None:
        return None
    return configuration.model_copy(update={"base_url": mask_base_url(configuration.base_url)})


def mask_model_snapshot(snapshot: ModelSettingsSnapshot) -> ModelSettingsSnapshot:
    """Mask draft and active service roots throughout a model-settings snapshot."""
    return snapshot.model_copy(
        update={
            "roles": [
                role.model_copy(
                    update={
                        "draft": _mask_configuration(role.draft),
                        "active": _mask_configuration(role.active),
                    }
                )
                for role in snapshot.roles
            ]
        }
    )


def is_guest_request(request: Request) -> bool:
    """Detect a guest when the composed security middleware supplied an authenticated user."""
    user = getattr(request.state, "user", None)
    return isinstance(user, AuthUser) and user.role == "guest"


def _b64url_encode(data: bytes) -> str:
    """Encode raw bytes into unpadded URL-safe base64."""
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(value: str) -> bytes:
    """Decode unpadded URL-safe base64 into raw bytes."""
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def _load_or_create_secret(workspace: Path, env_name: str, filename: str) -> bytes:
    """Read a signing key from the environment or persist a workspace-scoped secret."""
    configured = os.environ.get(env_name, "").strip()
    if configured:
        return configured.encode("utf-8")
    workspace.mkdir(parents=True, exist_ok=True)
    secret_path = workspace / filename
    if secret_path.is_file():
        value = secret_path.read_text(encoding="utf-8").strip()
        if value:
            return value.encode("utf-8")
    generated = secrets.token_urlsafe(48)
    fd = os.open(secret_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, generated.encode("utf-8"))
    finally:
        os.close(fd)
    return generated.encode("utf-8")


def allowed_hosts_from_env() -> list[str]:
    """Parse TrustedHostMiddleware host allowlist with local-first defaults."""
    raw = os.environ.get("CANVAS_ALLOWED_HOSTS", "").strip()
    if not raw:
        return ["localhost", "127.0.0.1", "[::1]", "testserver"]
    hosts = [item.strip() for item in raw.split(",") if item.strip()]
    return hosts or ["localhost", "127.0.0.1", "[::1]", "testserver"]


def is_https_request(request: Request) -> bool:
    """Detect whether the external client connected over HTTPS directly or via proxy."""
    forwarded_proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    if forwarded_proto in {"http", "https"}:
        return forwarded_proto == "https"
    return request.url.scheme == "https"


def expected_origin(request: Request) -> str:
    """Compute the same-origin scheme + host pair, honoring CloudBase reverse proxy headers."""
    forwarded_proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
    forwarded_host = request.headers.get("x-forwarded-host", "").split(",")[0].strip()
    scheme = forwarded_proto if forwarded_proto in {"http", "https"} else request.url.scheme
    host = forwarded_host or request.headers.get("host", "").strip() or request.url.netloc
    return f"{scheme}://{host}".rstrip("/")


class AuthService:
    """Sign and verify HttpOnly role cookies and enforce RBAC across API routes."""

    def __init__(
        self,
        *,
        enabled: bool,
        accounts: dict[str, AccountRecord],
        secret: bytes,
        credits: CreditService,
        ttl_seconds: int = 604800,
        cookie_secure: str = "auto",
        max_failures: int = 15,
        failure_window_seconds: int = 300,
    ) -> None:
        self.enabled = enabled
        self.accounts = accounts
        self.secret = secret
        self.credits = credits
        self.ttl_seconds = max(300, ttl_seconds)
        self.cookie_secure = cookie_secure.lower()
        self.max_failures = max_failures
        self.failure_window_seconds = failure_window_seconds
        self._failures: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    @classmethod
    def from_env(
        cls, workspace: Path, credits: CreditService, *, require_session_secret: bool = False
    ) -> "AuthService":
        """Build the authentication policy from environment variables."""
        enabled_raw = os.environ.get("CANVAS_AUTH_ENABLED", "true").strip().lower()
        enabled = enabled_raw not in _FALSEY
        if enabled and require_session_secret and not os.environ.get("CANVAS_SESSION_SECRET", "").strip():
            raise ValueError("CANVAS_SESSION_SECRET is required when authentication uses PostgreSQL")

        admin_username = os.environ.get("CANVAS_ADMIN_USERNAME", "admin").strip() or "admin"
        admin_password_env = os.environ.get("CANVAS_ADMIN_PASSWORD")
        admin_password = (admin_password_env if admin_password_env is not None else "pleiad-admin").strip()
        admin_name = os.environ.get("CANVAS_ADMIN_NAME", "管理员").strip() or "管理员"

        guest_username = os.environ.get("CANVAS_GUEST_USERNAME", "guest").strip() or "guest"
        guest_password_env = os.environ.get("CANVAS_GUEST_PASSWORD")
        guest_password = (guest_password_env if guest_password_env is not None else "pleiad-guest").strip()
        guest_name = os.environ.get("CANVAS_GUEST_NAME", "体验账号").strip() or "体验账号"

        accounts: dict[str, AccountRecord] = {}
        if admin_username and admin_password:
            accounts[admin_username] = AccountRecord(
                username=admin_username,
                password=admin_password,
                display_name=admin_name,
                role="admin",
                role_title="管理员",
                credits=credits,
            )
        if guest_username and guest_password and guest_username not in accounts:
            accounts[guest_username] = AccountRecord(
                username=guest_username,
                password=guest_password,
                display_name=guest_name,
                role="guest",
                role_title="访客账号",
                credits=credits,
            )

        if enabled and admin_password_env is None:
            LOGGER.warning(
                "CANVAS_ADMIN_PASSWORD is not set; using local development default credentials. "
                "Set CANVAS_ADMIN_PASSWORD, CANVAS_GUEST_PASSWORD, and CANVAS_SESSION_SECRET in production."
            )

        ttl_raw = os.environ.get("CANVAS_SESSION_TTL_SECONDS", "604800").strip()
        try:
            ttl_seconds = int(ttl_raw)
        except ValueError:
            ttl_seconds = 604800

        return cls(
            enabled=enabled,
            accounts=accounts,
            secret=_load_or_create_secret(workspace, "CANVAS_SESSION_SECRET", ".session_secret"),
            credits=credits,
            ttl_seconds=ttl_seconds,
            cookie_secure=os.environ.get("CANVAS_COOKIE_SECURE", "auto").strip(),
        )

    def should_use_secure_cookie(self, request: Request) -> bool:
        """Resolve whether Set-Cookie should include the Secure attribute."""
        if self.cookie_secure in _TRUTHY:
            return True
        if self.cookie_secure in _FALSEY:
            return False
        return is_https_request(request)

    def _client_key(self, request: Request) -> str:
        """Derive a stable per-client key for login failure throttling."""
        forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        if forwarded:
            return forwarded
        return request.client.host if request.client else "unknown"

    def _check_rate_limit(self, key: str) -> None:
        """Reject repeated login failures within the configured sliding window."""
        now_ts = time.monotonic()
        cutoff = now_ts - self.failure_window_seconds
        with self._lock:
            recent = [ts for ts in self._failures.get(key, []) if ts >= cutoff]
            self._failures[key] = recent
            if len(recent) >= self.max_failures:
                raise CanvasError(429, "too_many_attempts", "登录尝试过于频繁，请稍后再试。")

    def _record_failure(self, key: str) -> None:
        """Record a failed login attempt for throttling."""
        now_ts = time.monotonic()
        cutoff = now_ts - self.failure_window_seconds
        with self._lock:
            recent = [ts for ts in self._failures.get(key, []) if ts >= cutoff]
            recent.append(now_ts)
            self._failures[key] = recent

    def _clear_failures(self, key: str) -> None:
        """Clear accumulated login failures after a valid sign-in."""
        with self._lock:
            self._failures.pop(key, None)

    def authenticate(self, username: str, password: str, request: Request) -> AuthUser:
        """Verify credentials in constant time and return the signed-in user view."""
        key = self._client_key(request)
        self._check_rate_limit(key)

        normalized_user = username.strip()
        matched: AccountRecord | None = None
        for candidate in self.accounts.values():
            user_ok = hmac.compare_digest(candidate.username.encode("utf-8"), normalized_user.encode("utf-8"))
            pass_ok = hmac.compare_digest(candidate.password.encode("utf-8"), password.encode("utf-8"))
            if user_ok and pass_ok:
                matched = candidate

        if matched is None:
            self._record_failure(key)
            raise CanvasError(401, "invalid_credentials", "账号或密码错误，请核对后重试。")

        self._clear_failures(key)
        return matched.to_user()

    def issue_token(self, user: AuthUser) -> str:
        """Create an HMAC-SHA256 signed session token containing role and expiry."""
        payload = {
            "u": user.username,
            "r": user.role,
            "exp": int(time.time()) + self.ttl_seconds,
        }
        encoded = _b64url_encode(json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8"))
        signature = hmac.new(self.secret, encoded.encode("ascii"), hashlib.sha256).digest()
        return f"{encoded}.{_b64url_encode(signature)}"

    def verify_token(self, token: str | None) -> AuthUser | None:
        """Verify signature, expiration, and active account binding."""
        if not token or "." not in token:
            return None
        parts = token.split(".")
        if len(parts) != 2:
            return None
        encoded, provided_sig = parts
        expected_sig = _b64url_encode(hmac.new(self.secret, encoded.encode("ascii"), hashlib.sha256).digest())
        if not hmac.compare_digest(provided_sig.encode("ascii"), expected_sig.encode("ascii")):
            return None
        try:
            payload = json.loads(_b64url_decode(encoded).decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return None
        if not isinstance(payload, dict):
            return None
        username = payload.get("u")
        role = payload.get("r")
        exp = payload.get("exp")
        if not isinstance(username, str) or not isinstance(role, str) or not isinstance(exp, int):
            return None
        if exp < int(time.time()):
            return None
        account = self.accounts.get(username)
        if account is None or account.role != role:
            return None
        return account.to_user()

    def user_for_request(self, request: Request) -> AuthUser | None:
        """Return the authenticated user for a request, or a local admin when auth is disabled."""
        if not self.enabled:
            return AuthUser(
                username="local",
                display_name="本地工作台",
                role="admin",
                role_title="管理员",
                permissions=AuthPermissions(
                    can_create=True,
                    can_edit=True,
                    can_export=True,
                    can_view_models=True,
                    can_manage_models=True,
                ),
                credits=self.credits.summary_for_account(username="local", unlimited=True),
            )
        return self.verify_token(request.cookies.get(SESSION_COOKIE))

    async def resolve_user(self, request: Request) -> AuthUser | None:
        """Resolve the request user without blocking the event loop on guest credits."""
        if self.enabled and request.cookies.get(SESSION_COOKIE):
            return await self.credits.database.read_async(self.user_for_request, request)
        return self.user_for_request(request)

    @staticmethod
    def is_public_api(path: str, method: str) -> bool:
        """Allow session discovery, liveness probes, and auth endpoints without a prior session."""
        if method == "GET" and path in {"/api/v1/session", "/api/v1/health"}:
            return True
        return method == "POST" and path in {"/api/v1/auth/login", "/api/v1/auth/logout"}

    @staticmethod
    def is_model_settings_path(path: str) -> bool:
        """Identify the model-settings HTTP and SSE surface."""
        return path.startswith("/api/v1/admin/") or path == "/api/v1/model-settings/events"

    @classmethod
    def is_guest_allowed(cls, path: str, method: str) -> bool:
        """Allow full workspace use and read-only masked model settings for guests."""
        if not cls.is_model_settings_path(path):
            return method in {"GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH"}
        return method == "GET" and any(pattern.fullmatch(path) for pattern in _GUEST_MODEL_READS)
