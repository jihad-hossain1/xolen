#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: iOS development requires macOS with Xcode." >&2
  exit 1
fi

if [[ ! -d node_modules ]]; then
  npm ci
fi

if [[ ! -d src-tauri/gen/apple ]]; then
  npx tauri ios init --ci --skip-targets-install
fi

npx tauri icon src-tauri/icons/icon.png
python3 .github/scripts/configure-ios.py src-tauri/gen/apple

echo "==> Launching XOLEN on iOS Simulator / device"
exec npx tauri ios dev "$@"
