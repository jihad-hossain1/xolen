#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

AVD_NAME=""
SERIAL=""
SKIP_BUILD=0
TARGET_OVERRIDE=""
PKG_ID="com.xolen.app"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --avd)
      AVD_NAME="${2:?Missing value for --avd}"
      shift 2
      ;;
    --serial)
      SERIAL="${2:?Missing value for --serial}"
      shift 2
      ;;
    --target)
      TARGET_OVERRIDE="${2:?Missing value for --target}"
      shift 2
      ;;
    --skip-build)
      SKIP_BUILD=1
      shift
      ;;
    -h|--help)
      cat <<'USAGE'
Usage: bash setups/android/emulator-debug.sh [options]

Start (if needed) an Android emulator, build the XOLEN debug APK for the
emulator's ABI, install it via adb, and launch the app automatically.

Options:
  --avd <name>      AVD name to launch if no emulator is running (default: first available AVD)
  --serial <id>     Target specific adb device/emulator serial (e.g. emulator-5554)
  --target <arch>   Override Tauri Android target (aarch64 | x86_64 | armv7 | i686)
  --skip-build      Skip building and install the latest existing debug APK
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
export PATH="$SDK_ROOT/platform-tools:$SDK_ROOT/emulator:$PATH"

# Resolve a valid Android NDK (must contain source.properties)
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
  echo "==> No complete Android NDK found under $SDK_ROOT/ndk (missing source.properties)."
  SDKMANAGER="$(find "$SDK_ROOT/cmdline-tools" -type f -name sdkmanager 2>/dev/null | sort -V | tail -n 1 || true)"
  if [[ -z "$SDKMANAGER" ]]; then
    echo "Error: sdkmanager not found under $SDK_ROOT/cmdline-tools. Install Android NDK 26.3.11579264 in Android Studio SDK Manager." >&2
    exit 1
  fi
  # Clean incomplete partial install if present
  if [[ -d "$SDK_ROOT/ndk/26.3.11579264" && ! -f "$SDK_ROOT/ndk/26.3.11579264/source.properties" ]]; then
    echo "==> Removing incomplete NDK directory: $SDK_ROOT/ndk/26.3.11579264"
    rm -rf "$SDK_ROOT/ndk/26.3.11579264"
  fi
  echo "==> Installing Android NDK 26.3.11579264 via sdkmanager..."
  yes | "$SDKMANAGER" --licenses >/dev/null 2>&1 || true
  "$SDKMANAGER" --install "ndk;26.3.11579264"
  RESOLVED_NDK="$SDK_ROOT/ndk/26.3.11579264"
fi

export NDK_HOME="$RESOLVED_NDK"
export ANDROID_NDK_ROOT="$RESOLVED_NDK"

if ! command -v adb >/dev/null 2>&1; then
  echo "Error: adb not found under $SDK_ROOT/platform-tools." >&2
  exit 1
fi

# 1. Find or start an Android emulator
adb start-server >/dev/null 2>&1 || true

if [[ -z "$SERIAL" ]]; then
  SERIAL="$(adb devices | awk 'NR>1 && $1 ~ /^emulator-/ && $2=="device" {print $1; exit}')"
fi

if [[ -z "$SERIAL" ]]; then
  if ! command -v emulator >/dev/null 2>&1; then
    echo "Error: no running emulator found and 'emulator' binary is not installed in $SDK_ROOT/emulator." >&2
    exit 1
  fi
  if [[ -z "$AVD_NAME" ]]; then
    AVD_NAME="$(emulator -list-avds | head -n 1 || true)"
  fi
  if [[ -z "$AVD_NAME" ]]; then
    echo "Error: no Android Virtual Devices (AVDs) found. Create one in Android Studio or via avdmanager." >&2
    exit 1
  fi
  echo "==> Starting Android emulator AVD: $AVD_NAME"
  nohup emulator -avd "$AVD_NAME" -no-boot-anim >/tmp/xolen-emulator.log 2>&1 &

  echo "==> Waiting for emulator to appear in adb..."
  for _ in $(seq 1 60); do
    SERIAL="$(adb devices | awk 'NR>1 && $1 ~ /^emulator-/ && $2=="device" {print $1; exit}')"
    if [[ -n "$SERIAL" ]]; then
      break
    fi
    sleep 2
  done
  if [[ -z "$SERIAL" ]]; then
    echo "Error: emulator did not come online in time. Check /tmp/xolen-emulator.log" >&2
    exit 1
  fi
