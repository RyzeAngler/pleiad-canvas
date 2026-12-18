#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

trap 'kill 0' EXIT INT TERM

(
  cd "$ROOT_DIR/backend"
  uv run --no-sync uvicorn app.main:create_app --factory --reload --host 127.0.0.1 --port 8000
) &

(
  cd "$ROOT_DIR/frontend"
  npm run dev
) &

wait
