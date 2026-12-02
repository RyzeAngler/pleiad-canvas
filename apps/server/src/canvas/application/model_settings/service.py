import asyncio
import hashlib
import hmac
import json
import logging
import re
from collections.abc import Callable
from typing import cast

import httpx

from canvas.contracts.http.commands import Command
from canvas.contracts.http.model_settings import (
    ActivateModels,
    DeactivateModel,
    ModelConfigurationView,
    ModelReceipt,
    ModelRoleSnapshot,
    ModelSettingsSnapshot,
    ModelTestSnapshot,
    ModelTestView,
    SaveModel,
    TestModel,
)
from canvas.domain.common import JsonMap, identity, now
from canvas.domain.errors import CanvasError
from canvas.domain.model_settings import REQUIRED_CHECKS, CheckName, ModelConfiguration, ModelRole
from canvas.infrastructure.content.store import ContentStore
from canvas.infrastructure.credentials.keychain import Credentials, default_credentials
from canvas.infrastructure.persistence.connection import Connection
from canvas.infrastructure.persistence.database import Database
from canvas.infrastructure.persistence.model_settings import ModelRoleState, ModelSettingsRepository
from canvas.infrastructure.providers.probes import ModelProbe, OpenAIProbe

LOGGER = logging.getLogger(__name__)


