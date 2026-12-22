---
name: manage-feature-lifecycle
description: >-
  Use this skill whenever the user asks to include, add, build, exclude, disable,
  or remove a feature in Linux Xplorar across the Rust core, Tauri v2 IPC, Zustand
  store, React UI, tests, and README.md.
---

# Manage Feature Lifecycle (Include or Exclude)

Follow these checklists strictly so every feature addition or removal stays consistent across all three layers (`crates/xplorar-core`, `src-tauri`, `src/`).

## A. Including (Adding) a New Feature

1. **Design in the right layer**:
   - Core logic, filesystem, crypto, parsing, networking → `crates/xplorar-core/src/services/` (or `vfs/` / `tools/`).
   - Export module from its parent `mod.rs`.
   - Keep `xplorar-core` free of `tauri` dependencies.
   - Use `crate::platform::*` instead of `dirs::*` for paths, and guard Linux-only crates/CLIs with `#[cfg(not(target_os = "android"))]` (add a flag to `PlatformCapabilities` in `crates/xplorar-core/src/platform.rs` if the feature is desktop-only).
2. **Add Rust unit tests**:
   - Add tests in `crates/xplorar-core/src/lib.rs` (use `tempfile::TempDir` for filesystem tests).
3. **Wire Tauri v2 IPC** (`src-tauri/src/lib.rs`):
   - Add thin `#[tauri::command]` wrapper.
   - If the command takes `State<'_, AppState>` and does NOT await, make it a synchronous `fn` (not `async fn`) unless returning `Result<T, E>`.
   - Register the command name inside `tauri::generate_handler![...]`.
4. **Update frontend contracts**:
   - Add matching serde structs/enums to `src/types/vfs.ts`.
   - Add typed `invoke()` wrapper to `src/lib/ipc.ts`.
   - If the feature adds persistent config, add `#[serde(default = "...")]` to `AppConfig` in `crates/xplorar-core/src/config/store.rs` and mirror it as optional (`field?: Type`) in `src/types/vfs.ts`.
5. **Integrate UI cleanly**:
   - Place modal tools in `src/components/tools/`, dialogs in `src/components/dialogs/`, viewers in `src/components/viewers/`.
   - Use theme tokens (`zinc-*`, `amber-*`) — never hardcode dark-only backgrounds/text.
   - Wire entry points consistently where applicable (`TopBar.tsx`, `CenterToolbar.tsx`, `ContextMenu.tsx`, `SettingsDialog.tsx`, `App.tsx`).
   - Add pure helper unit tests in `src/lib/<helper>.test.ts` if creating utility functions.
6. **Sync env vars, docs & verify**:
   - If the feature adds or changes any `VITE_*` environment variable in `src/`, add/update it in `.env.example` and all `.github/workflows/release-*.yml` workflows.
   - Update `README.md` (Feature List, Keyboard Shortcuts, Architecture if new files/folders).
   - Run `bash .agents/skills/verify-and-release/scripts/verify.sh`.

## B. Excluding (Removing) a Feature

Remove cleanly from **UI down to backend** to leave zero dead code:

1. **Remove UI & entry points**:
   - Delete component file(s) under `src/components/`.
   - Remove triggers, state, imports, and keyboard shortcuts from `App.tsx`, `TopBar.tsx`, `CenterToolbar.tsx`, `ContextMenu.tsx`, `SettingsDialog.tsx`, `TreePane.tsx`, or `ViewerModal.tsx`.
2. **Remove frontend state & contracts**:
   - Remove actions/fields from `src/store/useXplorarStore.ts` or `src/store/useViewerStore.ts`.
   - Remove unused wrappers from `src/lib/ipc.ts` and unused types from `src/types/vfs.ts`.
   - Remove any unused npm packages from `package.json` (`npm uninstall <pkg>`).
3. **Remove Tauri IPC commands** (`src-tauri/src/lib.rs`):
   - Remove `#[tauri::command]` functions, `use` imports, `AppState` fields (if any), and entries inside `tauri::generate_handler![...]`.
4. **Remove Rust core module & tests**:
   - Delete module file in `crates/xplorar-core/src/` and remove `pub mod ...;` from its `mod.rs`.
   - Remove corresponding tests from `crates/xplorar-core/src/lib.rs`.
   - Remove unused Cargo crates from `crates/xplorar-core/Cargo.toml`.
   - Note: `serde` ignores unknown JSON fields by default, so removing a field from `AppConfig` stays backward-compatible.
5. **Audit orphaned references**:
   - Search the repo for the removed command/component/type names to ensure zero lingering references.
6. **Sync env vars, docs & verify**:
   - Remove any obsolete `VITE_*` environment variables from `.env.example` and all `.github/workflows/release-*.yml` workflows.
   - Remove the feature from `README.md`.
   - Run `bash .agents/skills/verify-and-release/scripts/verify.sh`.
