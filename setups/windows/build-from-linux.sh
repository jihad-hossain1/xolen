#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

OUT_DIR="dist-windows"
SKIP_TESTS=0
VARIANT=""

set_variant() {
  local chosen="$1"
  if [[ -n "$VARIANT" && "$VARIANT" != "$chosen" ]]; then
    echo "Error: conflicting variant flags '--${VARIANT}' and '--${chosen}'. Pick one." >&2
    exit 1
  fi
  VARIANT="$chosen"
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --out-dir)
      OUT_DIR="${2:?Missing value for --out-dir}"
      shift 2
      ;;
    --skip-tests)
      SKIP_TESTS=1
      shift
      ;;
    --portable-only|--portable)
      set_variant "portable"
      shift
      ;;
    --light-version|--light)
      set_variant "light"
      shift
      ;;
    --offline-only|--offline|--full)
      set_variant "offline"
      shift
      ;;
    --all)
      set_variant "all"
      shift
      ;;
    -h|--help)
      cat <<'USAGE'
Usage: bash setups/windows/build-from-linux.sh [options]

Cross-compile XOLEN for Windows x64 (x86_64-pc-windows-msvc) from Linux.

Variant options (pick at most one; default builds light installer + portable zip):
  --portable-only     Build only portable .exe zip (~5 MB)
  --light-version     Build only light NSIS installer with online WebView2 bootstrapper (~5–6 MB)
                      (alias: --light)
  --offline-only      Build only full offline NSIS installer with bundled WebView2 (~290 MB)
                      (aliases: --offline, --full)
  --all               Build all 3 artifacts: portable zip, light installer, and offline installer

General options:
  --out-dir <dir>     Output directory for release artifacts (default: dist-windows)
  --skip-tests        Skip npm build/test and cargo test before building
  -h, --help          Show this help message

Output filenames in <out-dir>:
  xolen-v<ver>-windows-x64-portable.zip
  xolen-v<ver>-windows-x64-setup-light.exe
  xolen-v<ver>-windows-x64-setup-offline.exe
USAGE
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

# Default when no variant flag is given: light installer + portable zip
BUILD_PORTABLE=0
BUILD_LIGHT=0
BUILD_OFFLINE=0
case "${VARIANT:-default}" in
  default)
    BUILD_PORTABLE=1
    BUILD_LIGHT=1
    ;;
  portable)
    BUILD_PORTABLE=1
    ;;
  light)
    BUILD_LIGHT=1
    ;;
  offline)
    BUILD_OFFLINE=1
    ;;
  all)
    BUILD_PORTABLE=1
    BUILD_LIGHT=1
    BUILD_OFFLINE=1
    ;;
esac

if [[ -f "$HOME/.cargo/env" ]] && ! command -v cargo >/dev/null 2>&1; then
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi

require_cmd() {
  local cmd="$1"
  local hint="$2"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: required tool '$cmd' not found. $hint" >&2
    exit 1
  fi
}

require_cmd node "Install Node.js 22+."
require_cmd npm "Install Node.js / npm."
require_cmd cargo "Run 'bash setups/windows/setup-linux-cross.sh' first."
require_cmd rustup "Run 'bash setups/windows/setup-linux-cross.sh' first."
require_cmd cargo-xwin "Run 'bash setups/windows/setup-linux-cross.sh' or 'cargo install --locked cargo-xwin'."
require_cmd lld "Install LLVM/LLD via 'bash setups/windows/setup-linux-cross.sh'."
require_cmd llvm-rc "Install LLVM tools via 'bash setups/windows/setup-linux-cross.sh'."

if [[ "$BUILD_LIGHT" -eq 1 || "$BUILD_OFFLINE" -eq 1 ]]; then
  require_cmd makensis "Install NSIS via 'bash setups/windows/setup-linux-cross.sh', or pass --portable-only."
fi

VERSION="$(node -e "const fs = require('fs'); console.log(JSON.parse(fs.readFileSync('package.json', 'utf8')).version.trim())")"
if [[ -z "$VERSION" ]]; then
  echo "Error: failed to read version from package.json" >&2
  exit 1
fi

echo "==> Building XOLEN v${VERSION} for Windows (x86_64-pc-windows-msvc)"
echo "    Variants: portable=${BUILD_PORTABLE} light=${BUILD_LIGHT} offline=${BUILD_OFFLINE}"

