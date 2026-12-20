#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

OUT_DIR="dist-windows"
SKIP_TESTS=0
PORTABLE_ONLY=0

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
    --portable-only)
      PORTABLE_ONLY=1
      shift
      ;;
    -h|--help)
      cat <<'USAGE'
Usage: bash setups/windows/build-from-linux.sh [options]

Cross-compile Linux Xplorar for Windows x64 (x86_64-pc-windows-msvc) from Linux.

Options:
  --out-dir <dir>   Output directory for release artifacts (default: dist-windows)
  --skip-tests      Skip npm build/test and cargo test before building
  --portable-only   Build only the portable .exe zip (skip NSIS installer)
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

if [[ "$PORTABLE_ONLY" -eq 0 ]]; then
  require_cmd makensis "Install NSIS via 'bash setups/windows/setup-linux-cross.sh', or pass --portable-only."
fi

VERSION="$(node -e "const fs = require('fs'); console.log(JSON.parse(fs.readFileSync('package.json', 'utf8')).version.trim())")"
if [[ -z "$VERSION" ]]; then
  echo "Error: failed to read version from package.json" >&2
  exit 1
fi

echo "==> Building Linux Xplorar v${VERSION} for Windows (x86_64-pc-windows-msvc)"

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
  cargo test -p xplorar-core
fi

if [[ "$PORTABLE_ONLY" -eq 1 ]]; then
  echo "==> Cross-compiling portable Windows executable via cargo-xwin"
  npx tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --no-bundle
else
  echo "==> Cross-compiling Windows executable and NSIS installer via cargo-xwin"
  npx tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc --bundles nsis
fi

CARGO_TARGET_ROOT="${CARGO_TARGET_DIR:-target}"
TARGET_RELEASE_DIR="${CARGO_TARGET_ROOT}/x86_64-pc-windows-msvc/release"
EXE_PATH="${TARGET_RELEASE_DIR}/linux-xplorar.exe"
if [[ ! -f "$EXE_PATH" ]]; then
  echo "Error: expected executable not found at ${EXE_PATH}" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"

PORTABLE_ZIP="${OUT_DIR}/linux-xplorar-v${VERSION}-windows-x64-portable.zip"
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
echo "==> Created portable archive: ${PORTABLE_ZIP}"

if [[ "$PORTABLE_ONLY" -eq 0 ]]; then
  SETUP_EXE="$(find "${TARGET_RELEASE_DIR}/bundle/nsis" -maxdepth 1 -type f -name '*-setup.exe' | head -n 1 || true)"
  if [[ -z "$SETUP_EXE" ]]; then
    echo "Error: NSIS installer (*-setup.exe) not found under ${TARGET_RELEASE_DIR}/bundle/nsis" >&2
    exit 1
  fi
  OUT_SETUP="${OUT_DIR}/linux-xplorar-v${VERSION}-windows-x64-setup.exe"
  cp -f "$SETUP_EXE" "$OUT_SETUP"
  echo "==> Created NSIS installer: ${OUT_SETUP}"
fi

echo "==> Windows cross-build complete."
