# Linux Xplorar — Implementation Plan

## Goal Description

Build **Linux Xplorar**, a high-performance, X-plore-inspired dual-pane file manager for Linux using **Tauri v2 (Rust backend + React/TypeScript frontend)**. The application brings every signature capability of [Lonely Cat Games' X-plore](https://www.lonelycatgames.com/apps/xplore) to the Linux desktop—including its distinctive dual-pane collapsible tree view, center action bar, seamless archive browsing, Disk Map, encrypted Vault, built-in viewers (Image, Audio, Video, Text, PDF, Hex, SQLite), SSH/SFTP/FTP/SMB/WebDAV/DLNA/Cloud connectors, LAN Web UI server, and Linux-native equivalents for Root mode, Removable Drives, and Application Manager.

---

## User Review Required

> [!IMPORTANT]
> **Fedora 42 System Prerequisites (Tauri v2)**
> Your system already has `rustc 1.92`, `cargo 1.92`, `node 22`, `npm 10`, and `openssl-devel`, but Tauri v2 requires WebKitGTK and GTK3 development headers that are not yet installed. Before building Phase 1, we will need to install:
>
> ```bash
> sudo dnf install -y webkit2gtk4.1-devel gtk3-devel librsvg2-devel libsoup3-devel javascriptcoregtk4.1-devel libappindicator-gtk3-devel
> ```
>
> Please confirm if you would like to run that command yourself or allow me to run it when we begin execution.

> [!NOTE]
> **Phased Execution Strategy**
> We will build and verify the application in **4 sequential milestones** so you have a working, tested Linux app at the end of every phase:
>
> 1. **Phase 1:** Core Dual-Pane Tree Explorer, Local/Trash/Removable/Root VFS, File Operations, Batch Rename, Search, Favorites, Shortcuts.
> 2. **Phase 2:** Seamless Archive VFS (ZIP/TAR/7z/RAR/APK/DEB/RPM) & All Built-in Viewers (Image, Text/Code, Hex, SQLite, PDF, Audio, Video + Subtitles, Thumbnails).
> 3. **Phase 3:** Disk Map (Visual Space Analyzer), Encrypted Vault (AES-256-GCM), Linux App Manager (`.desktop`/Flatpak/RPM/DEB/AppImage), Git Explorer, Configurable Toolbar.
> 4. **Phase 4:** Network VFS (FTP/FTPS, SFTP, SMB/LAN, WebDAV, DLNA/UPnP), Built-in SSH Shell, Cloud Storage (Google Drive, OneDrive, Dropbox, Box), LAN Web Server & Peer Sharing.

---

## Complete X-plore → Linux Feature Mapping

| X-plore Feature                        | Linux Xplorar Implementation                                                                                           | Phase |
| :------------------------------------- | :--------------------------------------------------------------------------------------------------------------------- | :---: |
| **Dual-pane tree view**                | Side-by-side collapsible folder trees with active-pane highlight, dimmed inactive pane, and center vertical action bar |   1   |
| **Multi-selection checkboxes**         | Always-visible unobtrusive checkboxes per row + parent folder checkbox to select/deselect all children                 |   1   |
| **File operations**                    | Pane-to-pane Copy/Move, Clipboard Copy/Cut/Paste, Delete, Rename, Batch Rename, Permissions/Properties                 |   1   |
| **Recycle bin**                        | FreeDesktop.org Trash integration (`trash` crate) with browse & restore                                                |   1   |
| **Favorites & Hide folders**           | Pinned favorite folders in root tree + per-folder hide list & toggleable hidden-file visibility                        |   1   |
| **Search (files & archives)**          | Fast async recursive search (filename, glob/regex, size, date, content, and inside archives)                           |  1–2  |
| **Root access**                        | Elevated operations via `pkexec` helper process for reading/editing protected system paths                             |   1   |
| **USB OTG**                            | Auto-detected removable drives & mounts (`/run/media`, `lsblk` / `udisks2`) with safe eject/unmount                    |   1   |
| **Default app handlers**               | Open with system app (`xdg-open`), inspect & reset MIME associations (`xdg-mime`)                                      |   1   |
| **Configurable buttons & shortcuts**   | Customizable center toolbar buttons & keyboard shortcut map persisted in config                                        | 1 & 3 |
| **Seamless Archives (ZIP/RAR/7z/TAR)** | Browse archives as virtual folders; read/write ZIP & TAR, read-only RAR/7z/APK/DEB/RPM/AppImage                        |   2   |
| **Fast Image viewer**                  | Fullscreen/modal viewer with zoom, pan, rotate, EXIF info, and prev/next folder slideshow                              |   2   |
| **Built-in Text viewer & editor**      | Syntax-highlighted viewer/editor with line numbers, find/replace, encoding support, and save                           |   2   |
| **Hex viewer**                         | Chunked virtualized hex + ASCII inspector for arbitrarily large files with offset jump & search                        |   2   |
| **SQLite database explorer**           | Expandable `.db`/`.sqlite` table tree with paginated table data & schema inspection (`rusqlite`)                       |   2   |
| **PDF viewer**                         | Built-in PDF reader (`pdfjs-dist`) with zoom, page thumbnails, and text search                                         |   2   |
| **Music & Video player**               | Folder playlist audio player (with persistent mini-player bar) + video player with `.srt`/`.vtt` subtitles             |   2   |
| **Thumbnails**                         | Async cached thumbnails for images, videos (`ffmpeg` if available), and PDFs                                           |   2   |
| **Disk Map**                           | Parallel Rust scanner (`jwalk`) + interactive zoomable treemap & size-sorted breakdown                                 |   3   |
| **Encrypted Vault**                    | Password-protected encrypted container (Argon2id + AES-256-GCM) with lock/unlock & auto-lock                           |   3   |
| **Application manager**                | Linux App Manager listing `.desktop` apps, Flatpaks, RPM/DEB packages & AppImages (launch, info, inspect, uninstall)   |   3   |
| **Git support**                        | Browse local/remote Git repositories, branches, commit log, and file trees (`git2`)                                    |   3   |
| **FTP / FTPS**                         | Saved server profiles with full VFS operations (`suppaftp`)                                                            |   4   |
| **SFTP & SSH Shell**                   | SFTP VFS (`russh`/`ssh2`) + built-in interactive SSH terminal (`xterm.js`)                                             |   4   |
| **LAN (SMB/Samba)**                    | LAN server discovery & SMB share browsing/transfer                                                                     |   4   |
| **DLNA / UPnP**                        | SSDP LAN discovery + read-only browsing/streaming from DLNA media servers                                              |   4   |
| **Cloud storage**                      | WebDAV + Google Drive, OneDrive, Dropbox, Box (native OAuth2 + optional `rclone` backend)                              |   4   |
| **WiFi / PC Web browser access**       | Embedded Rust (`axum`) LAN Web UI + QR code for browsing, uploading, downloading & streaming from any device on LAN    |   4   |
| **Direct sharing (AnyShare / Share)**  | LAN peer-to-peer transfer + desktop share/email/Bluetooth hooks                                                        |   4   |

---

## System Architecture

```mermaid
flowchart TB
    subgraph UI["Frontend — React + TypeScript + Tailwind (WebKitGTK / Tauri Webview)"]
        DP["Dual-Pane Tree Explorer\n(Left Pane | Center Action Bar | Right Pane)"]
        VW["Built-in Viewers\n(Image · Text · Hex · SQLite · PDF · Audio/Video)"]
        DM["Disk Map\n(Interactive Treemap)"]
        VT["Vault UI · App Manager · SSH Terminal (xterm.js)"]
        JB["Job Queue & Progress Drawer"]
    end

    subgraph IPC["Tauri v2 IPC (Commands + Streaming Events + Custom Asset Protocol)"]
        CMD["invoke() Commands & Event Channels"]
    end

    subgraph CORE["Backend — Rust (Tokio Async Runtime)"]
        VFS["Unified VFS Router\n(Trait: VfsProvider)"]
        JOBS["Background Job Manager\n(Copy/Move/Extract/Scan with Cancel & Progress)"]
        CFG["Config & Keyring Store\n(Favorites · Hidden · Shortcuts · Server Profiles)"]
        WEB["Embedded LAN Web Server\n(Axum HTTP + WebSocket)"]

        subgraph PROVIDERS["VFS Providers"]
            P1["LocalFS · Trash · Removable · Root (pkexec)"]
            P2["Archives (ZIP · TAR · 7z · RAR · APK/DEB/RPM)"]
            P3["VaultFS (AES-256-GCM + Argon2id)"]
            P4["GitFS · AppManagerFS"]
            P5["RemoteFS (SFTP · FTP/FTPS · SMB · WebDAV · DLNA · Cloud)"]
        end
    end

    DP & VW & DM & VT & JB <--> CMD
    CMD <--> VFS & JOBS & CFG & WEB
    VFS --> P1 & P2 & P3 & P4 & P5
    WEB --> VFS
```

### Core VFS Abstraction (`src-tauri/src/vfs/mod.rs`)

Every location in Linux Xplorar—whether a local folder, a ZIP file, an encrypted Vault, a Git repo, or an SFTP server—is addressed by a uniform URI (e.g. `file:///home/user`, `zip:///home/user/app.zip!/src`, `sftp://prod-server/var/log`, `vault:///docs`) and implements a single async Rust trait:

```rust
#[async_trait]
pub trait VfsProvider: Send + Sync {
    fn scheme(&self) -> &'static str;
    fn capabilities(&self) -> VfsCapabilities; // read, write, rename, mkdir, delete, stream

    async fn list_dir(&self, uri: &VfsUri) -> VfsResult<Vec<VfsEntry>>;
    async fn stat(&self, uri: &VfsUri) -> VfsResult<VfsEntry>;
    async fn read_range(&self, uri: &VfsUri, offset: u64, len: usize) -> VfsResult<Vec<u8>>;
    async fn open_read(&self, uri: &VfsUri) -> VfsResult<Box<dyn AsyncRead + Unpin + Send>>;
    async fn write_stream(&self, uri: &VfsUri, reader: Box<dyn AsyncRead + Unpin + Send>) -> VfsResult<()>;
    async fn create_dir(&self, uri: &VfsUri) -> VfsResult<()>;
    async fn rename(&self, from: &VfsUri, to: &VfsUri) -> VfsResult<()>;
    async fn delete(&self, uri: &VfsUri, permanent: bool) -> VfsResult<()>;
}
```

This design guarantees that copying from **SFTP → ZIP → Local** or **Cloud → Vault** works seamlessly through the same streaming transfer engine with real-time progress and cancellation.

---

## Proposed Project Structure

```text
linux-xplorar/
├── package.json
├── tsconfig.json
├── vite.config.ts
├── tailwind.config.ts
├── index.html
├── src/                                # React + TypeScript Frontend
│   ├── main.tsx
│   ├── App.tsx
│   ├── types/
│   │   ├── vfs.ts                      # VfsEntry, VfsUri, Capabilities, DriveInfo
│   │   ├── jobs.ts                     # JobProgress, FileOpRequest
│   │   └── config.ts                   # Shortcuts, ToolbarButtons, ServerProfiles
│   ├── store/
│   │   ├── usePaneStore.ts             # Zustand store for Left/Right tree states & selection
│   │   ├── useJobStore.ts              # Background transfer/scan queue
│   │   ├── useViewerStore.ts           # Active viewer modal & audio mini-player state
│   │   └── useConfigStore.ts           # Favorites, hidden folders, toolbar & shortcuts
│   ├── components/
│   │   ├── layout/
│   │   │   ├── DualPaneShell.tsx       # Left Pane | Center Action Bar | Right Pane
│   │   │   ├── CenterToolbar.tsx       # Configurable X-plore vertical action strip
│   │   │   ├── TopBar.tsx              # Breadcrumb, Quick Search, Root toggle, Web Server pill
│   │   │   └── StatusBar.tsx           # Selection summary, free space, active jobs
│   │   ├── pane/
│   │   │   ├── TreePane.tsx            # Virtualized collapsible tree view
│   │   │   ├── TreeRow.tsx             # Indent guides, icon/thumbnail, size/date, checkbox
│   │   │   ├── RootSection.tsx         # Favorites, Local, Drives, Vault, Network, Apps
│   │   │   └── ContextMenu.tsx         # Right-click & multi-select actions
│   │   ├── dialogs/
│   │   │   ├── BatchRenameDialog.tsx
│   │   │   ├── SearchDialog.tsx
│   │   │   ├── PropertiesDialog.tsx    # Permissions (chmod), MIME default handler reset
│   │   │   ├── ConnectionDialog.tsx    # FTP/SFTP/SMB/WebDAV/Cloud profiles
│   │   │   └── SettingsDialog.tsx      # Toolbar & shortcut customization
│   │   ├── viewers/                    # Phase 2
│   │   │   ├── ImageViewer.tsx
│   │   │   ├── TextEditor.tsx
│   │   │   ├── HexViewer.tsx
│   │   │   ├── SqliteViewer.tsx
│   │   │   ├── PdfViewer.tsx
│   │   │   └── MediaPlayer.tsx         # Audio/Video + Subtitles + Mini-player
│   │   └── tools/                      # Phase 3–4
│   │       ├── DiskMapView.tsx         # Interactive treemap + size list
│   │       ├── VaultView.tsx
│   │       ├── AppManagerView.tsx
│   │       ├── SshTerminalView.tsx     # xterm.js
│   │       └── WebServerPanel.tsx      # LAN URL + QR code + access toggle
└── src-tauri/                          # Rust Backend (Tauri v2)
    ├── Cargo.toml
    ├── tauri.conf.json
    └── src/
        ├── main.rs
        ├── lib.rs                      # Tauri builder, state, command registration
        ├── commands/                   # Thin Tauri IPC handlers
        │   ├── fs_cmds.rs
        │   ├── job_cmds.rs
        │   ├── viewer_cmds.rs          # Hex chunks, SQLite queries, thumbnails
        │   ├── tools_cmds.rs           # Disk Map, Vault, App Manager, Git
        │   └── net_cmds.rs             # Remote profiles, SSH PTY, LAN Web Server
        ├── vfs/
        │   ├── mod.rs                  # VfsProvider trait, VfsUri, VfsRouter
        │   ├── local.rs                # Local filesystem + Trash + xdg-open/mime
        │   ├── drives.rs               # Mounted & removable drives (lsblk / udisks2)
        │   ├── root_helper.rs          # pkexec elevated operations
        │   ├── archive.rs              # Phase 2: ZIP, TAR, 7z, RAR, APK/DEB/RPM
        │   ├── vault.rs                # Phase 3: AES-256-GCM + Argon2id encrypted VFS
        │   ├── git_vfs.rs              # Phase 3: git2 repo browser
        │   ├── ftp.rs                  # Phase 4: FTP/FTPS
        │   ├── sftp.rs                 # Phase 4: SFTP
        │   ├── smb.rs                  # Phase 4: LAN/SMB
        │   ├── webdav.rs               # Phase 4: WebDAV
        │   ├── dlna.rs                 # Phase 4: DLNA/UPnP discovery & browse
        │   └── cloud.rs                # Phase 4: Google Drive, OneDrive, Dropbox, Box
        ├── jobs/
        │   └── manager.rs              # Async copy/move/delete/search with progress events
        ├── services/
        │   ├── disk_map.rs             # Parallel directory size scanner (jwalk)
        │   ├── sqlite_reader.rs        # Read-only SQLite inspector (rusqlite)
        │   ├── thumbnails.rs           # Async thumbnail cache
        │   ├── app_manager.rs          # .desktop, Flatpak, RPM/DEB, AppImage manager
        │   ├── ssh_shell.rs            # Interactive SSH PTY bridge
        │   └── lan_server.rs           # Axum HTTP Web UI + LAN file sharing
        └── config/
            └── store.rs                # JSON config + Linux Secret Service keyring
```

---

## Detailed Phased Execution Plan

### Phase 1 — Core Dual-Pane Tree Explorer & File Operations

**Goal:** A fast, rock-solid X-plore-style dual-pane Linux file manager ready for daily use.

- #### [NEW] Project Scaffold (`package.json`, `vite.config.ts`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`)
  - Initialize Tauri v2 + React 19 + TypeScript + Tailwind CSS + Lucide icons + Zustand.
  - Configure Tauri capabilities, file/asset protocol, and window defaults (dark-first X-plore aesthetic with customizable theme).
- #### [NEW] Core VFS & Local Provider (`src-tauri/src/vfs/{mod.rs, local.rs, drives.rs, root_helper.rs}`)
  - Implement `VfsUri`, `VfsEntry`, `VfsProvider`, `VfsRouter`.
  - Implement `LocalFsProvider`: directory listing (sorted folders-first, by name/size/date/ext), stat, permissions, symlinks, create dir/file, rename, copy/move, Trash (`trash` crate) & permanent delete.
  - Implement `drives.rs`: detect root `/`, Home, `/run/media/$USER`, and external USB drives via `lsblk -J` / `/proc/mounts` with mount/unmount (`udisksctl`).
  - Implement `root_helper.rs`: optional elevated mode using `pkexec` for privileged copy/move/delete/chmod/read on system paths.
  - Implement MIME & default-app utilities (`xdg-open`, `xdg-mime query/default`) so users can open with system apps or clear/change default handlers.
- #### [NEW] Background Job Engine & Search (`src-tauri/src/jobs/manager.rs`)
  - Async Tokio job runner emitting `job:progress` events to the frontend (bytes copied, current file, speed, ETA, cancel token, conflict resolution: overwrite/skip/rename).
  - Fast recursive search (`walkdir`/`ignore`) supporting name glob/regex, size/date filters, and optional content grep.
  - Batch rename engine (regex/find-replace, numbering, case change, extension change, live preview).
- #### [NEW] Dual-Pane Tree UI (`src/components/layout/*`, `src/components/pane/*`, `src/components/dialogs/*`)
  - Authentic X-plore dual-pane layout: two independent collapsible **tree views** side-by-side (using `@tanstack/react-virtual` for 100k+ files at 60 FPS), active pane bright highlight / inactive pane subtly dimmed.
  - Always-available selection checkboxes on every row + clicking a parent folder's checkbox toggles all items inside it.
  - Center vertical **Action Bar** between panes with directional Copy/Move arrows (`→` / `←`), New Folder, Rename, Batch Rename, Delete, Search, Disk Map, Refresh, and Swap Panes.
  - Root tree sections: **Favorites**, **Home & Root**, **Removable Drives**, **Trash**, plus collapsible placeholders for Phase 2–4 sections.
  - Hide folders list (right-click → Hide folder; toggle "Show hidden" in toolbar).
  - Full keyboard navigation (`Tab` switch pane, `Space` select, `F5` copy, `F6` move, `F2` rename, `Del` trash, `Ctrl+F` search).

---

### Phase 2 — Virtual Archives & Built-in Viewers

**Goal:** Open archives like normal folders and inspect/play every common file type without leaving the app.

- #### [NEW] Archive VFS (`src-tauri/src/vfs/archive.rs`)
  - Register virtual URI schemes (`zip://`, `tar://`, `7z://`, `rar://`) and auto-enter `.zip`, `.apk`, `.jar`, `.tar`, `.tar.gz`, `.tar.xz`, `.7z`, `.rar`, `.deb`, `.rpm`, `.AppImage` directly in the tree view.
  - Full read/write support for ZIP (browse, extract, add, rename, delete inside archive) and read/pack for TAR; read-only browsing & extraction for 7z/RAR/DEB/RPM.
  - Extend recursive search to search inside archives when enabled.
- #### [NEW] Backend Viewer Services (`src-tauri/src/services/{sqlite_reader.rs, thumbnails.rs}`, `src-tauri/src/commands/viewer_cmds.rs`)
  - `read_file_chunk(uri, offset, len)` for zero-copy Hex viewer streaming on multi-GB files.
  - `sqlite_reader.rs` using `rusqlite` (read-only): list tables, schemas, row counts, and paginated rows.
  - `thumbnails.rs`: async disk-cached thumbnails (`image` crate + optional `ffmpegthumbnailer`/`ffmpeg` for videos).
- #### [NEW] Built-in Viewers UI (`src/components/viewers/*`)
  - **ImageViewer:** Zoom (wheel/buttons), pan, rotate, fit-to-screen, keyboard/swipe prev-next across all images in the current folder.
  - **TextEditor:** CodeMirror 6 with syntax highlighting, line numbers, word wrap, find/replace, and save back to any writable VFS.
  - **HexViewer:** Virtualized 16-byte-per-row hex + ASCII table, go-to-offset, hex/text search.
  - **SqliteViewer:** Expandable table sidebar + sortable/paginated data grid + schema view.
  - **PdfViewer:** `pdfjs-dist` canvas renderer with zoom, page jump, and sidebar thumbnails.
  - **MediaPlayer:** Folder-aware music player with persistent bottom mini-player + video player supporting `.srt`/`.vtt` external subtitle loading.

---

### Phase 3 — Disk Map, Encrypted Vault, Linux App Manager & Power Tools

**Goal:** Deliver X-plore's flagship power-user utilities tailored to Linux.

- #### [NEW] Disk Map (`src-tauri/src/services/disk_map.rs`, `src/components/tools/DiskMapView.tsx`)
  - Multi-threaded Rust scanner (`jwalk` + `rayon`) streaming progress and returning a hierarchical size tree.
  - Interactive squarified **Treemap** visualization + sorted size breakdown list; click to drill down, right-click to open in pane or delete space hogs.
- #### [NEW] Encrypted Vault (`src-tauri/src/vfs/vault.rs`, `src/components/tools/VaultView.tsx`)
  - Argon2id key derivation + AES-256-GCM authenticated per-file encryption + encrypted metadata index stored in `~/.local/share/linux-xplorar/vault`.
  - Exposed as a normal `vault://` VFS node once unlocked—drag/copy files in and out seamlessly, with manual lock and idle auto-lock timer.
- #### [NEW] Linux App Manager (`src-tauri/src/services/app_manager.rs`, `src/components/tools/AppManagerView.tsx`)
  - Unified view of installed Linux applications:
    - Desktop apps (`~/.local/share/applications`, `/usr/share/applications` `.desktop` files)
    - Flatpak apps (`flatpak list --app`)
    - Native packages (`rpm -qa` / `dpkg-query`) & discovered `.AppImage` files
  - Actions: Launch, View Info/Desktop Entry, Open Install Folder / Inspect Archive, Uninstall (with confirmation).
- #### [NEW] Git Explorer (`src-tauri/src/vfs/git_vfs.rs`)
  - Browse local and remote Git repositories as VFS trees, switch branches/tags, and view commit history via `git2`.
- #### [NEW] Toolbar & Shortcut Customizer (`src/components/dialogs/SettingsDialog.tsx`)
  - Reorder/show/hide buttons on the center action bar and rebind keyboard shortcuts.

---

### Phase 4 — Network VFS, SSH Shell, LAN Web Server & Cloud Storage

**Goal:** Complete connectivity across LAN, remote servers, cloud storage, and mobile/PC web browsers.

- #### [NEW] Remote VFS Providers (`src-tauri/src/vfs/{ftp.rs, sftp.rs, smb.rs, webdav.rs, dlna.rs, cloud.rs}`)
  - **FTP / FTPS:** `suppaftp` with TLS support and saved profiles (passwords stored securely in Linux Secret Service via `keyring` crate, or prompt-on-demand).
  - **SFTP:** `russh` / `ssh2` supporting password & SSH key (`~/.ssh/id_*`) auth.
  - **LAN / SMB:** Samba share discovery + browse/copy/move/delete (`pavao` / `libsmbclient` or `smbclient` fallback).
  - **WebDAV:** `reqwest` WebDAV client (works with Nextcloud, ownCloud, Box WebDAV, etc.).
  - **DLNA / UPnP:** SSDP multicast discovery + ContentDirectory SOAP browsing & media streaming.
  - **Cloud Storage:** Google Drive, OneDrive, Dropbox, Box via OAuth2 loopback flow (plus optional `rclone` integration for effortless multi-cloud support).
- #### [NEW] Built-in SSH Terminal (`src-tauri/src/services/ssh_shell.rs`, `src/components/tools/SshTerminalView.tsx`)
  - Interactive SSH shell session over `russh` bridged via Tauri events to `xterm.js` with resize (`SIGWINCH`), copy/paste, and multiple tabs.
- #### [NEW] LAN Web Server & WiFi File Sharing (`src-tauri/src/services/lan_server.rs`, `src/components/tools/WebServerPanel.tsx`)
  - Toggleable embedded `axum` HTTP server (default port `8080`, optional PIN/Basic Auth) displaying local IP + QR code.
  - Serves a lightweight responsive web UI allowing any phone or PC on the LAN to browse shared folders, upload/download files, and stream media directly in their browser.
  - LAN peer discovery (mDNS) for direct Xplorar-to-Xplorar sharing (AnyShare equivalent).

---

## Verification Plan

### Automated Tests

1. **Rust Backend Unit & Integration Tests** (`cd src-tauri && cargo test`):
   - Phase 1: `LocalFsProvider` CRUD, symlink handling, batch rename patterns, search filters, job cancellation.
   - Phase 2: ZIP read/write/delete round-trip, TAR/7z read, Hex range reads, `sqlite_reader` table/row pagination.
   - Phase 3: Disk Map size aggregation accuracy, Vault encrypt/decrypt/wrong-password rejection, `.desktop` parser.
   - Phase 4: WebDAV/FTP mock server tests, Axum LAN Web Server HTTP endpoint & auth tests.
2. **Frontend Typechecking & Unit Tests** (`npm run build && npx tsc --noEmit && npm test`):
   - Zustand dual-pane tree state, multi-selection parent/child checkbox propagation, batch rename preview logic.

### Manual Verification (End-to-End per Phase)

- **Phase 1:** Launch `npm run tauri dev` on Fedora 42; verify dual-pane tree expansion, active/inactive pane highlighting, checkbox multi-select, pane-to-pane Copy/Move with progress bar, Trash & restore, Batch Rename, Search, Favorites, Hide folder, Removable drive listing, and Root mode via `pkexec`.
- **Phase 2:** Double-click `.zip`, `.tar.gz`, `.7z` files to browse inline as folders; copy a file into and out of a `.zip`; open an image (zoom + next/prev), text file (edit + save), large binary in Hex viewer, `.db` file in SQLite viewer, `.pdf` in PDF viewer, and audio/video with `.srt` subtitles.
- **Phase 3:** Run Disk Map on `~` and drill into largest folders; create/unlock/lock Vault and verify files on disk are encrypted; inspect Flatpak/`.desktop` apps in App Manager; browse a local Git repo.
- **Phase 4:** Connect to a local SFTP/SSH server (browse files + run commands in SSH terminal), start the LAN Web Server and open the displayed URL from a browser to upload/download a file, and test WebDAV/SMB/Cloud connections.