if ! rustup target list --installed | grep -qx "x86_64-pc-windows-msvc"; then
  echo "==> Adding Rust target x86_64-pc-windows-msvc"
  rustup target add x86_64-pc-windows-msvc
fi

if [[ ! -d node_modules ]]; then
  echo "==> Installing frontend dependencies (npm ci)"
  npm ci
fi

if [[ "$SKIP_TESTS" -eq 0 ]]; then
  echo "==> Running frontend build & tests"
  npm run build
  npm test
  echo "==> Running Rust core tests"
  cargo test -p xolen-core
fi

CARGO_TARGET_ROOT="${CARGO_TARGET_DIR:-target}"
TARGET_RELEASE_DIR="${CARGO_TARGET_ROOT}/x86_64-pc-windows-msvc/release"
EXE_PATH="${TARGET_RELEASE_DIR}/xolen.exe"
BUILT_ONCE=0
CREATED_FILES=()

mkdir -p "$OUT_DIR"

build_nsis_variant() {
  local mode="$1"        # "downloadBootstrapper" | "offlineInstaller"
  local suffix="$2"      # "light" | "offline"
  local label="$3"
  local cfg

  if [[ "$BUILT_ONCE" -eq 0 ]]; then
    cfg="{\"bundle\":{\"windows\":{\"webviewInstallMode\":{\"type\":\"${mode}\"}}}}"
    BUILT_ONCE=1
  else
    # Reuse already-built frontend dist/ and Rust release binary (no rebuild)
    cfg="{\"build\":{\"beforeBuildCommand\":\"\"},\"bundle\":{\"windows\":{\"webviewInstallMode\":{\"type\":\"${mode}\"}}}}"
  fi

  echo "==> Building ${label} NSIS installer (${mode})"
  npx tauri build \
    --runner cargo-xwin \
    --target x86_64-pc-windows-msvc \
    --bundles nsis \
    --config "$cfg"

  local setup_exe
  setup_exe="$(find "${TARGET_RELEASE_DIR}/bundle/nsis" -maxdepth 1 -type f -name '*-setup.exe' | head -n 1 || true)"
  if [[ -z "$setup_exe" ]]; then
    echo "Error: NSIS installer (*-setup.exe) not found under ${TARGET_RELEASE_DIR}/bundle/nsis" >&2
    exit 1
  fi
  local out_setup="${OUT_DIR}/xolen-v${VERSION}-windows-x64-setup-${suffix}.exe"
  cp -f "$setup_exe" "$out_setup"
  CREATED_FILES+=("$out_setup")
  echo "==> Created ${label} installer: ${out_setup}"
}

if [[ "$BUILD_LIGHT" -eq 1 ]]; then
  build_nsis_variant "downloadBootstrapper" "light" "light"
fi

if [[ "$BUILD_OFFLINE" -eq 1 ]]; then
  build_nsis_variant "offlineInstaller" "offline" "offline"
fi

if [[ "$BUILD_PORTABLE" -eq 1 && "$BUILT_ONCE" -eq 0 ]]; then
  echo "==> Cross-compiling portable Windows executable via cargo-xwin"
  npx tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --no-bundle
  BUILT_ONCE=1
fi

if [[ ! -f "$EXE_PATH" ]]; then
  echo "Error: expected executable not found at ${EXE_PATH}" >&2
  exit 1
fi

if [[ "$BUILD_PORTABLE" -eq 1 ]]; then
  PORTABLE_ZIP="${OUT_DIR}/xolen-v${VERSION}-windows-x64-portable.zip"
  rm -f "$PORTABLE_ZIP"
  if command -v zip >/dev/null 2>&1; then
    zip -j -q "$PORTABLE_ZIP" "$EXE_PATH"
  else
    python3 - "$EXE_PATH" "$PORTABLE_ZIP" <<'PY'
import pathlib, sys, zipfile
exe = pathlib.Path(sys.argv[1])
out_zip = pathlib.Path(sys.argv[2])
with zipfile.ZipFile(out_zip, "w", compression=zipfile.ZIP_DEFLATED) as zf:
    zf.write(exe, arcname=exe.name)
PY
  fi
  CREATED_FILES+=("$PORTABLE_ZIP")
  echo "==> Created portable archive: ${PORTABLE_ZIP}"
fi

echo ""
echo "==> Windows cross-build complete. Artifacts in ${OUT_DIR}/:"
for f in "${CREATED_FILES[@]}"; do
  ls -lh "$f"
done