fi

echo "==> Waiting for $SERIAL to finish booting..."
adb -s "$SERIAL" wait-for-device
for _ in $(seq 1 90); do
  BOOT_DONE="$(adb -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)"
  if [[ "$BOOT_DONE" == "1" ]]; then
    break
  fi
  sleep 2
done

# 2. Detect emulator CPU ABI and map to Tauri/Rust target
ABI="$(adb -s "$SERIAL" shell getprop ro.product.cpu.abi 2>/dev/null | tr -d '\r')"
if [[ -n "$TARGET_OVERRIDE" ]]; then
  TAURI_TARGET="$TARGET_OVERRIDE"
else
  case "$ABI" in
    arm64-v8a)   TAURI_TARGET="aarch64" ;;
    x86_64)      TAURI_TARGET="x86_64" ;;
    armeabi-v7a) TAURI_TARGET="armv7" ;;
    x86)         TAURI_TARGET="i686" ;;
    *)
      echo "Warning: unknown ABI '$ABI', defaulting to aarch64" >&2
      TAURI_TARGET="aarch64"
      ;;
  esac
fi

case "$TAURI_TARGET" in
  aarch64) RUST_TARGET="aarch64-linux-android" ;;
  x86_64)  RUST_TARGET="x86_64-linux-android" ;;
  armv7)   RUST_TARGET="armv7-linux-androideabi" ;;
  i686)    RUST_TARGET="i686-linux-android" ;;
  *)
    echo "Error: unsupported target '$TAURI_TARGET'" >&2
    exit 1
    ;;
esac

echo "==> Target emulator: $SERIAL (ABI: ${ABI:-unknown} -> Tauri target: $TAURI_TARGET)"

# 3. Build debug APK (unless --skip-build)
if [[ "$SKIP_BUILD" -eq 0 ]]; then
  if command -v rustup >/dev/null 2>&1; then
    rustup target add "$RUST_TARGET" >/dev/null 2>&1 || rustup target add "$RUST_TARGET"
  fi

  if [[ ! -d node_modules ]]; then
    npm ci
  fi

  if [[ ! -d src-tauri/gen/android ]]; then
    npx tauri android init --ci --skip-targets-install
  fi

  npx tauri icon src-tauri/icons/icon.png
  python3 .github/scripts/configure-android.py src-tauri/gen/android

  echo "==> Building Android debug APK ($TAURI_TARGET)..."
  npx tauri android build --apk --debug --target "$TAURI_TARGET"
fi

# 4. Locate debug APK
APK_PATH="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*-debug.apk' 2>/dev/null | sort -t/ -k1 | tail -n 1 || true)"
if [[ -z "$APK_PATH" ]]; then
  APK_PATH="$(find src-tauri/gen/android/app/build/outputs/apk -type f -name '*.apk' 2>/dev/null | sort | tail -n 1 || true)"
fi
if [[ -z "$APK_PATH" || ! -f "$APK_PATH" ]]; then
  echo "Error: no debug APK found under src-tauri/gen/android/app/build/outputs/apk" >&2
  exit 1
fi

# 5. Install and launch XOLEN on the emulator
echo "==> Installing $APK_PATH onto $SERIAL..."
adb -s "$SERIAL" install -r -d "$APK_PATH"

echo "==> Launching XOLEN ($PKG_ID) on $SERIAL..."
adb -s "$SERIAL" shell am force-stop "$PKG_ID" >/dev/null 2>&1 || true
if ! adb -s "$SERIAL" shell am start -n "${PKG_ID}/.MainActivity" >/dev/null 2>&1; then
  adb -s "$SERIAL" shell monkey -p "$PKG_ID" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
fi

echo "==> XOLEN debug app installed and opened on $SERIAL!"
