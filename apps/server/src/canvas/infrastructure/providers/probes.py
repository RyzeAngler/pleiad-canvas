import base64
import hashlib
import io
import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal, Protocol, cast

import httpx
from PIL import Image
from pleiad.messages.images import ImageReadScope, ImageReference, ResolvedImage, resolve_images
from pleiad.models.images.client import ImageClient
from pleiad.models.images.contracts import (
    ImageEditRequest,
    ImageGenerationRequest,
    ImageRecovery,
    ImageResult,
)
from pleiad.models.images.errors import ImageOperationError
from pydantic import ValidationError

from canvas.domain.common import JsonMap, identity
from canvas.domain.errors import CanvasError
from canvas.domain.model_settings import CheckName, ModelConfiguration
from canvas.infrastructure.content.store import MAX_UPLOAD, ContentStore
from canvas.infrastructure.providers.chat import openai_chat_options


@dataclass(frozen=True)
class ProbeResult:
    """Return only verified check results and locally installed preview hashes."""

    checks: dict[str, str]
    provider_calls: int
    previews: tuple[str, ...] = ()


class ModelProbe(Protocol):
    """Execute explicitly authorized checks against one immutable model binding."""

    async def run(
        self,
        configuration: ModelConfiguration,
        key: str,
        checks: list[CheckName],
        max_calls: int,
        on_call: Callable[[], None],
        on_check: Callable[[str], None],
        on_image: Callable[[str, JsonMap], None],
    ) -> ProbeResult:
        """Perform checks without automatic network retries."""
        ...


