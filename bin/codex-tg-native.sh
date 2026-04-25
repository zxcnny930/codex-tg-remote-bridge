#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE="${HOME}/.codex/telegram-claude-channel"
READY="${STATE}/remote-proxy.ready"
PROXY="${ROOT}/src/codex-tg-remote-proxy.mjs"
STOP="${ROOT}/bin/codex-tg-proxy-stop.sh"

if [[ ! -f "$PROXY" ]]; then
  echo "Proxy script not found: $PROXY" >&2
  exit 1
fi

mkdir -p "$STATE"

if [[ -x "$STOP" ]]; then
  "$STOP" >/dev/null 2>&1 || true
fi

rm -f "$READY"

export CODEX_TG_CWD="${CODEX_TG_CWD:-$PWD}"

OUT="${STATE}/remote-proxy.stdout.log"
ERR="${STATE}/remote-proxy.stderr.log"

node "$PROXY" >"$OUT" 2>"$ERR" &
PROXY_PID=$!

cleanup() {
  kill "$PROXY_PID" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

for _ in $(seq 1 80); do
  if [[ -f "$READY" ]]; then
    break
  fi
  sleep 0.25
done

if [[ ! -f "$READY" ]]; then
  echo "Remote proxy did not become ready. See ${STATE}/remote-proxy.log" >&2
  exit 1
fi

codex --remote "ws://127.0.0.1:${CODEX_TG_PROXY_PORT:-17873}"
