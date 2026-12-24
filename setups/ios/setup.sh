#!/usr/bin/env bash
set -euo pipefail

# Configure macOS host for iOS builds of XOLEN.
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: iOS builds require macOS with Xcode." >&2
  exit 1
fi

if ! command -v xcodebuild >/dev/null 2>&1; then
  echo "Error: Xcode is not installed. Install Xcode from the Mac App Store first." >&2
  exit 1
fi

echo "==> Adding Rust iOS targets (aarch64-apple-ios, aarch64-apple-ios-sim)"
rustup target add aarch64-apple-ios aarch64-apple-ios-sim

if [[ ! -d node_modules ]]; then
  echo "==> Installing frontend dependencies (npm ci)"
  npm ci
fi

if [[ ! -d src-tauri/gen/apple ]]; then
  echo "==> Initializing Tauri iOS project"
  npx tauri ios init --ci --skip-targets-install
fi

echo "==> Generating iOS app icons from src-tauri/icons/icon.png"
npx tauri icon src-tauri/icons/icon.png

echo "==> Patching iOS Info.plist (Files.app sharing & Local Network)"
python3 .github/scripts/configure-ios.py src-tauri/gen/apple

echo "==> iOS setup complete!"
