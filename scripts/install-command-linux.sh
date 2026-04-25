#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET_DIR="${HOME}/.local/bin"

mkdir -p "$TARGET_DIR"
ln -sf "${ROOT}/bin/codex-tg-native.sh" "${TARGET_DIR}/codex-tg-native"

echo "Installed command: codex-tg-native"
echo "Target: ${TARGET_DIR}"
echo "Make sure ${TARGET_DIR} is in PATH."
