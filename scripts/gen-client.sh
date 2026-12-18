#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

echo "Syncing OpenAPI and event contracts from FastAPI..."
cd "$ROOT_DIR/frontend"
npm run contracts:generate
echo "Contract sync completed."
