---
name: verify-and-release
description: >-
  Use this skill to verify builds and tests across Linux Xplorar (frontend, Vitest,
  Rust core tests, Tauri check), audit for dead code, and prepare or publish a
  versioned Linux release via GitHub Actions.
---

# Verify & Release Linux Xplorar

## 1. Run Full Verification

Execute the helper script from the repository root:

```bash
bash .agents/skills/verify-and-release/scripts/verify.sh
```

This runs, in order:
1. `npm run build` (`tsc --noEmit && vite build`)
2. `npm test` (`vitest run`)
3. `cargo test -p xplorar-core`
4. `cargo check -p linux-xplorar`

Fix every error and compiler warning before finishing.

## 2. Quick Dead-Code / Contract Audit

When adding or removing IPC features:
- Compare commands registered in `tauri::generate_handler![...]` (`src-tauri/src/lib.rs`) against `invoke(...)` calls in `src/lib/ipc.ts`.
- Verify `README.md` matches the actual feature set, shortcuts, and architecture.

## 3. Preparing a Versioned GitHub Release

1. Keep the version string in sync across all three files:
   - `package.json` (`"version"`)
   - `Cargo.toml` (`[workspace.package] version`)
   - `src-tauri/tauri.conf.json` (`"version"`)
2. Run `bash .agents/skills/verify-and-release/scripts/verify.sh`.
3. Commit the changes and let the user push the release tag (never push unprompted):
   ```bash
   git tag vX.Y.Z
   git push origin main
   git push origin vX.Y.Z
   ```
   This triggers `.github/workflows/release.yml`, which verifies tests and publishes `.AppImage`, `.deb`, and `.rpm` bundles to GitHub Releases.
4. Note for CI workflows: keep `actions/checkout@v7` and `actions/setup-node@v7` (Node 24 native) in `.github/workflows/*.yml`.
