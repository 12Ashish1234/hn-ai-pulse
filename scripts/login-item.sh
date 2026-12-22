#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
LABEL="com.hn-ai-pulse.server"
PLIST_PATH="${HOME}/Library/LaunchAgents/${LABEL}.plist"
UVICORN_BIN="${REPO_DIR}/.venv/bin/uvicorn"
HOST="${HOST:-127.0.0.1}"
PORT="${PORT:-8000}"

usage() {
  echo "Usage: $0 {install|uninstall|status}"
  exit 1
}

if [[ $# -ne 1 ]]; then
  usage
fi

case "$1" in
  install)
    if [[ ! -x "$UVICORN_BIN" ]]; then
      echo "Virtualenv not found at ${UVICORN_BIN}. Run 'uv sync' first."
      exit 1
    fi
    mkdir -p "${HOME}/Library/LaunchAgents"
    cat > "$PLIST_PATH" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>WorkingDirectory</key>
  <string>${REPO_DIR}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${UVICORN_BIN}</string>
    <string>app.main:app</string>
    <string>--host</string>
    <string>${HOST}</string>
    <string>--port</string>
    <string>${PORT}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>LLM_PROVIDER</key>
    <string>${LLM_PROVIDER:-ollama}</string>
    <key>OLLAMA_MODEL</key>
    <string>${OLLAMA_MODEL:-gemma4:e2b}</string>
    <key>OLLAMA_BASE_URL</key>
    <string>${OLLAMA_BASE_URL:-http://localhost:11434}</string>
    <key>AGY_BIN</key>
    <string>${AGY_BIN:-${HOME}/.local/bin/agy}</string>
    <key>AGY_MODEL</key>
    <string>${AGY_MODEL:-gemini-4-hydrogen-low}</string>
    <key>PATH</key>
    <string>${HOME}/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>/tmp/hn-ai-pulse.log</string>
  <key>StandardErrorPath</key>
  <string>/tmp/hn-ai-pulse.err.log</string>
</dict>
</plist>
EOF
    launchctl bootout "gui/$(id -u)/${LABEL}" 2>/dev/null || true
    launchctl bootstrap "gui/$(id -u)" "$PLIST_PATH"
    echo "Installed and started ${LABEL} at http://${HOST}:${PORT}"
    echo "Logs: /tmp/hn-ai-pulse.log and /tmp/hn-ai-pulse.err.log"
    ;;
  uninstall)
    launchctl bootout "gui/$(id -u)/${LABEL}" 2>/dev/null || true
    rm -f "$PLIST_PATH"
    echo "Uninstalled ${LABEL}."
    ;;
  status)
    launchctl print "gui/$(id -u)/${LABEL}" 2>/dev/null || echo "${LABEL} is not loaded."
    ;;
  *)
    usage
    ;;
esac
