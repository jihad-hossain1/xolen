#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
cd "$ROOT_DIR"

echo "==> [1/4] Frontend typecheck & production build (npm run build)"
npm run build

echo "==> [2/4] Frontend unit tests (npm test)"
npm test

echo "==> [3/4] Rust core tests (cargo test -p xplorar-core)"
cargo test -p xplorar-core

echo "==> [4/4] Tauri desktop crate check (cargo check -p linux-xplorar)"
cargo check -p linux-xplorar

echo "==> All checks passed!"
