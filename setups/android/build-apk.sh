#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

OUT_DIR="dist-android"
DEBUG_BUILD=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --out-dir)
      OUT_DIR="${2:?Missing value for --out-dir}"
      shift 2
      ;;
    --debug)
      DEBUG_BUILD=1
      shift
      ;;
    -h|--help)
      cat <<'USAGE'
Usage: bash setups/android/build-apk.sh [options]

Build and sign Android ARM64 APK for Linux Xplorar.

Options:
  --out-dir <dir>   Output directory for signed APK (default: dist-android)
  --debug           Build debug APK instead of release APK
  -h, --help        Show this help message
USAGE
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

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

BUILD_TOOLS="${SDK_ROOT}/build-tools/34.0.0"
if [[ ! -x "${BUILD_TOOLS}/zipalign" || ! -x "${BUILD_TOOLS}/apksigner" ]]; then
  echo "Error: build-tools;34.0.0 (zipalign/apksigner) not found under $SDK_ROOT/build-tools." >&2
  exit 1
fi

if [[ ! -d node_modules ]]; then
  npm ci
fi

if [[ ! -d src-tauri/gen/android ]]; then
  npx tauri android init --ci --skip-targets-install
fi

python3 .github/scripts/configure-android.py src-tauri/gen/android

VERSION="$(node -e "const fs = require('fs'); console.log(JSON.parse(fs.readFileSync('package.json', 'utf8')).version.trim())")"
mkdir -p "$OUT_DIR"

if [[ "$DEBUG_BUILD" -eq 1 ]]; then
  echo "==> Building Android debug APK (aarch64)"
  npx tauri android build --apk --debug --target aarch64
  APK_RAW="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*.apk' | sort | head -n 1 || true)"
  if [[ -z "$APK_RAW" ]]; then
    echo "Error: No debug APK found under src-tauri/gen/android/app/build/outputs/apk" >&2
    exit 1
  fi
  OUT_APK="${OUT_DIR}/linux-xplorar-v${VERSION}-android-arm64-debug.apk"
  cp -f "$APK_RAW" "$OUT_APK"
  echo "==> Created debug APK: ${OUT_APK}"
  exit 0
fi

echo "==> Building Android release APK (aarch64)"
npx tauri android build --apk --target aarch64

APK_RAW="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*.apk' | sort | head -n 1 || true)"
if [[ -z "$APK_RAW" ]]; then
  echo "Error: No release APK found under src-tauri/gen/android/app/build/outputs/apk" >&2
  exit 1
fi

TMP_ALIGNED="$(mktemp --suffix=.apk)"
trap 'rm -f "$TMP_ALIGNED"' EXIT
"${BUILD_TOOLS}/zipalign" -f -p 4 "$APK_RAW" "$TMP_ALIGNED"

if [[ -n "${ANDROID_KEYSTORE_PATH:-}" && -f "${ANDROID_KEYSTORE_PATH}" ]]; then
  OUT_APK="${OUT_DIR}/linux-xplorar-v${VERSION}-android-arm64.apk"
  "${BUILD_TOOLS}/apksigner" sign \
    --v1-signing-enabled true \
    --v2-signing-enabled true \
    --ks "${ANDROID_KEYSTORE_PATH}" \
    --ks-pass "env:ANDROID_KEYSTORE_PASSWORD" \
    --ks-key-alias "${ANDROID_KEY_ALIAS}" \
    --key-pass "env:ANDROID_KEY_PASSWORD" \
    --out "$OUT_APK" \
    "$TMP_ALIGNED"
elif [[ -n "${ANDROID_KEYSTORE_BASE64:-}" ]]; then
  TMP_KS="$(mktemp --suffix=.keystore)"
  trap 'rm -f "$TMP_ALIGNED" "$TMP_KS"' EXIT
  echo "$ANDROID_KEYSTORE_BASE64" | base64 -d > "$TMP_KS"
  OUT_APK="${OUT_DIR}/linux-xplorar-v${VERSION}-android-arm64.apk"
  "${BUILD_TOOLS}/apksigner" sign \
    --v1-signing-enabled true \
    --v2-signing-enabled true \
    --ks "$TMP_KS" \
    --ks-pass "env:ANDROID_KEYSTORE_PASSWORD" \
    --ks-key-alias "${ANDROID_KEY_ALIAS}" \
    --key-pass "env:ANDROID_KEY_PASSWORD" \
    --out "$OUT_APK" \
    "$TMP_ALIGNED"
else
  DEBUG_KS="$HOME/.android/debug.keystore"
  if [[ ! -f "$DEBUG_KS" ]]; then
    mkdir -p "$HOME/.android"
    keytool -genkeypair -v \
      -keystore "$DEBUG_KS" \
      -storepass android \
      -alias androiddebugkey \
      -keypass android \
      -keyalg RSA \
      -keysize 2048 \
      -validity 10000 \
      -dname "CN=Android Debug,O=Android,C=US"
  fi
  OUT_APK="${OUT_DIR}/linux-xplorar-v${VERSION}-android-arm64-devsigned.apk"
  "${BUILD_TOOLS}/apksigner" sign \
    --v1-signing-enabled true \
    --v2-signing-enabled true \
    --ks "$DEBUG_KS" \
    --ks-pass pass:android \
    --ks-key-alias androiddebugkey \
    --key-pass pass:android \
    --out "$OUT_APK" \
    "$TMP_ALIGNED"
fi

"${BUILD_TOOLS}/apksigner" verify --print-certs "$OUT_APK"
echo "==> Created signed APK: ${OUT_APK}"
