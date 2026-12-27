#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

SKIP_SYS=0
SKIP_NPM=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-system)
      SKIP_SYS=1
      shift
      ;;
    --skip-npm)
      SKIP_NPM=1
      shift
      ;;
    -h|--help)
      cat <<'USAGE'
Usage: bash setups/windows/setup-linux-cross.sh [options]

Install Linux-to-Windows cross-compilation tools (cargo-xwin, llvm/lld, NSIS).

Options:
  --skip-system   Skip OS package installation (dnf/apt/pacman)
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

if [[ "$SKIP_SYS" -eq 0 ]]; then
  if command -v dnf >/dev/null 2>&1; then
    echo "==> Installing LLVM/LLD, NSIS, and zip via dnf"
    sudo dnf install -y lld llvm clang mingw32-nsis mingw64-nsis zip curl
  elif command -v apt-get >/dev/null 2>&1; then
    echo "==> Installing LLVM/LLD, NSIS, and zip via apt-get"
    sudo apt-get update
    sudo apt-get install -y lld llvm clang nsis zip curl
  elif command -v pacman >/dev/null 2>&1; then
    echo "==> Installing LLVM/LLD, NSIS, and zip via pacman"
    sudo pacman -S --needed --noconfirm lld llvm clang nsis zip curl
  else
    echo "Warning: unsupported package manager. Install lld, llvm, clang, nsis (makensis), and zip manually." >&2
  fi
fi

if ! command -v rustup >/dev/null 2>&1; then
  echo "==> Installing Rust toolchain via rustup"
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi

echo "==> Adding Windows MSVC Rust target (x86_64-pc-windows-msvc)"
rustup toolchain install stable
rustup target add x86_64-pc-windows-msvc

if ! command -v cargo-xwin >/dev/null 2>&1; then
  echo "==> Installing cargo-xwin"
  cargo install --locked cargo-xwin
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Error: Node.js 22+ and npm are required." >&2
  exit 1
fi

if [[ "$SKIP_NPM" -eq 0 ]]; then
  echo "==> Installing frontend dependencies (npm ci)"
  npm ci
fi

echo "==> Linux-to-Windows cross-compile setup complete. Build with: bash setups/windows/build-from-linux.sh"