class OpenAIProbe:
    """Compose SDK image adapters with transport-level text capability diagnostics.

    Pleiad 0.3's text client has no public transport/request-hook injection and
    sanitizes request IDs and quota details. Keep text diagnostics here until
    those contracts can preserve actual submission counting and safe diagnostics.
    """

    def __init__(self, content: ContentStore, transport: httpx.AsyncBaseTransport | None = None) -> None:
        """Bind verified preview storage and an optional deterministic test transport."""
        self.content = content
        self.transport = transport

    def fixture(self) -> bytes:
        """Create the fixed red-and-blue image displayed before a vision or edit test."""
        picture = Image.new("RGB", (128, 128), "red")
        picture.paste("blue", (64, 0, 128, 128))
        output = io.BytesIO()
        picture.save(output, format="PNG")
        return output.getvalue()

    async def request(
        self,
        client: httpx.AsyncClient,
        path: str,
        *,
        json_body: dict[str, object] | None = None,
        data: dict[str, object] | None = None,
        files: dict[str, tuple[str, bytes, str]] | None = None,
    ) -> JsonMap:
        """Read a bounded JSON response while preserving ambiguous transport outcomes.

        Raises:
            CanvasError: If the service rejects a request or returns invalid output.
            httpx.TransportError: If external acceptance cannot be determined.
        """
        async with client.stream("POST", path, json=json_body, data=data, files=files) as response:
            body = bytearray()
            async for part in response.aiter_bytes():
                body.extend(part)
                if len(body) > 40 * 1024 * 1024:
                    raise CanvasError(502, "provider_output_invalid", "模型返回内容过大。")
        details: JsonMap = {}
        request_id = response.headers.get("x-request-id")
        if request_id is not None:
            details["provider_request_id"] = request_id
        if response.status_code >= 500:
            raise CanvasError(502, "operation_unknown", "服务返回异常，需核实原测试结果。", details)
        if not response.is_success:
            codes = {
                401: ("provider_authentication_failed", "API Key 无效或已失效。"),
                403: ("provider_access_denied", "当前账号无权使用该模型。"),
                404: ("provider_model_not_found", "模型或接口地址不存在。"),
                429: ("provider_rate_or_quota_limit", "请求受限，请核对额度或限流状态。"),
            }
            code, message = codes.get(
                response.status_code,
                (
                    "provider_rejected",
                    f"模型服务拒绝请求（HTTP {response.status_code}）。",
                ),
            )
            try:
                error_body = json.loads(body)
            except ValueError as error:
                raise CanvasError(response.status_code, code, message, details) from error
            if isinstance(error_body, dict) and isinstance(error_body.get("error"), dict):
                provider_error = error_body["error"]
                labels: set[str] = set()
                for label in (provider_error.get("code"), provider_error.get("type")):
                    if label is not None and not isinstance(label, str):
                        raise CanvasError(502, "provider_output_invalid", "模型错误响应结构不正确。", details)
                    if label is not None:
                        labels.add(label)
                if labels & {"insufficient_quota", "quota_exceeded", "billing_hard_limit_reached"}:
                    code, message = "provider_quota_exceeded", "模型额度不足，请核对账号余额或配额。"
                elif labels & {"rate_limit_exceeded", "too_many_requests"}:
                    code, message = "provider_rate_limited", "请求过于频繁，请稍后重试。"
            raise CanvasError(response.status_code, code, message, details)
        try:
            value = json.loads(body)
        except ValueError as error:
            raise CanvasError(502, "provider_output_invalid", "模型返回了无效 JSON。") from error
        if not isinstance(value, dict):
            raise CanvasError(502, "provider_output_invalid", "模型响应结构不正确。")
        return value

    def message(self, response: JsonMap) -> JsonMap:
        """Validate the first actual assistant choice before inspecting its fields."""
        choices = response.get("choices")
        if not isinstance(choices, list) or not choices or not isinstance(choices[0], dict):
            raise CanvasError(502, "provider_output_invalid", "模型没有返回回答。")
        message = choices[0].get("message")
        if not isinstance(message, dict):
            raise CanvasError(502, "provider_output_invalid", "模型回答结构不正确。")
        return message

    async def run(
        self,
        configuration: ModelConfiguration,
        key: str,
        checks: list[CheckName],
        max_calls: int,
        on_call: Callable[[], None],
        on_check: Callable[[str], None],
        on_image: Callable[[str, JsonMap], None],
    ) -> ProbeResult:
        """Run the selected checks and verify actual text, tool or image output."""
        needed = 0
        if "conversation" in checks or "tool_calling" in checks:
            needed += 2 if "tool_calling" in checks else 1
        needed += sum(name in checks for name in ("image_input", "image_generate", "reference_edit"))
        if needed > max_calls:
            raise CanvasError(422, "test_call_limit", "本次测试的调用次数上限不足。")
        output_limit = 2048
        if configuration.text_options is not None:
            output_limit = cast(int, configuration.text_options["max_output_tokens"])
        text_parameters: dict[str, object] = {
            "model": configuration.model_name,
            "max_completion_tokens": output_limit,
            **openai_chat_options(configuration),
        }
        if configuration.api_type == "volcengine_chat":
            text_parameters["thinking"] = {"type": "disabled"}
        passed: dict[str, str] = {}
        previews: list[str] = []
        calls = 0

        async def record_request(request: httpx.Request) -> None:
            """Record an authorized submission immediately before network transport."""
            if request.method == "POST":
                on_call()

        async with httpx.AsyncClient(
            base_url=configuration.base_url + "/",
            headers={"Authorization": f"Bearer {key}"},
            timeout=configuration.timeout_seconds,
            follow_redirects=False,
            transport=self.transport,
            event_hooks={"request": [record_request]},
        ) as client:
            if "conversation" in checks or "tool_calling" in checks:
                messages: list[dict[str, object]] = [{"role": "user", "content": "Reply with CANVAS_OK."}]
                payload: dict[str, object] = {**text_parameters, "messages": messages}
                if "tool_calling" in checks:
                    messages[0]["content"] = (
                        "Call canvas_echo with value CANVAS_OK, then repeat the tool result."
                    )
                    payload["tools"] = [
                        {
                            "type": "function",
                            "function": {
                                "name": "canvas_echo",
                                "description": "Echo the provided value without side effects.",
                                "parameters": {
                                    "type": "object",
                                    "properties": {"value": {"type": "string"}},
                                    "required": ["value"],
                                    "additionalProperties": False,
                                },
                            },
                        }
                    ]
                    payload["tool_choice"] = {"type": "function", "function": {"name": "canvas_echo"}}
                calls += 1
                first = self.message(await self.request(client, "chat/completions", json_body=payload))
                if "tool_calling" in checks:
                    tool_calls = first.get("tool_calls")
                    if (
                        not isinstance(tool_calls, list)
                        or len(tool_calls) != 1
                        or not isinstance(tool_calls[0], dict)
                    ):
                        raise CanvasError(502, "test_tool_failed", "模型没有完成工具调用。")
                    tool = tool_calls[0]
                    function = tool.get("function")
                    if not isinstance(function, dict) or function.get("name") != "canvas_echo":
                        raise CanvasError(502, "test_tool_failed", "模型调用了错误的测试工具。")
                    try:
                        arguments = json.loads(str(function["arguments"]))
                    except (KeyError, ValueError) as error:
                        raise CanvasError(502, "test_tool_failed", "工具参数无效。") from error
                    if arguments != {"value": "CANVAS_OK"} or not isinstance(tool.get("id"), str):
                        raise CanvasError(502, "test_tool_failed", "工具参数或身份无效。")
                    messages.append(dict(first))
                    messages.append({"role": "tool", "tool_call_id": tool["id"], "content": "CANVAS_OK"})
                    calls += 1
                    first = self.message(
                        await self.request(
                            client,
                            "chat/completions",
                            json_body={
                                **text_parameters,
                                "messages": messages,
                            },
                        )
                    )
                answer = first.get("content")
                if not isinstance(answer, str) or "CANVAS_OK" not in answer:
                    raise CanvasError(502, "test_conversation_failed", "模型没有返回测试结果。")
                if "conversation" in checks:
                    passed["conversation"] = "passed"
                    on_check("conversation")
                if "tool_calling" in checks:
                    passed["tool_calling"] = "passed"
                    on_check("tool_calling")
            if "image_input" in checks:
                calls += 1
                message = self.message(
                    await self.request(
                        client,
                        "chat/completions",
                        json_body={
                            **text_parameters,
                            "messages": [
                                {
                                    "role": "user",
                                    "content": [
                                        {
                                            "type": "text",
                                            "text": "Name the color filling the LEFT half. One English word.",
                                        },
                                        {
                                            "type": "image_url",
                                            "image_url": {
                                                "url": "data:image/png;base64,"
                                                + base64.b64encode(self.fixture()).decode()
                                            },
                                        },
                                    ],
                                }
                            ],
                        },
                    )
                )
                answer = message.get("content")
                if not isinstance(answer, str) or answer.strip().lower().rstrip(".") != "red":
                    raise CanvasError(502, "test_vision_failed", "看图回答与测试图片不符。")
                passed["image_input"] = "passed"
                on_check("image_input")
            for name in ("image_generate", "reference_edit"):
                if name not in checks:
                    continue
                calls += 1
                previews.append(await self.image_probe(configuration, key, name, on_call, on_image))
                passed[name] = "passed"
                on_check(name)
        return ProbeResult(passed, calls, tuple(previews))

    async def image_probe(
        self,
        configuration: ModelConfiguration,
        key: str,
        name: str,
        on_call: Callable[[], None],
        on_image: Callable[[str, JsonMap], None],
    ) -> str:
        """Submit through SDK adapters and persist original recovery before materialization."""
        provider: Literal["openai", "volcengine"] = (
            "volcengine" if configuration.api_type == "volcengine_images" else "openai"
        )
        client = ImageClient(
            provider=provider,
            model=configuration.model_name,
            api_key=key,
            base_url=configuration.base_url,
            timeout_seconds=configuration.timeout_seconds,
            max_output_bytes=MAX_UPLOAD,
            transport=self.transport,
            download_transport=self.transport,
        )

        async def record_request(request: httpx.Request) -> None:
            """Count the SDK's actual paid submission, after local request validation."""
            if request.method == "POST":
                on_call()

        # HTTPX owns request hooks; the SDK still owns provider adaptation and transport.
        client.client.event_hooks["request"].append(record_request)
        options = configuration.image_options or {}
        operation_id = identity("model_probe")
        arguments = {
            "operation_id": operation_id,
            "prompt": "Create a simple green ceramic cup on a plain white background."
            if name == "image_generate"
            else "Make the red half green. Keep the blue half unchanged.",
            "count": 1,
            "size": options.get("size", "auto"),
            "quality": options.get("quality", "auto"),
            "output_format": "png",
            "provider_options": {"watermark": options.get("watermark", False)}
            if provider == "volcengine"
            else {},
        }
        try:
            scope = None
            images: tuple[ResolvedImage, ...] = ()
            request: ImageGenerationRequest
            if name == "reference_edit":
                raw = self.fixture()
                reference = ImageReference(
                    reference="model-test-fixture",
                    sha256=hashlib.sha256(raw).hexdigest(),
                    mime="image/png",
                    width=128,
                    height=128,
                )
                scope = ImageReadScope(session_id="model-test", run_id=operation_id)

                async def fixture_resolver(
                    image: ImageReference, read_scope: ImageReadScope
                ) -> ResolvedImage:
                    """Authorize only this fixed probe image and its single operation."""
                    if image != reference or read_scope != scope:
                        raise ValueError("Image probe reference does not match its original scope")
                    return ResolvedImage(image=image, data=raw)

                request = ImageEditRequest.model_validate(
                    {
                        **arguments,
                        "references": (reference,),
                        "base_reference": reference,
                    }
                )
                images = await resolve_images(
                    request.references, fixture_resolver, scope, client.image_limits
                )
            else:
                request = ImageGenerationRequest.model_validate(arguments)
            client.validate_capabilities(request)
            client.adapter.validate(client.model, request)
            recovery = await client.send(request, images, scope=scope)
            digest = self.content.install(recovery.model_dump_json().encode())
            on_image(
                name,
                {
                    "kind": "image_recovery",
                    "recovery_hash": digest,
                    "provider": provider,
                    "base_url": configuration.base_url,
                    "timeout_seconds": configuration.timeout_seconds,
                },
            )
            return self.image_preview(await client.materialize(recovery))
        except ImageOperationError as error:
            raise self.image_error(error) from error
        except (ValueError, ValidationError) as error:
            raise CanvasError(502, "provider_output_invalid", "图片测试参数或返回内容无效。") from error
        finally:
            await client.aclose()

    def image_error(self, error: ImageOperationError) -> CanvasError:
        """Keep SDK acceptance and recovery semantics in product-safe test errors."""
        code, message = {
            "acceptance_unknown": ("operation_unknown", "图片调用结果待核实，请勿重复生成。"),
            "download_failed": ("preview_download_failed", "测试图片下载失败，可重取原结果。"),
            "authentication": ("provider_authentication_failed", "API Key 无效或无访问权限。"),
            "rate_limit": ("provider_rate_limited", "请求过于频繁，请稍后重试。"),
            "quota": ("provider_quota_exceeded", "模型额度不足，请核对账号余额或配额。"),
            "invalid_response": ("provider_output_invalid", "图片服务返回内容无效。"),
        }.get(error.code, ("provider_rejected", "图片服务拒绝了该测试请求。"))
        details: JsonMap = {}
        if error.provider_request_id is not None:
            details["provider_request_id"] = error.provider_request_id
        return CanvasError(502, code, message, details)

    def image_preview(self, result: ImageResult) -> str:
        """Decode the actual SDK output before declaring a capability verified."""
        if len(result.images) != 1:
            raise CanvasError(502, "provider_output_invalid", "图片测试应返回一张实际图片。")
        image = result.images[0]
        return self.content.prepare(image.data, image.mime).normalized_hash

    async def recover_image(self, source: JsonMap) -> str:
        """Recover the durable SDK response with no provider submission or credential lookup."""
        recovery = ImageRecovery.model_validate_json(self.content.read_blob(str(source["recovery_hash"])))
        provider = source["provider"]
        if provider not in {"openai", "volcengine"}:
            raise CanvasError(409, "provider_output_invalid", "原图片测试绑定无效。")
        client = ImageClient(
            provider=cast(Literal["openai", "volcengine"], provider),
            model=recovery.model_name,
            api_key="download-only",
            base_url=str(source["base_url"]),
            timeout_seconds=cast(float, source["timeout_seconds"]),
            max_output_bytes=MAX_UPLOAD,
            transport=self.transport,
            download_transport=self.transport,
        )
        try:
            return self.image_preview(await client.recover(recovery))
        except ImageOperationError as error:
            raise self.image_error(error) from error
        finally:
            await client.aclose()

    async def image(self, source: JsonMap) -> str:
        """Read a saved original result and install its verified normalized preview."""
        if source["kind"] in {"image_recovery", "sdk.image"}:
            return await self.recover_image(source)
        if source["kind"] == "content":
            digest = str(source["content_hash"])
            raw = self.content.read_blob(digest)
        elif source["kind"] == "url":
            async with (
                httpx.AsyncClient(timeout=60, transport=self.transport) as download,
                download.stream("GET", str(source["url"])) as result,
            ):
                result.raise_for_status()
                parts = bytearray()
                async for part in result.aiter_bytes():
                    parts.extend(part)
                    if len(parts) > MAX_UPLOAD:
                        raise CanvasError(502, "provider_output_invalid", "测试图片超过大小限制。")
                raw = bytes(parts)
        else:
            raise CanvasError(409, "provider_output_invalid", "原测试图片来源无效。")
        try:
            with Image.open(io.BytesIO(raw)) as picture:
                mime = None if picture.format is None else Image.MIME.get(picture.format)
        except (OSError, Image.DecompressionBombError) as error:
            raise CanvasError(502, "provider_output_invalid", "测试图片无法解码。") from error
        if mime is None:
            raise CanvasError(502, "provider_output_invalid", "测试图片类型无效。")
        return self.content.prepare(raw, mime).normalized_hash
