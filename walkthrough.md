# Linux Xplorar — Phase 1 Walkthrough

## What Was Built

Phase 1 delivers the core **X-plore-inspired dual-pane Linux file manager** using **Tauri v2 (Rust + React/TypeScript + Tailwind CSS)**, cleanly separated into a headless Rust library (`crates/xplorar-core`), a thin Tauri IPC shell (`src-tauri`), and a virtualized dual-pane React UI (`src`).

### Backend (`crates/xplorar-core` & `src-tauri`)

- **Unified VFS Layer** ([vfs/mod.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/vfs/mod.rs), [vfs/local.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/vfs/local.rs)):
  - Async `VfsProvider` trait & `VfsRouter` supporting URI-based dispatch (ready for Phase 2–4 Archive, Vault, Git, and Network providers).
  - Local filesystem CRUD, sorting (folders-first, name/size/modified/extension), Unix permissions (`chmod`), symlinks, FreeDesktop Trash (`trash` crate: list, restore, purge), `xdg-open`, and `xdg-mime` default app query/clear.
- **Removable Drives & Root Mode** ([vfs/drives.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/vfs/drives.rs), [vfs/root_helper.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/vfs/root_helper.rs)):
  - Detects mounted and removable USB drives via `lsblk -J` with safe `udisksctl unmount`.
  - Elevated `pkexec` operations (`cp`, `mv`, `rm`, `mkdir`, `chmod`) when Root mode is toggled on.
- **Background Job Engine & Power Tools** ([jobs/manager.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/jobs/manager.rs), [tools/batch_rename.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/tools/batch_rename.rs), [tools/search.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/tools/search.rs)):
  - Chunked async Copy/Move engine with byte/item progress events, conflict resolution (`rename`/`overwrite`/`skip`), and cancellation.
  - Two-phase safe Batch Rename (find/replace, regex, prefix/suffix, padded counter, case transform, extension override, conflict detection).
  - Recursive file & text-content search with glob/regex and hidden-file filters.
