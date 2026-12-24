#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

SERIAL_FILTER=""
OUT_DIR="dist-android"
SKIP_BUILD=0
NO_LAUNCH=0
PKG_ID="com.xolen.app"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --serial)
      SERIAL_FILTER="${2:?Missing value for --serial}"
      shift 2
      ;;
    --out-dir)
      OUT_DIR="${2:?Missing value for --out-dir}"
      shift 2
      ;;
    --skip-build)
      SKIP_BUILD=1
      shift
      ;;
    --no-launch)
      NO_LAUNCH=1
      shift
      ;;
    -h|--help)
      cat <<'USAGE'
Usage: bash setups/android/adb-install-release.sh [options]

Build an optimized, zipaligned, signed Android release APK for each ABI of
currently attached adb devices (physical phones and/or emulators), install it
via adb, and launch XOLEN.

Options:
  --serial <id>   Install only to the specified adb device serial
  --out-dir <dir> Output directory for signed APKs (default: dist-android)
  --skip-build    Skip building and install existing release APK(s) from --out-dir
  --no-launch     Install without launching the app afterwards
  -h, --help      Show this help message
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
export PATH="$SDK_ROOT/platform-tools:$PATH"

if ! command -v adb >/dev/null 2>&1; then
  echo "Error: adb not found under $SDK_ROOT/platform-tools." >&2
  exit 1
fi

# Resolve latest build-tools with zipalign + apksigner
BUILD_TOOLS=""
if [[ -d "$SDK_ROOT/build-tools" ]]; then
  while IFS= read -r bt; do
    if [[ -x "$bt/zipalign" && -x "$bt/apksigner" ]]; then
      BUILD_TOOLS="$bt"
      break
    fi
  done < <(find "$SDK_ROOT/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -Vr)
fi
if [[ -z "$BUILD_TOOLS" ]]; then
  echo "Error: Android build-tools with zipalign & apksigner not found under $SDK_ROOT/build-tools." >&2
  exit 1
fi

# Resolve valid Android NDK (must contain source.properties)
resolve_valid_ndk() {
  if [[ -n "${NDK_HOME:-}" && -f "$NDK_HOME/source.properties" ]]; then
    echo "$NDK_HOME"
    return 0
  fi
  if [[ -f "$SDK_ROOT/ndk/26.3.11579264/source.properties" ]]; then
    echo "$SDK_ROOT/ndk/26.3.11579264"
    return 0
  fi
  if [[ -d "$SDK_ROOT/ndk" ]]; then
    local cand
    while IFS= read -r cand; do
      if [[ -f "$cand/source.properties" ]]; then
        echo "$cand"
        return 0
      fi
    done < <(find "$SDK_ROOT/ndk" -mindepth 1 -maxdepth 1 -type d | sort -Vr)
  fi
  return 1
}

if ! RESOLVED_NDK="$(resolve_valid_ndk)"; then
  SDKMANAGER="$(find "$SDK_ROOT/cmdline-tools" -type f -name sdkmanager 2>/dev/null | sort -V | tail -n 1 || true)"
  if [[ -z "$SDKMANAGER" ]]; then
    echo "Error: no valid NDK found under $SDK_ROOT/ndk and sdkmanager is unavailable." >&2
    exit 1
  fi
  if [[ -d "$SDK_ROOT/ndk/26.3.11579264" && ! -f "$SDK_ROOT/ndk/26.3.11579264/source.properties" ]]; then
    rm -rf "$SDK_ROOT/ndk/26.3.11579264"
  fi
  echo "==> Installing Android NDK 26.3.11579264 via sdkmanager..."
  yes | "$SDKMANAGER" --licenses >/dev/null 2>&1 || true
  "$SDKMANAGER" --install "ndk;26.3.11579264"
  RESOLVED_NDK="$SDK_ROOT/ndk/26.3.11579264"
fi

export NDK_HOME="$RESOLVED_NDK"
export ANDROID_NDK_ROOT="$RESOLVED_NDK"

# 1. Discover attached online adb devices
adb start-server >/dev/null 2>&1 || true
DEVICES=()
if [[ -n "$SERIAL_FILTER" ]]; then
  STATE="$(adb devices | awk -v s="$SERIAL_FILTER" 'NR>1 && $1==s {print $2; exit}')"
  if [[ "$STATE" != "device" ]]; then
    echo "Error: adb device '$SERIAL_FILTER' is not online (state: ${STATE:-not found})." >&2
    exit 1
  fi
  DEVICES+=("$SERIAL_FILTER")
else
  while IFS= read -r serial; do
    [[ -n "$serial" ]] && DEVICES+=("$serial")
  done < <(adb devices | awk 'NR>1 && $2=="device" {print $1}')
fi

if [[ "${#DEVICES[@]}" -eq 0 ]]; then
  echo "Error: no online adb devices found. Connect a phone (USB debugging) or start an emulator first." >&2
  exit 1
fi

echo "==> Found ${#DEVICES[@]} attached adb device(s): ${DEVICES[*]}"

# Map each device to its Tauri target arch
declare -A DEVICE_TARGET=()
declare -A UNIQUE_TARGETS=()

for serial in "${DEVICES[@]}"; do
  abi="$(adb -s "$serial" shell getprop ro.product.cpu.abi 2>/dev/null | tr -d '\r')"
  case "$abi" in
    arm64-v8a)   target="aarch64" ;;
    x86_64)      target="x86_64" ;;
    armeabi-v7a) target="armv7" ;;
    x86)         target="i686" ;;
    *)
      echo "Warning: unknown ABI '$abi' on $serial, defaulting to aarch64" >&2
      target="aarch64"
      ;;
  esac
  DEVICE_TARGET["$serial"]="$target"
  UNIQUE_TARGETS["$target"]=1
  echo "    - $serial (ABI: ${abi:-unknown} -> target: $target)"
