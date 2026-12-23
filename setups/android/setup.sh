#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

ALL_TARGETS=0
SKIP_NPM=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --all-targets)
      ALL_TARGETS=1
      shift
      ;;
    --skip-npm)
      SKIP_NPM=1
      shift
      ;;
    -h|--help)
      cat <<'USAGE'
Usage: bash setups/android/setup.sh [options]

Configure Linux host for Android builds of XOLEN.

Options:
  --all-targets   Also add armv7-linux-androideabi and x86_64-linux-android Rust targets
  --skip-npm      Skip npm ci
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

if ! ensure_android_java17; then
  if command -v dnf >/dev/null 2>&1; then
    echo "==> Installing Java 17 and Python 3 via dnf"
    sudo dnf install -y java-17-openjdk-devel python3 curl
  elif command -v apt-get >/dev/null 2>&1; then
    echo "==> Installing Java 17 and Python 3 via apt-get"
    sudo apt-get update
    sudo apt-get install -y openjdk-17-jdk python3 curl
  elif command -v pacman >/dev/null 2>&1; then
    echo "==> Installing Java 17 and Python 3 via pacman"
    sudo pacman -S --needed --noconfirm jdk17-openjdk python curl
  else
    echo "Error: Java 17+ (JDK) not found. Install OpenJDK 17 or 21 and re-run." >&2
    exit 1
  fi
  ensure_android_java17 || {
    echo "Error: Java 17+ still not found after install." >&2
    exit 1
  }
fi

for cmd in python3 node npm; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: '$cmd' is required but not installed." >&2
    exit 1
  fi
done

if ! command -v rustup >/dev/null 2>&1; then
  echo "==> Installing Rust toolchain via rustup"
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi

echo "==> Installing Android Rust targets"
rustup toolchain install stable
rustup target add aarch64-linux-android
if [[ "$ALL_TARGETS" -eq 1 ]]; then
  rustup target add armv7-linux-androideabi x86_64-linux-android i686-linux-android
fi

SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [[ -z "$SDK_ROOT" ]]; then
  for candidate in "$HOME/Android/Sdk" "/usr/local/lib/android/sdk" "/opt/android-sdk"; do
    if [[ -d "$candidate" ]]; then
      SDK_ROOT="$candidate"
      break
    fi
  done
fi

if [[ -z "$SDK_ROOT" ]]; then
  SDK_ROOT="$HOME/Android/Sdk"
fi
mkdir -p "$SDK_ROOT"

SDKMANAGER="$(find "$SDK_ROOT/cmdline-tools" -type f -name sdkmanager 2>/dev/null | sort -V | tail -n 1 || true)"
if [[ -z "$SDKMANAGER" ]]; then
  echo "==> Android Command-line Tools not found under $SDK_ROOT/cmdline-tools — downloading official Google zip..."
  for req in curl unzip; do
    if ! command -v "$req" >/dev/null 2>&1; then
      echo "Error: '$req' is required to download Android Command-line Tools." >&2
      exit 1
    fi
  done
  CMDLINE_ZIP="/tmp/android-cmdline-tools-latest.zip"
  CMDLINE_STAGE="/tmp/android-cmdline-tools-stage"
  rm -rf "$CMDLINE_ZIP" "$CMDLINE_STAGE"
  curl -fL "https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip" -o "$CMDLINE_ZIP"
  mkdir -p "$CMDLINE_STAGE" "$SDK_ROOT/cmdline-tools"
  unzip -q "$CMDLINE_ZIP" -d "$CMDLINE_STAGE"
  rm -rf "$SDK_ROOT/cmdline-tools/latest"
  mv "$CMDLINE_STAGE/cmdline-tools" "$SDK_ROOT/cmdline-tools/latest"
  rm -rf "$CMDLINE_ZIP" "$CMDLINE_STAGE"
  SDKMANAGER="$SDK_ROOT/cmdline-tools/latest/bin/sdkmanager"
fi

echo "==> Installing Android SDK 34, build-tools;34.0.0, platform-tools, and NDK 26.3.11579264"
yes | "$SDKMANAGER" --sdk_root="$SDK_ROOT" --licenses >/dev/null 2>&1 || true
"$SDKMANAGER" --sdk_root="$SDK_ROOT" --install "platform-tools" "build-tools;34.0.0" "platforms;android-34" "ndk;26.3.11579264"

export ANDROID_HOME="$SDK_ROOT"
export ANDROID_SDK_ROOT="$SDK_ROOT"
export NDK_HOME="$SDK_ROOT/ndk/26.3.11579264"
export ANDROID_NDK_ROOT="$NDK_HOME"

if [[ "$SKIP_NPM" -eq 0 ]]; then
  echo "==> Installing frontend dependencies (npm ci)"
  npm ci
fi

if [[ ! -d src-tauri/gen/android ]]; then
  echo "==> Initializing Tauri Android project"
  npx tauri android init --ci --skip-targets-install
fi

echo "==> Generating Android launcher icons from src-tauri/icons/icon.png"
npx tauri icon src-tauri/icons/icon.png

echo "==> Patching AndroidManifest.xml and MainActivity.kt"
python3 .github/scripts/configure-android.py src-tauri/gen/android

cat <<EOF

==> Android setup complete!
Add these exports to your shell profile if not already set:
  export ANDROID_HOME="$ANDROID_HOME"
  export ANDROID_SDK_ROOT="$ANDROID_SDK_ROOT"
  export NDK_HOME="$NDK_HOME"
  export ANDROID_NDK_ROOT="$ANDROID_NDK_ROOT"
  export PATH="\$ANDROID_HOME/platform-tools:\$PATH"

Next:
  bash setups/android/dev.sh         # Run on connected device/emulator
  bash setups/android/build-apk.sh   # Build signed arm64 APK
EOF
