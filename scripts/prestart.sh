#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$ROOT_DIR/backend"
uv run --no-sync python -c "
from app.core.config import Settings
from app.core.container import Services

services = Services.create(Settings.load())
services.database.initialize()
services.management.initialize()
print(f'Prestart workspace check OK: {services.settings.workspace}')
"
