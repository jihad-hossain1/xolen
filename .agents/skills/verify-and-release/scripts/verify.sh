#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../../.." && pwd)"
cd "$ROOT_DIR"

echo "==> [1/5] Frontend typecheck & production build (npm run build)"
npm run build

echo "==> [2/5] Frontend unit tests (npm test)"
npm test

echo "==> [3/5] Rust core tests (cargo test -p xplorar-core)"
cargo test -p xplorar-core

echo "==> [4/5] Tauri desktop crate check (cargo check -p linux-xplorar)"
cargo check -p linux-xplorar

echo "==> [5/5] Environment variable parity (src/ <-> .env.example <-> release-*.yml)"
python3 - <<'PY'
import glob, pathlib, re, sys

src_vars = set()
for p in pathlib.Path("src").rglob("*"):
    if p.is_file() and p.suffix in {".ts", ".tsx", ".js", ".jsx"}:
        src_vars.update(re.findall(r"import\.meta\.env\.(VITE_[A-Z0-9_]+)", p.read_text(encoding="utf-8", errors="ignore")))

env_example_path = pathlib.Path(".env.example")
env_example_vars = set()
if env_example_path.exists():
    env_example_vars.update(re.findall(r"(?m)^(VITE_[A-Z0-9_]+)=", env_example_path.read_text(encoding="utf-8")))

errors = []
missing_in_example = sorted(src_vars - env_example_vars)
if missing_in_example:
    errors.append(f"Missing in .env.example (used in src/): {', '.join(missing_in_example)}")

unused_in_example = sorted(env_example_vars - src_vars)
if unused_in_example:
    errors.append(f"Stale in .env.example (not used in src/): {', '.join(unused_in_example)}")

for wf in sorted(glob.glob(".github/workflows/release-*.yml")):
    text = pathlib.Path(wf).read_text(encoding="utf-8")
    wf_vars = set(re.findall(r"(?m)^\s+(VITE_[A-Z0-9_]+):", text))
    missing_wf = sorted(env_example_vars - wf_vars)
    stale_wf = sorted(wf_vars - env_example_vars)
    if missing_wf:
        errors.append(f"Missing in {wf}: {', '.join(missing_wf)}")
    if stale_wf:
        errors.append(f"Stale in {wf} (not in .env.example): {', '.join(stale_wf)}")

if errors:
    for err in errors:
        print(f"ERROR: {err}", file=sys.stderr)
    sys.exit(1)

print(f"Verified {len(env_example_vars)} VITE_* env var(s) in sync across src/, .env.example, and all release workflows.")
PY

echo "==> All checks passed!"
