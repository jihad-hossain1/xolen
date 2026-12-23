#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

if [[ -f "$HOME/.cargo/env" ]] && ! command -v cargo >/dev/null 2>&1; then
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi

# shellcheck disable=SC1091
source "$ROOT_DIR/setups/android/_java.sh"
ensure_android_java17 || {
  echo "Error: Java 17+ (JDK) is required for Android builds. Run 'bash setups/android/setup.sh' first." >&2
  exit 1
}

SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}"
if [[ ! -d "$SDK_ROOT" ]]; then
  echo "Error: Android SDK not found at '$SDK_ROOT'. Run 'bash setups/android/setup.sh' first." >&2
  exit 1
fi

export ANDROID_HOME="$SDK_ROOT"
export ANDROID_SDK_ROOT="$SDK_ROOT"
export NDK_HOME="${NDK_HOME:-$SDK_ROOT/ndk/26.3.11579264}"
export ANDROID_NDK_ROOT="${ANDROID_NDK_ROOT:-$NDK_HOME}"
export PATH="$SDK_ROOT/platform-tools:$PATH"

if [[ ! -d node_modules ]]; then
  npm ci
fi

if [[ ! -d src-tauri/gen/android ]]; then
  npx tauri android init --ci --skip-targets-install
fi

npx tauri icon src-tauri/icons/icon.png
python3 .github/scripts/configure-android.py src-tauri/gen/android

echo "==> Launching XOLEN on Android device/emulator"
exec npx tauri android dev "$@"
