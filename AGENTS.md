# XOLEN — Agent Guidelines

Always follow these repository rules when adding, modifying, or removing any feature in **XOLEN**.

## Architecture Boundaries

- **`crates/xolen-core/`**: Headless Rust core library (no Tauri dependencies). All VFS providers, background jobs, search, batch rename, archives, Disk Map, Vault crypto, App Manager, Git, LAN Web Server, Remote/Cloud, and SSH logic live here and must remain unit-testable via `cargo test -p xolen-core`.
- **`src-tauri/src/lib.rs`**: Thin Tauri v2 IPC shell only. Owns `AppState` and registers commands inside `tauri::generate_handler![...]`. No business logic.
- **`src/`**: React 19 + TypeScript + Tailwind CSS v4 + Zustand UI.
  - `src/types/vfs.ts`: Mirror of all Rust serde structs/enums.
  - `src/lib/ipc.ts`: Typed wrappers around `invoke()` and `listen()`.
  - `src/store/useXolenStore.ts`: Dual/Single-pane tree state, selection, clipboard, config, drives, trash, jobs, toasts.
  - `src/store/useViewerStore.ts`: Active viewer modal & audio playlist state.

## Non-Negotiable Invariants

1. **Tauri v2 Command Signatures**: Never declare an `async fn` command taking `State<'_, AppState>` (or any borrowed input) unless it returns `Result<T, E>`. Make non-awaiting state commands synchronous `fn`.
2. **Backward-Compatible Config**: Any new field added to `AppConfig` (`crates/xolen-core/src/config/store.rs`) **must** have `#[serde(default = "...")]` so existing `~/.config/xolen/config.json` files continue to load cleanly.
3. **Single Source of Truth for Archives**: Never hardcode a duplicate archive extension list. Use `crate::vfs::archive::detect_archive_format(path)` so only genuinely browsable formats are classified as `EntryKind::Archive`.
4. **Theme Tokens Only**: Always style UI with Tailwind `zinc-*` and `amber-*` tokens (overridden per theme in `src/index.css`) so all 7 themes (`system`, `dark`, `light`, `xolen`, `nord`, `dracula`, `solarized-light`) render with crisp contrast automatically. Never hardcode dark-only backgrounds like `#000` or `bg-black` for normal panels/text.
5. **Dual-Pane & Single-Pane Support**: Respect `config.dual_pane ?? true`. Keep pane state in memory when toggled off; adapt `CenterToolbar` and `ContextMenu` cleanly between pane-to-pane (`dualPane: true`) and clipboard (`dualPane: false`) modes.
6. **Errors & Notifications**: Never set persistent `pane.error` for transient child-folder, archive, or action errors — use `pushToast("error", ...)` (auto-dismissing + `×` button) and remove failed child/archive paths from `expandedPaths`. Only set `pane.error` when `path === pane.rootPath`.
7. **Zero Dead Code on Removal**: When removing a feature, delete its Rust service, `tauri::command` handler, `generate_handler![]` entry, `src/lib/ipc.ts` wrapper, `src/types/vfs.ts` types, store actions, UI triggers, unused npm/Cargo dependencies, and stale `README.md` entries.
8. **Archive URI Safety**: Whenever handling a `VfsEntry`, check `entry.uri.startsWith("archive://")` before assuming local filesystem write, `xdg-open`, chmod, or delete support.
9. **Mobile (Android & iOS) Cross-Platform Safety**: Never call `dirs::*` directly inside `crates/xolen-core/` — use `crate::platform::{app_home_dir, app_config_dir, app_data_dir, app_cache_dir}` (initialized from Tauri's `app.path()` in `.setup()`). Guard desktop-only crates/CLIs (`trash`, `portable-pty`, `xdg-open`, `xdg-mime`, `pkexec`, `lsblk`, `udisksctl`, `flatpak`, `smbclient`, `rclone`, `git`) with `#[cfg(not(any(target_os = "android", target_os = "ios")))]` and hide unsupported controls in React via `useXolenStore((s) => s.platform)`.
10. **Environment Variable Parity (`VITE_*`)**: Whenever any `VITE_*` environment variable is added, renamed, or removed in `src/`, update `.env.example` and all `.github/workflows/release-*.yml` files in the same step (verified automatically by `verify.sh`).

## Mandatory Completion Gate

Before claiming any feature addition, modification, or removal is complete:

1. Run `.agents/skills/verify-and-release/scripts/verify.sh` (runs `npm run build`, `npm test`, `cargo test -p xolen-core`, and `cargo check -p xolen`).
2. Add or update unit tests for new core logic (`crates/xolen-core/src/lib.rs`) and pure frontend helpers (`src/lib/_test/*.test.ts`).
3. Update `README.md` so the feature list, shortcuts, and architecture stay accurate.
4. Confirm zero TypeScript errors, zero Rust compiler warnings, and zero orphaned IPC commands.

## Workspace Skills (Load On Demand)

- **Adding or removing features**: `.agents/skills/manage-feature-lifecycle/SKILL.md`
- **Adding/modifying VFS, archive, or remote providers**: `.agents/skills/add-vfs-provider/SKILL.md`
- **Adding/modifying built-in file viewers**: `.agents/skills/add-builtin-viewer/SKILL.md`
- **Adding/modifying themes, layout, or context menus**: `.agents/skills/update-themes-and-ui/SKILL.md`
- **Verification & Linux GitHub Releases**: `.agents/skills/verify-and-release/SKILL.md`