- **Persistent Config** ([config/store.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/config/store.rs)): Saves favorites, hidden folders, sort preferences, and toolbar config to `~/.config/linux-xplorar/config.json`.
- **Tauri v2 IPC Shell** ([src-tauri/src/lib.rs](file:///home/jihad/projects/linux-xplorar/src-tauri/src/lib.rs)): Exposes all 24 commands and emits `job:progress` events to the frontend.

### Frontend (`src/`)

- **Dual-Pane Collapsible Tree View** ([TreePane.tsx](file:///home/jihad/projects/linux-xplorar/src/components/pane/TreePane.tsx)): Virtualized via `@tanstack/react-virtual`, active-pane highlight / dimmed inactive pane, always-available checkboxes (folder checkbox toggles all children), Favorites/Drives/Trash root strip, and right-click context menu.
- **Center Action Bar & Top Bar** ([CenterToolbar.tsx](file:///home/jihad/projects/linux-xplorar/src/components/layout/CenterToolbar.tsx), [TopBar.tsx](file:///home/jihad/projects/linux-xplorar/src/components/layout/TopBar.tsx), [JobDrawer.tsx](file:///home/jihad/projects/linux-xplorar/src/components/layout/JobDrawer.tsx)): Directional Copy/Move (`→` / `←`), New Folder/File, Rename, Batch Rename, Trash, Search, Swap Panes, Refresh, Root Mode toggle, and expandable Job Progress Drawer.
- **Dialogs & Shortcuts** ([BatchRenameDialog.tsx](file:///home/jihad/projects/linux-xplorar/src/components/dialogs/BatchRenameDialog.tsx), [SearchDialog.tsx](file:///home/jihad/projects/linux-xplorar/src/components/dialogs/SearchDialog.tsx), [PropertiesDialog.tsx](file:///home/jihad/projects/linux-xplorar/src/components/dialogs/PropertiesDialog.tsx), [App.tsx](file:///home/jihad/projects/linux-xplorar/src/App.tsx)): Full keyboard support (`Tab`, `F5` Copy, `F6` Move, `F7` New Folder, `F2` Rename, `Delete` Trash, `Ctrl+F` Search, `Ctrl+H` Hidden, `Ctrl+C/X/V`).

---

## Verification Results

| Check                         | Command                                        | Result                                                                                     |
| :---------------------------- | :--------------------------------------------- | :----------------------------------------------------------------------------------------- |
| TypeScript & Production Build | `npm run build` (`tsc --noEmit && vite build`) | Passed (0 errors, 1.82s)                                                                   |
| Frontend Unit Tests           | `npm test` (`vitest run`)                      | Passed (2/2 tests)                                                                         |
| Rust Core Tests               | `cargo test -p xplorar-core`                   | Passed (4/4 tests: local VFS CRUD/sorting, batch rename, recursive search, async copy job) |

---

## How to Launch the Desktop App on Fedora 42

1. Install the Tauri v2 WebKitGTK/GTK3 development packages:
   ```bash
   sudo dnf install -y webkit2gtk4.1-devel gtk3-devel librsvg2-devel libsoup3-devel javascriptcoregtk4.1-devel libappindicator-gtk3-devel
   ```
2. Run the app in development mode:
   ```bash
   cd /home/jihad/projects/linux-xplorar
   npm run tauri dev
   ```

---

## Phase 2 — Virtual Archives & Built-in Viewers

### Backend (`crates/xplorar-core` & `src-tauri`)

- **Archive VFS** ([vfs/archive.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/vfs/archive.rs)): Seamless `archive://<path>!<inner>` virtual filesystem supporting **ZIP/APK/JAR/EPUB** (read, write, create, extract, delete), **TAR/TAR.GZ/TGZ** (read, extract), and **7z** (read, extract). Also integrated into recursive search (`search_in_archives`).
- **Viewer Services** ([services/file_viewer.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/services/file_viewer.rs), [services/sqlite_reader.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/services/sqlite_reader.rs), [services/thumbnails.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/services/thumbnails.rs)):
  - Chunked Hex reader & UTF-8 Text reader/writer working transparently across both local files and files inside archives.
  - Read-only SQLite `.db`/`.sqlite` explorer (`rusqlite` bundled) listing tables, views, DDL schemas, row counts, and paginated rows.
  - On-the-fly `.srt` → WebVTT subtitle converter for HTML5 video playback.
  - Disk-cached JPEG thumbnail generator (`~/.cache/linux-xplorar/thumbnails`).

### Frontend (`src/components/viewers/` & Dual-Pane Integration)

- **Inline Archive Browsing & ZIP Packing:** Expand `.zip`/`.apk`/`.tar.gz`/`.7z` directly in the tree view, extract to the opposite pane from the context menu, or pack selected items via the center toolbar **ZIP** button.
- **Built-in Viewers** ([ViewerModal.tsx](file:///home/jihad/projects/linux-xplorar/src/components/viewers/ViewerModal.tsx)):
  - [ImageViewer.tsx](file:///home/jihad/projects/linux-xplorar/src/components/viewers/ImageViewer.tsx) — zoom, rotate, prev/next slide through folder images (works inside archives too).
  - [TextEditor.tsx](file:///home/jihad/projects/linux-xplorar/src/components/viewers/TextEditor.tsx) — find/replace, word-wrap, `Ctrl+S` save.
  - [HexViewer.tsx](file:///home/jihad/projects/linux-xplorar/src/components/viewers/HexViewer.tsx) — chunked 16-byte Hex + ASCII inspector with hex/decimal offset jump.
  - [SqliteViewer.tsx](file:///home/jihad/projects/linux-xplorar/src/components/viewers/SqliteViewer.tsx) — table sidebar, DDL schema viewer, paginated data grid.
  - [PdfViewer.tsx](file:///home/jihad/projects/linux-xplorar/src/components/viewers/PdfViewer.tsx) — `pdfjs-dist` canvas renderer with zoom and pagination.
  - [VideoPlayer.tsx](file:///home/jihad/projects/linux-xplorar/src/components/viewers/VideoPlayer.tsx) & [AudioMiniPlayer.tsx](file:///home/jihad/projects/linux-xplorar/src/components/viewers/AudioMiniPlayer.tsx) — video player with auto-matched `.srt`/`.vtt` subtitles and persistent bottom music player bar.

### Phase 2 Verification Results

- `npm run build` (`tsc --noEmit && vite build`): Passed (0 errors, 3.13s)
- `npm test` (`vitest run`): Passed (2/2 tests)
- `cargo test -p xplorar-core`: Passed (7/7 tests, 0 warnings — added ZIP VFS roundtrip, SQLite reader, and SRT→VTT tests)

---

## Phase 3 — Disk Map, Encrypted Vault, Linux App Manager & Git Explorer

### Backend (`crates/xplorar-core` & `src-tauri`)

- **Disk Map** ([services/disk_map.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/services/disk_map.rs)): Parallel directory scanner (`rayon`) returning hierarchical size trees sorted descending with exact file counts.
- **Encrypted Vault** ([services/vault.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/services/vault.rs)): Argon2id master key derivation + AES-256-GCM authenticated encryption with random nonces for both file blobs and the encrypted filename index (`~/.local/share/linux-xplorar/vault/`).
- **Linux App Manager** ([services/app_manager.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/services/app_manager.rs)): Discovers `.desktop` apps, Flatpaks, and portable `.AppImage` binaries with launch, path reveal, and Flatpak uninstall support.
- **Git Repository Explorer** ([services/git_explorer.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/services/git_explorer.rs)): Inspects branches, working-tree status, commit history, and per-commit diffs.

### Frontend (`src/components/tools/` & Settings)

- [DiskMapView.tsx](file:///home/jihad/projects/linux-xplorar/src/components/tools/DiskMapView.tsx) — proportional treemap blocks + sorted size breakdown with drill-down, open-in-pane, and Move to Trash.
- [VaultView.tsx](file:///home/jihad/projects/linux-xplorar/src/components/tools/VaultView.tsx) — init/unlock/lock Vault, encrypt selected files from active pane, decrypt back to disk, or delete.
- [AppManagerView.tsx](file:///home/jihad/projects/linux-xplorar/src/components/tools/AppManagerView.tsx) — searchable/filterable Linux app list with Launch, Reveal, and Flatpak Uninstall.
- [GitExplorerView.tsx](file:///home/jihad/projects/linux-xplorar/src/components/tools/GitExplorerView.tsx) — working tree status, commit list, and live diff viewer.
- [SettingsDialog.tsx](file:///home/jihad/projects/linux-xplorar/src/components/dialogs/SettingsDialog.tsx) — customizable Center Action Bar buttons, Favorites manager, and Hidden Folders unhide controls.

### Phase 3 Verification Results

- `npm run build` (`tsc --noEmit && vite build`): Passed (0 errors, 3.36s)
- `npm test` (`vitest run`): Passed (2/2 tests)
- `cargo test -p xplorar-core`: Passed (10/10 tests, 0 warnings — added Disk Map, Vault encrypt/lock/wrong-password/extract, and `.desktop` parser tests)

---

## Phase 4 — Network VFS, SSH Shell, Cloud Storage & LAN Web Server

### Backend (`crates/xplorar-core` & `src-tauri`)

- **Embedded LAN Web Server** ([services/lan_server.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/services/lan_server.rs)): Axum HTTP server serving a responsive dark Web File Manager (`GET /`, `/api/list`, `/api/download`, `POST /api/upload`) with path-traversal protection, optional PIN auth, LAN IP detection, and SVG QR code generation.
- **Network & Cloud VFS** ([services/remote.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/services/remote.rs)):
  - Saved remote server profiles (`~/.config/linux-xplorar/remotes.json`).
  - Native Rust **WebDAV** (`reqwest` PROPFIND/GET), **FTP** (`suppaftp`), **SFTP** (OpenSSH), **LAN/SMB** (`smbclient`), **DLNA/UPnP** (native UDP SSDP multicast discovery), and **Cloud Storage** (`rclone` bridge for Google Drive, OneDrive, Dropbox, Box).
- **SSH Shell** ([services/ssh_shell.rs](file:///home/jihad/projects/linux-xplorar/crates/xplorar-core/src/services/ssh_shell.rs)): Remote SSH command execution respecting `~/.ssh/config` and SSH keys.

### Frontend (`src/components/tools/`)

- [NetworkManagerView.tsx](file:///home/jihad/projects/linux-xplorar/src/components/tools/NetworkManagerView.tsx) — manage & browse FTP/SFTP/SMB/WebDAV/rclone Cloud remotes, download files directly into the active pane, and scan LAN DLNA/UPnP servers.
- [SshTerminalView.tsx](file:///home/jihad/projects/linux-xplorar/src/components/tools/SshTerminalView.tsx) — built-in SSH console with command history and exit-code badges.
- [WebServerPanel.tsx](file:///home/jihad/projects/linux-xplorar/src/components/tools/WebServerPanel.tsx) — toggleable WiFi/LAN Web Server with folder/port/PIN controls and live QR code for mobile/PC browser access.

### Final Verification Results (All 4 Phases)

- `npm run build` (`tsc --noEmit && vite build`): Passed (0 errors, 3.19s)
- `npm test` (`vitest run`): Passed (2/2 tests)
- `cargo test -p xplorar-core`: Passed (11/11 tests, 0 warnings — including live Axum LAN Web Server PIN auth & file download integration test)
