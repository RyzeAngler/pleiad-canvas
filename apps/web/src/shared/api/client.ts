export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string,
  ) {
    super(message);
  }
}

export async function read<T>(path: string, signal?: AbortSignal): Promise<T> {
  return decode<T>(await fetch(`/api/v1${path}`, { signal }));
}

async function decode<T>(response: Response): Promise<T> {
  const raw = await response.text();
  let value: Record<string, unknown> | null = null;
  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        value = parsed as Record<string, unknown>;
      }
    } catch {
      if (!response.ok) {
        throw new ApiError(
          response.status,
          response.status >= 500
            ? "服务暂时不可用，请稍后重试。"
            : `请求失败（HTTP ${response.status}）。`,
          "http_error",
        );
      }
      throw new ApiError(response.status, "服务返回格式无效，请重试。", "invalid_response");
    }
  }
  if (!response.ok) {
    const err =
      value?.error && typeof value.error === "object"
        ? (value.error as Record<string, unknown>)
        : null;
    throw new ApiError(
      response.status,
      typeof err?.message === "string" ? err.message : "请求失败，请重试。",
      typeof err?.code === "string" ? err.code : "http_error",
    );
  }
  return (value ?? {}) as T;
}

export async function send(path: string, body: Record<string, unknown> | FormData, method: "POST" | "PUT" | "PATCH" = "POST"): Promise<unknown> {
  const session = await read<{ csrf_token: string }>("/session");
  const multipart = body instanceof FormData;
  const response = await fetch(`/api/v1${path}`, {
    method,
    headers: { "X-Canvas-CSRF": session.csrf_token, ...(multipart ? {} : { "Content-Type": "application/json" }) },
    body: multipart ? body : JSON.stringify(body),
  });
  return decode<unknown>(response);
}
