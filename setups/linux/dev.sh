#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

if [[ -f "$HOME/.cargo/env" ]] && ! command -v cargo >/dev/null 2>&1; then
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi

for cmd in node npm cargo; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: '$cmd' not found. Run 'bash setups/linux/setup.sh' first." >&2
    exit 1
  fi
done

if [[ ! -d node_modules ]]; then
  echo "==> Installing frontend dependencies (npm ci)"
  npm ci
fi

echo "==> Launching Linux Xplorar in Tauri dev mode"
exec npx tauri dev "$@"
