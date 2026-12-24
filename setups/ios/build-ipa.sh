#!/usr/bin/env bash
set -euo pipefail

# Build iOS ARM64 IPA for XOLEN on macOS.
# Produces a signed .ipa if APPLE_DEVELOPMENT_TEAM is set, otherwise an unsigned sideloadable .ipa.
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Error: iOS builds require macOS with Xcode." >&2
  exit 1
fi

OUT_DIR="${OUT_DIR:-dist-ios}"
mkdir -p "$OUT_DIR"

if [[ ! -d node_modules ]]; then
  npm ci
fi

if [[ ! -d src-tauri/gen/apple ]]; then
  npx tauri ios init --ci --skip-targets-install
fi

npx tauri icon src-tauri/icons/icon.png
python3 .github/scripts/configure-ios.py src-tauri/gen/apple

VERSION="$(node -e "const fs = require('fs'); console.log(JSON.parse(fs.readFileSync('package.json', 'utf8')).version.trim())")"

if [[ -n "${APPLE_DEVELOPMENT_TEAM:-}" ]]; then
  echo "==> Building signed iOS IPA (v${VERSION})"
  npx tauri ios build --target aarch64
  IPA_RAW="$(find src-tauri/gen/apple/build -type f -name '*.ipa' | sort | head -n 1 || true)"
  if [[ -z "$IPA_RAW" ]]; then
    echo "Error: no signed IPA found under src-tauri/gen/apple/build" >&2
    exit 1
  fi
  OUT_IPA="${OUT_DIR}/xolen-v${VERSION}-ios-arm64.ipa"
  cp "$IPA_RAW" "$OUT_IPA"
else
  echo "==> Building unsigned sideloadable iOS IPA (v${VERSION})"
  npm run build
  XCODEPROJ="$(find src-tauri/gen/apple -maxdepth 1 -name '*.xcodeproj' | head -n 1)"
  SCHEME="$(basename "$XCODEPROJ" .xcodeproj)_iOS"
  STAGE_DIR="$(mktemp -d)"
  trap 'rm -rf "$STAGE_DIR"' EXIT

  xcodebuild \
    -project "$XCODEPROJ" \
    -scheme "$SCHEME" \
    -configuration release \
    -sdk iphoneos \
    -arch arm64 \
    CODE_SIGNING_ALLOWED=NO \
    CODE_SIGNING_REQUIRED=NO \
    CODE_SIGN_IDENTITY="" \
    CONFIGURATION_BUILD_DIR="${STAGE_DIR}/build" \
    build

  APP_PATH="$(find "${STAGE_DIR}/build" -maxdepth 2 -type d -name '*.app' | head -n 1 || true)"
  if [[ -z "$APP_PATH" ]]; then
    echo "Error: no .app bundle produced" >&2
    exit 1
  fi
  mkdir -p "${STAGE_DIR}/Payload"
  cp -R "$APP_PATH" "${STAGE_DIR}/Payload/"
  OUT_IPA="${ROOT_DIR}/${OUT_DIR}/xolen-v${VERSION}-ios-arm64-unsigned.ipa"
  (cd "$STAGE_DIR" && zip -qry "$OUT_IPA" Payload)
fi

echo "==> Created iOS IPA: $OUT_IPA"