done

VERSION="$(node -e "const fs = require('fs'); console.log(JSON.parse(fs.readFileSync('package.json', 'utf8')).version.trim())")"
mkdir -p "$OUT_DIR"

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  if [[ ! -d node_modules ]]; then
    npm ci
  fi
  if [[ ! -d src-tauri/gen/android ]]; then
    npx tauri android init --ci --skip-targets-install
  fi
  npx tauri icon src-tauri/icons/icon.png
  python3 .github/scripts/configure-android.py src-tauri/gen/android
fi

# 2. Build, zipalign, and sign one optimized release APK per unique target ABI
declare -A BUILT_APKS=()

for target in "${!UNIQUE_TARGETS[@]}"; do
  case "$target" in
    aarch64) rust_target="aarch64-linux-android"; apk_dir_hint="universal|arm64" ;;
    x86_64)  rust_target="x86_64-linux-android";  apk_dir_hint="universal|x86_64" ;;
    armv7)   rust_target="armv7-linux-androideabi"; apk_dir_hint="universal|arm" ;;
    i686)    rust_target="i686-linux-android";    apk_dir_hint="universal|x86" ;;
  esac

  out_apk="${OUT_DIR}/xolen-v${VERSION}-android-${target}-release.apk"

  if [[ "$SKIP_BUILD" -eq 0 ]]; then
    if command -v rustup >/dev/null 2>&1; then
      rustup target add "$rust_target" >/dev/null 2>&1 || rustup target add "$rust_target"
    fi

    echo "==> Building optimized Android release APK ($target)..."
    npx tauri android build --apk --target "$target"

    apk_raw="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*release*.apk' 2>/dev/null | grep -E "$apk_dir_hint" | sort | tail -n 1 || true)"
    if [[ -z "$apk_raw" ]]; then
      apk_raw="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*release*.apk' 2>/dev/null | sort | tail -n 1 || true)"
    fi
    if [[ -z "$apk_raw" || ! -f "$apk_raw" ]]; then
      echo "Error: no release APK found for target '$target' under src-tauri/gen/android/app/build/outputs/apk" >&2
      exit 1
    fi

    tmp_aligned="$(mktemp --suffix=.apk)"
    "${BUILD_TOOLS}/zipalign" -f -p 4 "$apk_raw" "$tmp_aligned"

    if [[ -n "${ANDROID_KEYSTORE_PATH:-}" && -f "${ANDROID_KEYSTORE_PATH}" ]]; then
      "${BUILD_TOOLS}/apksigner" sign \
        --v1-signing-enabled true \
        --v2-signing-enabled true \
        --ks "${ANDROID_KEYSTORE_PATH}" \
        --ks-pass "env:ANDROID_KEYSTORE_PASSWORD" \
        --ks-key-alias "${ANDROID_KEY_ALIAS}" \
        --key-pass "env:ANDROID_KEY_PASSWORD" \
        --out "$out_apk" \
        "$tmp_aligned"
    elif [[ -n "${ANDROID_KEYSTORE_BASE64:-}" ]]; then
      tmp_ks="$(mktemp --suffix=.keystore)"
      echo "$ANDROID_KEYSTORE_BASE64" | base64 -d > "$tmp_ks"
      "${BUILD_TOOLS}/apksigner" sign \
        --v1-signing-enabled true \
        --v2-signing-enabled true \
        --ks "$tmp_ks" \
        --ks-pass "env:ANDROID_KEYSTORE_PASSWORD" \
        --ks-key-alias "${ANDROID_KEY_ALIAS}" \
        --key-pass "env:ANDROID_KEY_PASSWORD" \
        --out "$out_apk" \
        "$tmp_aligned"
      rm -f "$tmp_ks"
    else
      debug_ks="$HOME/.android/debug.keystore"
      if [[ ! -f "$debug_ks" ]]; then
        mkdir -p "$HOME/.android"
        keytool -genkeypair -v \
          -keystore "$debug_ks" \
          -storepass android \
          -alias androiddebugkey \
          -keypass android \
          -keyalg RSA \
          -keysize 2048 \
          -validity 10000 \
          -dname "CN=Android Debug,O=Android,C=US"
      fi
      "${BUILD_TOOLS}/apksigner" sign \
        --v1-signing-enabled true \
        --v2-signing-enabled true \
        --ks "$debug_ks" \
        --ks-pass pass:android \
        --ks-key-alias androiddebugkey \
        --key-pass pass:android \
        --out "$out_apk" \
        "$tmp_aligned"
    fi

    rm -f "$tmp_aligned"
    "${BUILD_TOOLS}/apksigner" verify --print-certs "$out_apk"
    echo "==> Built & signed optimized APK: $out_apk ($(du -h "$out_apk" | cut -f1))"
  else
    if [[ ! -f "$out_apk" ]]; then
      echo "Error: --skip-build specified but $out_apk does not exist." >&2
      exit 1
    fi
  fi

  BUILT_APKS["$target"]="$out_apk"
done

# 3. Install and launch on every attached device
for serial in "${DEVICES[@]}"; do
  target="${DEVICE_TARGET[$serial]}"
  apk="${BUILT_APKS[$target]}"
  echo "==> Installing $apk onto $serial..."
  adb -s "$serial" install -r -d "$apk"

  if [[ "$NO_LAUNCH" -eq 0 ]]; then
    echo "==> Launching XOLEN ($PKG_ID) on $serial..."
    adb -s "$serial" shell am force-stop "$PKG_ID" >/dev/null 2>&1 || true
    if ! adb -s "$serial" shell am start -n "${PKG_ID}/.MainActivity" >/dev/null 2>&1; then
      adb -s "$serial" shell monkey -p "$PKG_ID" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
    fi
  fi
done

echo "==> Optimized release APK installed on ${#DEVICES[@]} device(s)!"
