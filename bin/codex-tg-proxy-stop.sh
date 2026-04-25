#!/usr/bin/env bash
set -euo pipefail

STATE="${HOME}/.codex/telegram-claude-channel"
PID_FILE="${STATE}/remote-proxy.pid"
BACK_PORT="${CODEX_TG_BACKEND_PORT:-17874}"

if [[ -f "$PID_FILE" ]]; then
  PID="$(tr -d '[:space:]' < "$PID_FILE" || true)"
  if [[ "$PID" =~ ^[0-9]+$ ]]; then
    kill "$PID" >/dev/null 2>&1 || true
  fi
fi

pkill -f 'codex-tg-remote-proxy\.mjs' >/dev/null 2>&1 || true
pkill -f "app-server --listen ws://127\\.0\\.0\\.1:${BACK_PORT}" >/dev/null 2>&1 || true
pkill -f 'claude-plugins-official/external_plugins/telegram' >/dev/null 2>&1 || true

rm -f "${STATE}/remote-proxy.ready" "${STATE}/remote-proxy.pid"
