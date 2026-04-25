#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PLUGIN_REPO="${HOME}/.codex/claude-plugins-official"
PLUGIN_ROOT="${PLUGIN_REPO}/external_plugins/telegram"
TELEGRAM_ENV="${HOME}/.claude/channels/telegram/.env"

require_command() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing required command: $1" >&2
    exit 1
  fi
}

require_command node
require_command npm
require_command bun
require_command git
require_command codex

cd "$ROOT"
npm install

if [[ ! -d "$PLUGIN_ROOT" ]]; then
  mkdir -p "$(dirname "$PLUGIN_REPO")"
  git clone --filter=blob:none --sparse https://github.com/anthropics/claude-plugins-official.git "$PLUGIN_REPO"
  git -C "$PLUGIN_REPO" sparse-checkout set external_plugins/telegram
fi

cd "$PLUGIN_ROOT"
bun install --no-summary

if [[ ! -f "$TELEGRAM_ENV" ]]; then
  echo "Warning: Telegram token file was not found: $TELEGRAM_ENV" >&2
  echo "Create it with TELEGRAM_BOT_TOKEN=... before running the bridge." >&2
fi

echo "Setup complete."
echo "Run: ./bin/codex-tg-native.sh"
