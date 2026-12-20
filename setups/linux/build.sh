#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

OUT_DIR="dist-linux"
SKIP_TESTS=0
BUNDLES=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --out-dir)
      OUT_DIR="${2:?Missing value for --out-dir}"
      shift 2
      ;;
    --bundles)
      BUNDLES="${2:?Missing value for --bundles}"
      shift 2
      ;;
    --skip-tests)
      SKIP_TESTS=1
      shift
      ;;
    -h|--help)
      cat <<'USAGE'
Usage: bash setups/linux/build.sh [options]

Build release Linux packages (AppImage, DEB, RPM) for Linux Xplorar.

Options:
  --out-dir <dir>    Output directory for copied bundles (default: dist-linux)
  --bundles <list>   Comma-separated Tauri bundle targets (e.g. deb,rpm or appimage)
  --skip-tests       Skip npm build/test and cargo test before building
  -h, --help         Show this help message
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

for cmd in node npm cargo; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: '$cmd' not found. Run 'bash setups/linux/setup.sh' first." >&2
    exit 1
  fi
done

if [[ ! -d node_modules ]]; then
  echo "==> Installing frontend dependencies (npm ci)"
  npm ci
fi

if [[ "$SKIP_TESTS" -eq 0 ]]; then
  echo "==> Running verification checks"
  npm run build
  npm test
  cargo test -p xplorar-core
fi

BUILD_ARGS=()
if [[ -n "$BUNDLES" ]]; then
  BUILD_ARGS+=(--bundles "$BUNDLES")
fi

echo "==> Building Linux release bundles"
npx tauri build "${BUILD_ARGS[@]}"

mkdir -p "$OUT_DIR"
CARGO_TARGET_ROOT="${CARGO_TARGET_DIR:-target}"
BUNDLE_DIR="${CARGO_TARGET_ROOT}/release/bundle"

for ext in AppImage deb rpm; do
  while IFS= read -r -d '' file; do
    cp -f "$file" "$OUT_DIR/"
    echo "==> Copied $(basename "$file") to ${OUT_DIR}/"
  done < <(find "$BUNDLE_DIR" -type f -name "*.${ext}" -print0 2>/dev/null || true)
done

echo "==> Linux release build complete. Artifacts in ${OUT_DIR}/"