class ModelManagement:
    """Own versioned model configuration, exact tests and atomic role activation."""

    def __init__(
        self,
        database: Database,
        content: ContentStore,
        credentials: Credentials | None = None,
        probe: ModelProbe | None = None,
    ) -> None:
        """Bind product transactions, separate secret storage and the real test boundary."""
        self.database = database
        self.repository = ModelSettingsRepository()
        self.content = content
        self.credentials = default_credentials(database.workspace) if credentials is None else credentials
        self.probe = OpenAIProbe(content) if probe is None else probe
        self.wake = asyncio.Event()
        self.stopping = asyncio.Event()
        self.jobs: dict[str, asyncio.Task[None]] = {}
        self.slots = asyncio.Semaphore(2)

    def initialize(self) -> None:
        """Seed role settings and mark interrupted external tests as unknown."""
        with self.database.connect(write=True) as connection:
            self.repository.initialize(connection)
            self.migrate_vision(connection)
            for value in self.repository.tests(connection):
                if value["state"] == "running":
                    value.update(
                        state="unknown",
                        error={"code": "operation_unknown", "message": "上次测试中断，需核实原调用。"},
                    )
                    self.repository.update_test(connection, str(value["test_id"]), value)
                    self.repository.advance(connection)
        self.wake.set()

    def migrate_vision(self, connection: Connection) -> None:
        """Reuse an exactly verified legacy vision capability as an independent role."""
        target = self.repository.get_role(connection, "vision")
        source = self.repository.get_role(connection, "text")
        if target["draft"] is not None or target["active"] is not None or source["active"] is None:
            return
        configuration = self.repository.get_configuration(connection, source["active"])
        evidence = None
        for test in self.repository.tests(connection, "text"):
            if (
                test.get("configuration_id") == configuration.configuration_id
                and test.get("binding_fingerprint") == configuration.binding_fingerprint
                and test.get("adapter_version") == 1
                and any(
                    check.get("name") == "image_input" and check.get("state") == "passed"
                    for check in cast(list[JsonMap], test.get("checks", []))
                )
            ):
                evidence = test
                break
        if evidence is None:
            return
        values = configuration.model_dump(exclude={"configuration_id", "binding_fingerprint", "created_at"})
        values.update(role="vision", configuration_number=1)
        semantic = {
            key: values[key]
            for key in (
                "role",
                "api_type",
                "base_url",
                "model_name",
                "timeout_seconds",
                "text_options",
                "image_options",
            )
        }
        fingerprint = hashlib.sha256(
            json.dumps({**semantic, "adapter_version": 1}, sort_keys=True).encode()
        ).hexdigest()
        migrated = ModelConfiguration.model_validate(
            {
                **values,
                "configuration_id": identity("mc"),
                "binding_fingerprint": fingerprint,
            }
        )
        self.repository.add_configuration(connection, migrated)
        self.repository.install_role(connection, "vision", migrated.configuration_id)
        test_id = identity("mt")
        proof = {
            **evidence,
            "test_id": test_id,
            "role": "vision",
            "configuration_id": migrated.configuration_id,
            "binding_fingerprint": fingerprint,
            "checks": [{"name": "image_input", "state": "passed"}],
            "state": "passed",
            "source_test_id": evidence["test_id"],
            "source_configuration_id": configuration.configuration_id,
            "migration": "verified_legacy_vision",
            "provider_calls": 0,
        }
        self.repository.add_test(connection, test_id, "vision", proof)
        self.repository.advance(connection)

    def configuration(self, configuration_id: str) -> ModelConfiguration:
        """Read an exact immutable binding for a previously accepted execution."""
        with self.database.connect() as connection:
            return self.repository.get_configuration(connection, configuration_id)

    def active(self, role: ModelRole) -> ModelConfiguration | None:
        """Read the current role binding from one snapshot without revealing its secret."""
        with self.database.connect() as connection:
            row = self.repository.get_role(connection, role)
            return (
                None
                if row["active"] is None
                else self.repository.get_configuration(connection, row["active"])
            )

    def binding(self, connection: Connection, role: ModelRole) -> tuple[str, str] | None:
        """Freeze a role's active identity and fingerprint in the acceptance transaction."""
        row = self.repository.get_role(connection, role)
        if row["active"] is None:
            return None
        configuration = self.repository.get_configuration(connection, row["active"])
        return configuration.configuration_id, configuration.binding_fingerprint

    def credential(self, configuration: ModelConfiguration) -> str:
        """Resolve an exact configuration's immutable credential version.

        Raises:
            CanvasError: If the version has no credential or Keychain access fails.
        """
        if configuration.credential_version_id is None:
            raise CanvasError(409, "credential_missing", "请填写 API Key。")
        return self.credentials.get(configuration.credential_version_id)

    def check_revision(self, row: ModelRoleState, expected: int) -> None:
        """Reject a stale role mutation before it can affect any configuration."""
        if row["revision"] != expected:
            raise CanvasError(
                409,
                "revision_conflict",
                "模型设置已在其他窗口更新，请核对后重试。",
                {"revision": row["revision"]},
            )

    def projection(self, connection: Connection, role: ModelRole) -> ModelRoleSnapshot:
        """Return one role's draft, active binding and tests from the same snapshot."""
        row = self.repository.get_role(connection, role)
        tests = self.repository.tests(connection, role, limit=20)
        return ModelRoleSnapshot(
            role=role,
            revision=row["revision"],
            draft=None
            if row["draft"] is None
            else ModelConfigurationView.from_configuration(
                self.repository.get_configuration(connection, row["draft"])
            ),
            active=None
            if row["active"] is None
            else ModelConfigurationView.from_configuration(
                self.repository.get_configuration(connection, row["active"])
            ),
            tests=[self.public_test(value) for value in tests],
        )

    def snapshot(self, role: ModelRole | None = None) -> ModelSettingsSnapshot:
        """Read selected roles with a consistent configuration sequence."""
        with self.database.connect() as connection:
            roles = ("text", "vision", "image") if role is None else (role,)
            return ModelSettingsSnapshot(
                configuration_sequence=self.repository.sequence(connection),
                roles=[self.projection(connection, cast(ModelRole, item)) for item in roles],
            )

    def command(
        self,
        command_id: str,
        scope: str,
        payload: JsonMap,
        mutation: Callable[[Connection], JsonMap],
    ) -> ModelReceipt:
        """Commit a management mutation with an HMAC-only command digest.

        Args:
            command_id: Stable identity used to recover a lost acknowledgement.
            scope: Exact role and operation scope.
            payload: Semantic input used only in memory for digesting.
            mutation: Local mutation with no external model calls.

        Returns:
            A durable original receipt for identical retries.

        Raises:
            CanvasError: If an identity is reused for a different payload.
        """
        with self.database.connect(write=True) as connection:
            key = self.repository.digest_key(connection)
            digest = hmac.new(
                key.encode(),
                json.dumps([scope, payload], sort_keys=True, ensure_ascii=False).encode(),
                hashlib.sha256,
            ).hexdigest()
            existing = self.repository.find_command_receipt(connection, command_id)
            if existing is not None:
                if existing[0] != digest:
                    raise CanvasError(409, "command_conflict", "请求身份对应的内容发生变化。")
                return ModelReceipt.model_validate_json(existing[1]).model_copy(update={"duplicate": True})
            result = mutation(connection)
            receipt = ModelReceipt(
                command_id=command_id,
                configuration_sequence=self.repository.sequence(connection),
                result=result,
            )
            self.repository.save_receipt(connection, command_id, digest, receipt)
            return receipt

    def receipt(self, command_id: str) -> ModelReceipt:
        """Recover an original management receipt without replaying an external call."""
        with self.database.connect() as connection:
            return self.repository.receipt(connection, command_id)

    def save(self, role: ModelRole, command: SaveModel) -> ModelReceipt:
        """Save a validated draft, reusing its identity when no semantic input changed."""
        allowed_types = (
            {"openai_chat_completions", "volcengine_chat"}
            if role in {"text", "vision"}
            else {"openai_images", "volcengine_images"}
        )
        if command.api_type not in allowed_types:
            raise CanvasError(422, "invalid_configuration", "接口类型与模型角色不符。")
        payload = command.model_dump(mode="json")
        if command.credential_change.api_key is not None:
            payload["credential_change"]["api_key"] = command.credential_change.api_key.get_secret_value()

        def mutation(connection: Connection) -> JsonMap:
            """Install one immutable draft while holding the role's write transaction."""
            row = self.repository.get_role(connection, role)
            self.check_revision(row, command.expected_revision)
            basis_id = row["draft"] if row["draft"] is not None else row["active"]
            if command.base_configuration_id != basis_id:
                raise CanvasError(409, "revision_conflict", "草稿基准已改变，请重新读取模型设置。")
            basis = None if basis_id is None else self.repository.get_configuration(connection, basis_id)
            credential = None if basis is None else basis.credential_version_id
            operation = command.credential_change.operation
            if operation == "clear":
                credential = None
            elif operation == "replace":
                secret = command.credential_change.api_key
                if secret is None:
                    raise RuntimeError("Validated replacement is missing its secret")
                credential = identity("credential")
                self.credentials.put(credential, secret.get_secret_value())
            values = {
                "role": role,
                "api_type": command.api_type,
                "base_url": command.base_url,
                "model_name": command.model_name,
                "timeout_seconds": command.timeout_seconds,
                "text_options": command.text_options,
                "image_options": command.image_options,
            }
            fingerprint = hashlib.sha256(
                json.dumps({**values, "adapter_version": 1}, sort_keys=True).encode()
            ).hexdigest()
            if (
                basis is not None
                and basis.binding_fingerprint == fingerprint
                and basis.credential_version_id == credential
            ):
                if row["draft"] is None:
                    self.repository.set_draft(connection, role, basis.configuration_id)
                    self.repository.advance(connection)
                return {
                    **self.projection(connection, role).model_dump(mode="json", exclude_unset=True),
                    "configuration_created": False,
                }
            number = self.repository.next_configuration_number(connection, role)
            configuration = ModelConfiguration(
                configuration_id=identity("mc"),
                configuration_number=number,
                credential_version_id=credential,
                binding_fingerprint=fingerprint,
                **values,
            )
            self.repository.add_configuration(connection, configuration)
            self.repository.set_draft(connection, role, configuration.configuration_id)
            self.repository.advance(connection)
            return {
                **self.projection(connection, role).model_dump(mode="json", exclude_unset=True),
                "configuration_created": True,
            }

        return self.command(command.command_id, f"save:{role}", payload, mutation)

    def test(self, role: ModelRole, command: TestModel) -> ModelReceipt:
        """Durably authorize bounded external checks for the exact saved draft."""
        checks = set(command.checks)
        if not checks <= (REQUIRED_CHECKS[role] | ({"image_input"} if role == "text" else set())):
            raise CanvasError(422, "capability_unsupported", "所选测试不适用于该模型角色。")
        needed = (2 if "tool_calling" in checks else int("conversation" in checks)) + sum(
            name in checks for name in ("image_input", "image_generate", "reference_edit")
        )
        if needed > command.max_provider_calls:
            raise CanvasError(422, "test_call_limit", "本次测试的调用次数上限不足。")

        def mutation(connection: Connection) -> JsonMap:
            """Create queued test work without performing a network side effect."""
            configuration = self.repository.get_configuration(connection, command.configuration_id)
            if (
                configuration.role != role
                or self.repository.get_role(connection, role)["draft"] != configuration.configuration_id
            ):
                raise CanvasError(409, "revision_conflict", "请测试当前保存的草稿。")
            if configuration.credential_version_id is None:
                raise CanvasError(409, "credential_missing", "请填写 API Key。")
            test_id = identity("mt")
            value = {
                "test_id": test_id,
                "role": role,
                "configuration_id": configuration.configuration_id,
                "binding_fingerprint": configuration.binding_fingerprint,
                "adapter_version": 1,
                "state": "queued",
                "checks": [{"name": name, "state": "not_tested"} for name in command.checks],
                "max_provider_calls": command.max_provider_calls,
                "provider_calls": 0,
                "preview_ids": [],
                "error": None,
                "created_at": now(),
            }
            self.repository.add_test(connection, test_id, role, value)
            self.repository.advance(connection)
            return {"test_id": test_id, "configuration_id": configuration.configuration_id, "state": "queued"}

        receipt = self.command(command.command_id, f"test:{role}", command.model_dump(mode="json"), mutation)
        self.wake.set()
        return receipt

    def test_projection(self, test_id: str) -> ModelTestSnapshot:
        """Return an exact test and management sequence from one read snapshot."""
        with self.database.connect() as connection:
            value = self.repository.get_test(connection, test_id)
            return ModelTestSnapshot.model_validate(
                {
                    "configuration_sequence": self.repository.sequence(connection),
                    **self.public_test(value).model_dump(mode="json", exclude_unset=True),
                }
            )

    def public_test(self, value: JsonMap) -> ModelTestView:
        """Project test facts without exposing signed provider download addresses."""
        public = dict(value)
        sources = cast(dict[str, JsonMap], public.pop("image_sources", {}))
        checks = cast(list[dict[str, str]], value["checks"])
        requested = {entry["name"] for entry in checks}
        public["can_retry_preview"] = (
            value["state"] in {"failed", "unknown"}
            and bool(requested)
            and requested <= {"image_generate", "reference_edit"}
            and requested <= sources.keys()
        )
        return ModelTestView.model_validate(public)

    def activate(self, command: ActivateModels) -> ModelReceipt:
        """Validate all exact test evidence and atomically switch the target roles."""

        def mutation(connection: Connection) -> JsonMap:
            """Check every target before changing any role's active pointer."""
            for target in command.roles:
                row = self.repository.get_role(connection, target.role)
                self.check_revision(row, target.expected_revision)
                configuration = self.repository.get_configuration(connection, target.configuration_id)
                if configuration.role != target.role or row["draft"] != target.configuration_id:
                    raise CanvasError(409, "revision_conflict", "待启用配置已改变。")
                self.credential(configuration)
                covered: set[str] = set()
                for test_id in target.test_ids:
                    test = self.repository.get_test(connection, test_id)
                    if (
                        test["configuration_id"] != configuration.configuration_id
                        or test["state"] != "passed"
                    ):
                        raise CanvasError(409, "model_test_required", "测试记录与待启用配置不符。")
                    if (
                        test["binding_fingerprint"] != configuration.binding_fingerprint
                        or test["adapter_version"] != 1
                    ):
                        raise CanvasError(409, "model_test_required", "模型适配已变化，请重新测试。")
                    for check in cast(list[dict[str, str]], test["checks"]):
                        if check["state"] == "passed":
                            covered.add(check["name"])
                missing = REQUIRED_CHECKS[target.role] - covered
                if missing:
                    raise CanvasError(
                        409,
                        "model_test_required",
                        "请完成模型能力测试。",
                        {"missing_checks": cast(list, sorted(missing))},
                    )
            for target in command.roles:
                self.repository.set_active(connection, target.role, target.configuration_id)
            self.repository.advance(connection)
            return {
                "roles": [
                    self.projection(connection, target.role).model_dump(mode="json", exclude_unset=True)
                    for target in command.roles
                ]
            }

        return self.command(command.command_id, "activate", command.model_dump(mode="json"), mutation)

    def deactivate(self, role: ModelRole, command: DeactivateModel) -> ModelReceipt:
        """Stop new admissions through a role and preserve immutable historical versions."""

        def mutation(connection: Connection) -> JsonMap:
            """Clear only the active role pointer under its revision check."""
            self.check_revision(self.repository.get_role(connection, role), command.expected_revision)
            self.repository.set_active(connection, role, None)
            self.repository.advance(connection)
            return self.projection(connection, role).model_dump(mode="json", exclude_unset=True)

        return self.command(
            command.command_id, f"deactivate:{role}", command.model_dump(mode="json"), mutation
        )

    def update_test(self, test_id: str, changes: JsonMap) -> None:
        """Commit test state and advance the management sequence together."""
        with self.database.connect(write=True) as connection:
            value = {**self.repository.get_test(connection, test_id), **changes}
            self.repository.update_test(connection, test_id, value)
            self.repository.advance(connection)

    def record_call(self, test_id: str) -> None:
        """Persist each submission before transport and enforce its authorized call limit."""
        with self.database.connect(write=True) as connection:
            value = self.repository.get_test(connection, test_id)
            count = cast(int, value["provider_calls"])
            if count >= cast(int, value["max_provider_calls"]):
                raise CanvasError(409, "test_call_limit", "测试已达到本次授权的调用次数上限。")
            value["provider_calls"] = count + 1
            self.repository.update_test(connection, test_id, value)
            self.repository.advance(connection)

    def record_check(self, test_id: str, name: str) -> None:
        """Preserve a verified capability even if a later check fails."""
        with self.database.connect(write=True) as connection:
            value = self.repository.get_test(connection, test_id)
            checks = cast(list[dict[str, str]], value["checks"])
            for check in checks:
                if check["name"] == name:
                    check["state"] = "passed"
            self.repository.update_test(connection, test_id, value)
            self.repository.advance(connection)

    def record_image(self, test_id: str, name: str, source: JsonMap) -> None:
        """Retain an accepted result source before its original download or decode."""
        with self.database.connect(write=True) as connection:
            value = self.repository.get_test(connection, test_id)
            sources = cast(dict[str, JsonMap], value.setdefault("image_sources", {}))
            sources[name] = source
            self.repository.update_test(connection, test_id, value)
            self.repository.advance(connection)

    def retry_preview(self, test_id: str, command: Command) -> ModelReceipt:
        """Queue only rereading an original provider result without another paid submission."""

        def mutation(connection: Connection) -> JsonMap:
            """Verify that every requested image already has an accepted result source."""
            value = self.repository.get_test(connection, test_id)
            if not self.public_test(value).can_retry_preview:
                raise CanvasError(409, "preview_retry_unavailable", "该测试没有可重新读取的原结果。")
            value.update(state="retrying_preview", error=None)
            self.repository.update_test(connection, test_id, value)
            self.repository.advance(connection)
            return {"test_id": test_id, "state": "retrying_preview"}

        receipt = self.command(
            command.command_id, f"retry-preview:{test_id}", command.model_dump(mode="json"), mutation
        )
        self.wake.set()
        return receipt

    def log_failure(self, test_id: str, error: Exception, code: str) -> None:
        """Log original traceback locations without provider bodies or signed URLs."""
        request_id = error.details.get("provider_request_id") if isinstance(error, CanvasError) else None
        safe_error = RuntimeError(f"Provider failure ({type(error).__name__})")
        LOGGER.error(
            "Model test failed test_id=%s code=%s provider_request_id=%s",
            test_id,
            code,
            request_id,
            exc_info=(RuntimeError, safe_error, error.__traceback__),
        )

    async def perform_test(self, test_id: str) -> None:
        """Execute accepted work once and persist unknown external outcomes on interruption."""
        async with self.slots:
            with self.database.connect() as connection:
                value = self.repository.get_test(connection, test_id)
            if value["state"] not in {"queued", "retrying_preview"}:
                return
            retrying = value["state"] == "retrying_preview"
            self.update_test(test_id, {"state": "running"})
            try:
                configuration = self.configuration(str(value["configuration_id"]))
                checks = cast(
                    list[CheckName], [entry["name"] for entry in cast(list[dict[str, str]], value["checks"])]
                )
                if retrying:
                    sources = cast(dict[str, JsonMap], value["image_sources"])
                    reader = self.probe if isinstance(self.probe, OpenAIProbe) else OpenAIProbe(self.content)
                    previews = [await reader.image(sources[name]) for name in checks]
                    self.update_test(
                        test_id,
                        {
                            "state": "passed",
                            "error": None,
                            "checks": [{"name": name, "state": "passed"} for name in checks],
                            "preview_ids": cast(list, previews),
                            "completed_at": now(),
                        },
                    )
                    return
                key = await asyncio.to_thread(self.credential, configuration)
                result = await self.probe.run(
                    configuration,
                    key,
                    checks,
                    cast(int, value["max_provider_calls"]),
                    lambda: self.record_call(test_id),
                    lambda name: self.record_check(test_id, name),
                    lambda name, source: self.record_image(test_id, name, source),
                )
                self.update_test(
                    test_id,
                    {
                        "state": "passed",
                        "checks": [{"name": name, "state": state} for name, state in result.checks.items()],
                        "provider_calls": result.provider_calls,
                        "preview_ids": list(result.previews),
                        "completed_at": now(),
                    },
                )
            except asyncio.CancelledError:
                self.update_test(
                    test_id,
                    {
                        "state": "unknown",
                        "error": {"code": "operation_unknown", "message": "测试已中断，请核实原调用。"},
                    },
                )
                raise
            except httpx.TransportError as error:
                self.log_failure(test_id, error, "operation_unknown")
                self.update_test(
                    test_id,
                    {
                        "state": "unknown",
                        "error": {"code": "operation_unknown", "message": "连接中断，原测试结果待核实。"},
                    },
                )
            except httpx.HTTPStatusError as error:
                self.log_failure(test_id, error, "preview_download_failed")
                self.update_test(
                    test_id,
                    {
                        "state": "failed",
                        "error": {"code": "preview_download_failed", "message": "测试图片下载失败。"},
                    },
                )
            except CanvasError as error:
                self.log_failure(test_id, error, error.code)
                state = "unknown" if error.code == "operation_unknown" else "failed"
                self.update_test(
                    test_id,
                    {
                        "state": state,
                        "error": {"code": error.code, "message": error.message, **error.details},
                    },
                )

    def _pending_tests(self) -> list[str]:
        """Read queued model tests in a single transaction."""
        with self.database.connect() as connection:
            return self.repository.pending_tests(connection)

    async def run_tests(self) -> None:
        """Own every queued test task until explicit service shutdown."""
        async with asyncio.TaskGroup() as group:
            while not self.stopping.is_set():
                await self.wake.wait()
                self.wake.clear()
                if self.stopping.is_set():
                    break
                test_ids = await self.database.read_async(self._pending_tests)
                if self.stopping.is_set():
                    break
                self.jobs = {test_id: task for test_id, task in self.jobs.items() if not task.done()}
                for test_id in test_ids:
                    if test_id not in self.jobs:
                        self.jobs[test_id] = group.create_task(self.perform_test(test_id))
        self.jobs.clear()

    async def shutdown(self) -> None:
        """Stop new tests and cancel owned calls while retaining their unknown status."""
        self.stopping.set()
        for job in self.jobs.values():
            job.cancel()
        self.wake.set()

    def preview(self, test_id: str, preview_id: str) -> bytes:
        """Read verified preview content owned by the requested model test."""
        test = self.test_projection(test_id)
        if re.fullmatch(r"[0-9a-f]{64}", preview_id) is None or preview_id not in test.preview_ids:
            raise CanvasError(404, "resource_not_found", "测试图片不存在。")
        return self.content.read_blob(preview_id)

    def fixture(self) -> bytes:
        """Return the same fixed image used by provider capability checks."""
        return OpenAIProbe(self.content).fixture()

    def bindings(self) -> JsonMap:
        """Project role availability and its watermark without credential information."""
        with self.database.connect() as connection:
            return {
                "configuration_sequence": self.repository.sequence(connection),
                "configured_roles": {
                    role: self.repository.get_role(connection, role)["active"] is not None
                    for role in ("text", "vision", "image")
                },
            }
