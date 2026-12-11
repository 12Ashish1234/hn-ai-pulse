#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if ! command -v uv >/dev/null 2>&1; then
  echo "Error: 'uv' is required but not installed. Install via: curl -LsSf https://astral.sh/uv/install.sh | sh"
  exit 1
fi

echo "Syncing Python environment with uv..."
uv sync

HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-8000}"
URL="http://localhost:${PORT}"

# Open browser on macOS once the server is listening
(
  for _ in {1..30}; do
    if curl -sf "${URL}/api/health" >/dev/null 2>&1; then
      if [[ "$(uname)" == "Darwin" ]]; then
        open "${URL}"
      fi
      exit 0
    fi
    sleep 0.3
  done
) &

echo "Starting HN AI Pulse at ${URL} (OLLAMA_MODEL=${OLLAMA_MODEL:-gemma4:e2b})..."
exec uv run uvicorn app.main:app --host "$HOST" --port "$PORT"
