#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT_DIR"

SKIP_NPM=0
SKIP_SYS=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-npm)
      SKIP_NPM=1
      shift
      ;;
    --skip-system)
      SKIP_SYS=1
      shift
      ;;
    -h|--help)
      cat <<'USAGE'
Usage: bash setups/linux/setup.sh [options]

Install Linux desktop development dependencies for Linux Xplorar.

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
    echo "==> Installing Fedora/RHEL Tauri v2 dependencies via dnf"
    sudo dnf install -y \
      gcc gcc-c++ make pkgconf-pkg-config curl file \
      webkit2gtk4.1-devel \
      gtk3-devel \
      librsvg2-devel \
      libsoup3-devel \
      javascriptcoregtk4.1-devel \
      libappindicator-gtk3-devel \
      openssl-devel \
      patchelf \
      rpm-build
  elif command -v apt-get >/dev/null 2>&1; then
    echo "==> Installing Ubuntu/Debian Tauri v2 dependencies via apt-get"
    sudo apt-get update
    APPINDICATOR_PKG="libayatana-appindicator3-dev"
    if ! apt-cache show "$APPINDICATOR_PKG" >/dev/null 2>&1; then
      APPINDICATOR_PKG="libappindicator3-dev"
    fi
    sudo apt-get install -y \
      build-essential curl wget file patchelf rpm \
      libwebkit2gtk-4.1-dev \
      libssl-dev \
      librsvg2-dev \
      libxdo-dev \
      "$APPINDICATOR_PKG"
  elif command -v pacman >/dev/null 2>&1; then
    echo "==> Installing Arch Linux Tauri v2 dependencies via pacman"
    sudo pacman -S --needed --noconfirm \
      base-devel curl wget file openssl patchelf rpm-tools \
      webkit2gtk-4.1 \
      appmenu-gtk-module \
      libappindicator-gtk3 \
      librsvg
  else
    echo "Warning: unsupported package manager. Install WebKitGTK 4.1, GTK3, librsvg, openssl, patchelf, and rpm manually." >&2
  fi
fi

if ! command -v rustup >/dev/null 2>&1; then
  echo "==> Installing Rust toolchain via rustup"
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
  # shellcheck disable=SC1091
  source "$HOME/.cargo/env"
fi

rustup toolchain install stable
rustup default stable

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Error: Node.js 22+ and npm are required. Install via nvm or your distro package manager, then re-run." >&2
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [[ "$NODE_MAJOR" -lt 20 ]]; then
  echo "Warning: Node.js v$(node -v) detected; Node.js 22+ is recommended." >&2
fi

if [[ "$SKIP_NPM" -eq 0 ]]; then
  echo "==> Installing frontend dependencies (npm ci)"
  npm ci
fi

echo "==> Linux development setup complete. Start dev mode with: bash setups/linux/dev.sh"
