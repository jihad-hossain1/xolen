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
2. `npm test` (`vitest run src`)
3. `cargo test -p xplorar-core`
4. `cargo check -p linux-xplorar`
5. `VITE_*` environment variable parity audit (`src/` ↔ `.env.example` ↔ `.github/workflows/release-*.yml`)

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
3. Commit the changes and let the user push/merge (never push unprompted):
   - Merging or pushing to `main` triggers `.github/workflows/ci.yml` (`cargo test -p xplorar-core`, `npm run build`, `npm test`).
   - Linux releases are built **manually only** via `.github/workflows/release-linux.yml` (**Actions → Release Linux App (Manual) → Run workflow**):
     - Optionally accepts a `tag` input; if blank, uses `v<package.json version>` if unused or auto-increments the patch version from existing `v*` tags (no extra bot commits on `main`).
     - Runs `verify`, builds `.AppImage`, `.deb`, and `.rpm` bundles via `setups/linux/build.sh` on `ubuntu-22.04`, and publishes/updates the GitHub Release.
   - Android release APKs are built **manually only** via `.github/workflows/release-android.yml` (**Actions → Release Android APK (Manual) → Run workflow**):
     - Optionally accepts a `tag` input (defaults to the latest `v*` tag).
     - Initializes & patches Android (`python3 .github/scripts/configure-android.py`), builds the optimized `aarch64` **release** `.apk` (`[profile.release]` + R8), aligns and signs it via `zipalign`/`apksigner` (using `ANDROID_KEYSTORE_*` secrets when set, else a fallback debug keystore producing `...-android-arm64-devsigned.apk`), verifies the signature, and attaches it to that GitHub Release.
   - Windows x64 builds (`*-windows-x64.msi` offline MSI, `*-windows-x64-setup.exe` offline NSIS installer, and `*-windows-x64-portable.zip`) are built **manually only** via `.github/workflows/release-windows.yml` (**Actions → Release Windows App (Manual) → Run workflow**), or locally via `setups/windows/build.ps1` (Windows) / `setups/windows/build-from-linux.sh` (Linux cross-compile with `cargo-xwin` + `makensis`):
     - Optionally accepts a `tag` input (defaults to the latest `v*` tag), runs checks, invokes `setups/windows/build.ps1 -OutDir dist-release -SkipTests` on `windows-latest`, and attaches all 3 artifacts to that GitHub Release.
   - For a specific major/minor release, bump all three files above, commit, and optionally tag:
     ```bash
     git tag vX.Y.Z
     git push origin main
     git push origin vX.Y.Z
     ```
4. Note for CI workflows: keep `actions/checkout@v7` and `actions/setup-node@v7` (Node 24 native) in `.github/workflows/*.yml`, and keep `npm ci` before any version sync step.
5. When modifying Android permissions or `MainActivity.kt` hooks, update `.github/scripts/configure-android.py` (keep it idempotent) and verify it with a dry-run test.
