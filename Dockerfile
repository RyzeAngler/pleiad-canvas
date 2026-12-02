# Stage 1: Build React + TypeScript frontend
FROM node:22-slim AS web-builder

WORKDIR /build/apps/web
COPY apps/web/package.json apps/web/package-lock.json ./
RUN npm ci

COPY apps/web ./
RUN npm run build

# Stage 2: Python 3.12 runtime for FastAPI + Pleiad multi-agent service
FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_LINK_MODE=copy \
    CANVAS_PROJECT_ROOT=/app \
    CANVAS_DATA_DIR=/app/data \
    CANVAS_WEB_DIR=/app/apps/web/dist \
    CANVAS_AUTH_ENABLED=true \
    CANVAS_CREDENTIAL_BACKEND=file \
    CANVAS_COOKIE_SECURE=auto \
    CANVAS_ALLOWED_HOSTS="*" \
    PORT=8000

WORKDIR /app

# Install Noto CJK fonts for deterministic Pillow Chinese overlay rendering
RUN apt-get update \
    && apt-get install -y --no-install-recommends fonts-noto-cjk ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && pip install --no-cache-dir uv

COPY pyproject.toml uv.lock README.md ./
COPY apps/server ./apps/server
RUN uv sync --locked --no-dev

COPY --from=web-builder /build/apps/web/dist ./apps/web/dist

# Optional: include preloaded showcase projects in data/ if present in build context
RUN mkdir -p /app/data /app/var/artifacts

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8000\")}/api/v1/health', timeout=3)"

CMD ["sh", "-c", "exec uv run --no-sync uvicorn canvas.bootstrap.app:create_app --factory --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips '*' --timeout-graceful-shutdown 15"]
