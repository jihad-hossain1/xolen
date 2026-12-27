<p align="center">
  <img src="./xolen-logo.svg" alt="XOLEN Logo" width="96" />
</p>

# XOLEN

A fast, **X-plore-inspired dual-pane file manager for Linux**, built with **Tauri v2 (Rust + React 19 + TypeScript + Tailwind CSS v4)**.

---

## Complete Feature List

### 1. Dual-Pane & Single-Pane Tree Explorer
- **Side-by-Side Collapsible Tree Views:** Virtualized directory trees (`@tanstack/react-virtual`) with active-pane highlight, dimmed inactive pane, and pane root navigation.
- **Two-Panel On/Off Toggle:** Switch seamlessly between **Dual-Pane** and **Single-Pane** modes via **Settings**, the **Top Bar** button, or **`Ctrl+\`**. Single-pane keeps the active pane full-width, preserves the hidden pane's state in memory, and adapts the right-docked toolbar to clipboard **Copy / Cut / Paste**.
- **Always-Available Multi-Selection:** Checkboxes on every row; toggling a folder's checkbox selects or deselects all loaded children.
- **Root Locations Strip:** Quick access to **Favorites**, mounted disks & removable **USB drives** (`lsblk` + safe `udisksctl` unmount), and **FreeDesktop Trash** (browse, restore, permanently purge).
- **Windows 11-Style View & Sort Menus:** Switch between **Extra large / Large / Medium / Small icons**, **List**, **Details** (virtualized tree), **Tiles**, and **Content** views; **Group by** (`None`, `Name`, `Date modified`, `Type`, `Size`); and **Show** toggles (`Compact view`, `Item check boxes`, `File name extensions`, `Hidden items`) — all persisted in `config.json`.
- **Sorting & Filtering:** Sort folders-first by **Name**, **Size**, **Modified Date**, or **Type** (Asc/Desc), toggle hidden files (`Ctrl+H`), and hide/unhide specific files or folders.
- **Root Mode (Session `sudo`):** Optional elevated toggle that prompts for your password **once per app session** (held only in Rust backend memory, never written to disk, cleared when toggled off or when the app exits) for privileged copy, move, delete, mkdir, and `chmod` operations. Also auto-prompts to unlock & retry when a normal operation hits Permission Denied.
- **Clean Error & Toast Notifications:** Auto-dismissing bottom notifications (4.5s) with manual **`×`** close button; inline pane error banner appears only when a pane root itself fails to load (with dismiss button).

### 2. Right-Click Context Menu & File Operations
- **Open & Play:** Open files/folders, **Set as Pane Root**, **Play** audio (folder playlist in mini-player) or video (or folders containing audio).
- **Open with ▸ Submenu:** Choose any built-in viewer (**Markdown Preview**, **Text Editor**, **Hex Viewer**, **Image Viewer**, **PDF Viewer**, **SQLite Explorer**), **System Default App** (`xdg-open`), or matching installed Linux `.desktop` apps queried by MIME type.
- **Transfer & Organize:** **Copy** / **Move** (pane-to-pane in dual-pane or clipboard in single-pane), **Copy to Clipboard** (internal paste buffer + OS clipboard text), **Duplicate** (`name (1).ext` in-place), **Paste Here**, **Rename**, and **Batch Rename**.
- **Create & Archive:** **New Folder**, **New Text File (any extension)** with optional immediate open in Text Editor, **Create ZIP**, and **Extract to Other Pane**.
- **Mark ▸ Submenu:** Mark/Unmark item, **Mark All in Folder**, **Invert Marks**, and **Unmark All**.
- **Hide / Unhide & Favorites:** Hide or unhide both individual files and folders; pin/unpin favorite folders.
- **Inspect & Share:** **Show Details** (Properties, Unix `chmod`, MIME default handler inspection & reset, and **Copy Full Path** button), **Copy Path**, **Disk Map** (targeted to clicked folder), **Share via LAN (QR)**, and **Delete (Move to Trash)**.
- **Background Job Engine:** Async chunked Copy/Move transfers with expandable progress drawer, item/byte progress bar, conflict strategy (`rename`/`overwrite`/`skip`), and live cancellation.
- **Batch Rename:** Live preview with find/replace, regex, case sensitivity, prefix/suffix, padded counter, case transform (`lowercase`, `UPPERCASE`, `Title Case`), extension override, and conflict detection (two-phase safe rename).
- **Advanced Recursive Search:** Three modes (**Find Files**, two-stage hash **Duplicates**, and **Empty Files**); editable multi-scope root (active pane, other pane, **both panes**, favorites, drives); filename glob/regex, **content search & content regex** with line numbers and highlighted snippets, case sensitivity, hidden files, and **inside archives**. Collapsible **Advanced Filters** add entry type, extensions & category chips, size range (`B`/`KB`/`MB`/`GB`), modified date range, exclude folders/globs, and max depth. Streams results live via Tauri events with a **Stop** button, sort/quick-filter toolbar, per-result actions (Jump, Preview, Reveal in other pane, Copy path), **multi-select bulk actions** (Copy/Move, Batch Rename, Trash, Copy paths), and persistent **Search History & Saved Filter Presets** (20 each).

### 3. Virtual Archive Support
- **Inline Tree Browsing:** Expand **ZIP**, **APK**, **JAR**, **EPUB**, **TAR**, **TAR.GZ / TGZ**, **7z**, and **RAR** *(via `unrar` CLI)* archives directly as virtual folders via the `archive://` VFS scheme. *(Non-browsable formats like standalone `.sql.gz` open cleanly with the system app.)*
- **Pack, Encrypt & Extract:** Compress selected items to **ZIP** (native **AES-256** password encryption + Store/Fast/Normal/Best compression) or **RAR** (via `rar` CLI with `-hp` header+data encryption), extract password-protected ZIP/RAR/7z archives (auto-prompts for password), delete entries inside `.zip` archives, and configure all defaults in **Settings → Archives**.

### 4. Built-in Viewers & Media Players
- **Markdown Previewer (`.md`, `.markdown`, `.mdx`):** Defaults to rendered **Preview** with **Preview / Split / Edit** mode toggle and `Ctrl+S` save. Features **GFM** (tables, task lists, strikethrough, blockquotes, autolinks), syntax-highlighted fenced code blocks with language badges & 1-click **Copy** button, collapsible **Table of Contents (Outline)** sidebar, clickable relative `.md` links & local images, word count / reading time, **Copy MD**, **Export HTML**, and clean **Print** styling.
- **Image Viewer:** Zoom, rotate 90°, fit/reset, and prev/next slideshow across folder images (including images inside archives).
- **Text / Code Editor:** Edit and save (`Ctrl+S`), word wrap toggle, and Find / Replace All (automatically read-only inside archives or on read-only/truncated files).
- **Hex Viewer:** Chunked 16-byte-per-row Hex + ASCII inspector for large files with hex/decimal offset jump.
- **SQLite Explorer (`.db`, `.sqlite`, `.sqlite3`, `.db3`):** Read-only table/view sidebar with row counts, DDL schema viewer, and paginated row grid.
- **PDF Viewer (`.pdf`):** Powered by `pdfjs-dist` with zoom controls and page navigation.
- **Video Player:** HTML5 playback with auto-matched sibling `.srt` / `.vtt` subtitle loading (automatic SRT → WebVTT conversion).
- **Audio Mini-Player:** Persistent bottom music bar with folder playlist queue, play/pause, prev/next, and seek bar.
- **Thumbnail Cache:** Disk-cached JPEG thumbnail generator (`~/.cache/xolen/thumbnails`).

### 5. Power Tools & Dedicated Workspace Pages
- **Workspace Tab Bar & Dedicated Tool Pages:** Every TopBar tool (**Search**, **Disk Map**, **Vault**, **Apps**, **Git**, **SSH**, **LAN Server**, **Settings**) opens as its own dedicated full-area page below the TopBar instead of a modal dialog. An auto-hiding **Workspace Tab Bar** (`Files` + open tool tabs with close `×` buttons) lets you switch freely between the file explorer and open tools while keeping every open tool's state alive in memory. Clicking an active TopBar tool button toggles back to **Files**.
- **Disk Map:** Parallel Rust scanner (`rayon`) with interactive proportional treemap blocks, sorted size breakdown list, folder drill-down, open-in-pane (switches to **Files** while keeping your scan open), Move to Trash, **multi-tab scans** (notifies via toast when a background scan finishes), plus desktop-only **Dev & Cache Cleaner** (`node_modules`, Rust `target`, Gradle/Android, Python, and browser/OS caches — Trash by default with optional permanent delete confirmation) and **Docker / Podman** image inspection, safe removal, and dangling-image pruning (Windows & Linux only; excluded on Android).
- **Encrypted Vault:** Master-password-protected container using **Argon2id** key derivation + **AES-256-GCM** authenticated encryption for both file blobs and encrypted filename index (`~/.local/share/xolen/vault/`). Encrypt selected files, decrypt back to active pane, lock/unlock, or delete.
- **Cross-Platform Application Manager:** Filter, launch, reveal install locations, and safely remove apps (always gated by a **Confirm Application Removal** dialog) across **Linux** (`.desktop`, **Flatpak / Flathub**, `.deb`, `.rpm`, and portable **AppImage**), **Windows** (`.exe` & `.msi` installed programs), and **Android** (installed `.apk` packages).
- **Git Repository Explorer:** Inspect branches, working-tree status, commit history, and syntax-highlighted **Markdown commit diff previews** (with **Preview / Raw** toggle and Copy) for any local Git repository — includes a built-in directory picker and **multi-tab repository support**.

### 6. SSH & LAN Web Server
- **Built-in SSH Shell:** Clicking **SSH** in the TopBar opens a dropdown with **Quick Connect** (opens the compact **SSH Quick-Launch dialog** with single-line `user@host[:port]` Quick Connect, searchable saved hosts with instant Connect / SFTP / External Terminal actions, open workspace switcher, Local Shell, and **Open Full SSH Workspace**) and **Open SSH Workspace** (directly opens or focuses the dedicated full-area SSH workspace page), backed by an interactive PTY SSH workspace with saved hosts, groups, a full **Keychain manager** (card grid/list view with collapsible inspector drawer, drag-and-drop & file-picker import, built-in `ED25519` / `ECDSA P-256` / `RSA` / desktop `ED25519-SK` key generation, encrypted key passphrase detection & authentication, OpenSSH certificate inspection, FIDO2 handles, `0600` managed key storage, public key copy/export/`ssh-copy-id`, 1-click **Deploy to Host**, and `~/.ssh` auto-discovery), snippets, SFTP transfer tab, split panes, live terminal themes, **offline-first JSON Export/Import (with Host IP duplicate detection)** & **optional Cloud Sync via external APIs + SWR** (`login`, `register`, `forgot-password`, `me` session, `configs` prefetch/sync), **Smart Tab keyword & most-used command suggestions** (ranked by usage frequency, saved snippets, and built-in Linux/Docker/Git commands with automatic pass-through to remote bash/zsh for file paths), plus an **Android-only full-viewport mobile terminal dock** (compact session pill bar, customizable scrollable quick-key strip, sticky `Ctrl`/`Alt` modifiers, full 2-column extended keyboard with `tmux` macros & `F1–F12`, Snippets/History tabs, font size & font family picker, and touch-drag cursor mode).
- **Embedded LAN Web File Server (WiFi / PC Browser Access):** Run up to **8 concurrent independent Axum** HTTP servers in tabs — each with its own shared folder, port, bind IP/interface (with one-click **Your IP** copy), optional **PIN auth**, **Dedicated Client IP & CIDR Allowlist** (hot-reloadable live, strict TCP peer verification, auto-disables mDNS when restricted, public-IP warning), distinct `.local` mDNS hostnames, live **Connections & Blocked Attempts** monitor with one-click Allow/Revoke, **Recent Uploads**, optional **Linux OS Firewall Helper** (`ufw`/`firewalld`/`nftables` preview + `pkexec` apply/remove), and a live **QR code**. Saved tabs and IP history (with custom labels) persist across launches (PINs are never stored). The served browser UI includes path-traversal protection, **ETag (`304`) smart auto-refresh** (`Off`/`2s`/`3s`/`5s`), **multi-file/folder selection**, and streaming **ZIP downloads**.

### 7. Themes, Icon Styles & Customization
- **22 Built-in Themes (System Auto + 14 Dark + 7 Light):**
  - **System (Auto)** *(default)* — tracks your OS Light/Dark theme live (`Paper Light` ↔ `Obsidian Dark`)
  - **Dark Presets:** Obsidian Dark · XOLEN Classic · Nord · Dracula · Catppuccin Mocha · Tokyo Night · Gruvbox Dark · One Dark Pro · Rosé Pine · Monokai Pro · Everforest Dark · Kanagawa Wave · Solarized Dark · GitHub Dark
  - **Light Presets:** Paper Light · Solarized Light · Catppuccin Latte · Gruvbox Light · Rosé Pine Dawn · GitHub Light · Nord Snow Storm
  - Switch via **Settings → Appearance** (with **All / Dark / Light** filter pills & swatch cards) or the scrollable **Palette** dropdown in the **Top Bar**.
- **6 Directory & File Icon Styles:** Choose from **Classic Outline**, **Filled Solid**, **Vibrant Flat**, **macOS Layered**, **Neon Cyber**, and **Minimal Monochrome** in **Settings → Appearance** (with live 5-icon previews); applies immediately across file panes, SFTP, Disk Map, Search, Archive Extractor, and Folder Picker.
- **Configurable Center Action Bar:** Show/hide individual toolbar buttons in Settings.
- **Persistence:** App settings stored in `~/.config/xolen/config.json` (plus `localStorage` theme cache for flash-free startup).

### 8. Auto-Updater, Self-Reinstall & Optional Install Stats
- **GitHub Releases Manifest & Fallback:** Checks `latest.json` (with **SHA-256** checksums and optional signatures, generated by `.github/scripts/update-release-manifest.py`) and falls back to the GitHub Releases API when needed.
- **One-Click Self-Update / Reinstall:** Supports **Linux** (`AppImage` atomic swap & relaunch, `DEB`/`RPM` via `pkexec`), **Windows** (installed `.exe /S` / `.msi /passive`, portable `.zip` swap-and-relaunch script), and **Android** (verified APK download handed to `window.XolenAndroid.installApk`).
- **Compact Banner & Settings Controls:** Dismissible update banner with release notes toggle, download progress bar, **Later** (24h snooze), and **Skip version**, plus **Settings → About → Updates & Self-Reinstall** (manual check, reinstall, 12h auto-check [ON], auto-download [OFF], and opt-out anonymous stats [ON]).
- **Opt-Out Anonymous Install Ping:** When `VITE_UPDATE_PING_URL` is configured, sends only a random UUID v4 `install_id`, version, OS, arch, package kind, and event (`check`/`updated`) — no personal data, hostnames, or file paths. Backend contract documented in [`docs/UPDATE_PING_API.md`](./docs/UPDATE_PING_API.md).

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Tab` | Switch active pane (Dual-Pane mode) |
| `Ctrl+\` | Toggle Two-Panel / Single-Pane view |
| `F5` | Copy selected to other pane |
| `F6` | Move selected to other pane |
| `F7` | New folder |
| `F2` | Rename focused item |
| `Ctrl+A` | Select all visible items in active pane |
| `Escape` | Unselect all items (clear selection) |
| `Ctrl+I` | Invert selection in active pane |
| `↑ / ↓ / ← / →` · `Home / End` | Move focus & select item (column/row-aware in Grid views) |
| `Shift + Arrows / Home / End` | Extend or shrink contiguous range selection |
| `Ctrl + Arrows` + `Space` / `Ctrl+Space` | Move focus without clearing selection & toggle focused item |
| `Ctrl+Click` / `Shift+Click` | Toggle individual item / select contiguous range |
| `Click & Drag` (`Ctrl/Shift+Drag`) | Rubber-band marquee multi-select with edge auto-scroll (additive with `Ctrl`/`Shift`) |
| `Ctrl+R` | Fresh refresh both panes (clears selection & reloads directories) |
| `Delete` / `Shift+Delete` | Move to Trash / Delete permanently |
| `Ctrl+F` | Open recursive Search |
| `Ctrl+H` | Toggle hidden files & folders |
| `Ctrl+C` / `Ctrl+X` / `Ctrl+V` | Copy / Cut / Paste clipboard |
| `Ctrl++` (`=`) / `Ctrl+-` / `Ctrl+0` · `Ctrl+Scroll` | Interface zoom in/out (`50%–200%`, `10%` steps) & reset (zooms content inside Image Viewer, PDF Viewer & Terminal) |
| `Ctrl+S` | Save (Text Editor & Markdown Edit/Split) |
| `Esc` | Close active viewer or context menu |

---

## Architecture

```text
xolen/
├── crates/xolen-core/    # Headless Rust library (VFS, jobs, archives, vault, disk map, LAN server, remote)
├── src-tauri/              # Tauri v2 IPC shell (63 registered commands) & Linux bundler config
└── src/                    # React 19 + TypeScript + Tailwind CSS v4 frontend
    ├── components/
    │   ├── layout/         # TopBar, CenterToolbar, JobDrawer
    │   ├── pane/           # TreePane, ContextMenu
    │   ├── viewers/        # Markdown, Image, Text, Hex, SQLite, PDF, Video, AudioMiniPlayer
    │   ├── tools/          # DiskMap, Vault, AppManager, GitExplorer, SSH, WebServer
    │   └── dialogs/        # Settings, Properties, Search, BatchRename, Prompt
    ├── lib/                # IPC wrappers, themes, markdown & formatting utilities
    └── store/              # Zustand state stores (useXolenStore, useViewerStore)
```

---

## Prerequisites & Platform Setups

Full platform-specific setup guides, dev launchers, and release build scripts live under [`setups/`](./setups/README.md):
- **Linux Desktop:** [`setups/linux/`](./setups/linux/README.md) (`setup.sh`, `dev.sh`, `build.sh` — auto-supports Fedora, Ubuntu/Debian, Arch)
- **Windows Desktop (x64):** [`setups/windows/`](./setups/windows/README.md) (`setup.ps1`, `dev.ps1`, `build.ps1`, plus `setup-linux-cross.sh` & `build-from-linux.sh`)
- **Android (arm64):** [`setups/android/`](./setups/android/README.md) (`setup.sh` / `setup.ps1`, `dev.sh` / `dev.ps1`, `build-apk.sh` / `build-apk.ps1`)

Quick Linux (Fedora) system prerequisites:

```bash
sudo dnf install -y \
  webkit2gtk4.1-devel \
  gtk3-devel \
  librsvg2-devel \
  libsoup3-devel \
  javascriptcoregtk4.1-devel \
  libappindicator-gtk3-devel
```

*(On Ubuntu/Debian: `libwebkit2gtk-4.1-dev libappindicator3-dev librsvg2-dev patchelf rpm libssl-dev`.)*

---

## Development, Testing & Release

```bash
# Install frontend dependencies
npm install

# Run Rust core unit & integration tests
cargo test -p xolen-core

# Run frontend typecheck, build & unit tests
npm run build
npm test

# Launch the desktop app in dev mode
npm run tauri dev

# Build release Linux bundles (AppImage / RPM / DEB)
npm run tauri build
```

### Manual GitHub Actions Release (Linux)

Linux releases live in a **manual-only** workflow (`.github/workflows/release-linux.yml`), while `.github/workflows/ci.yml` runs automated tests on pushes and PRs to `main`:
1. Open **Actions → Release Linux App (Manual) → Run workflow**.
2. Optionally enter a `tag` (e.g. `v0.2.0`), or leave blank to use `v<package.json version>` if unused or auto-increment the latest patch version (`vX.Y.Z+1`) without extra commits on `main`.
3. Runs `verify` (`cargo test -p xolen-core`, `npm run build`, `npm test`), builds `.AppImage`, `.deb`, and `.rpm` via `setups/linux/build.sh` on `ubuntu-22.04`, and publishes/updates the GitHub Release.

### Manual Android Release APK Workflow

Android builds live in a separate **manual-only** workflow (`.github/workflows/release-android.yml`):
1. Open **Actions → Release Android APK (Manual) → Run workflow**.
2. Optionally enter a release tag (leave blank to attach to the latest `v*` release tag, or `v<package.json version>` if none exists).
3. Builds an **optimized release** ARM64 `.apk` (`aarch64-linux-android` with `[profile.release]` `opt-level = "z"`, `lto = "thin"`, `strip = true`, `panic = "abort"`, plus R8 optimization and storage/LAN permissions configured by `.github/scripts/configure-android.py`), aligns & verifies it with `zipalign`/`apksigner`, and attaches it to that GitHub Release.
   - **Signed release APK:** add `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` under **Settings → Secrets and variables → Actions** to output `...-android-arm64.apk`.
   - **Zero-setup fallback:** when those secrets are not set, the workflow still builds the optimized **release** APK and signs it with a fallback debug keystore (`...-android-arm64-devsigned.apk`) so it stays small and sideloadable. (Note: switching from a fallback debug key to a permanent release keystore later requires uninstalling the old APK once before installing the newly signed one.)

### Manual & Local Windows x64 Release Builds

Windows x64 (`x86_64-pc-windows-msvc`) builds are available both via a **manual-only** GitHub Actions workflow (`.github/workflows/release-windows.yml`) and locally:

1. **GitHub Actions (Manual):**
   - Open **Actions → Release Windows App (Manual) → Run workflow**.
   - Optionally enter a release tag (defaults to the latest `v*` tag, or `v<package.json version>` if none exists).
   - Runs tests, builds via `setups/windows/build.ps1` on `windows-latest`, and attaches `xolen-v<version>-windows-x64.msi` (offline MSI), `xolen-v<version>-windows-x64-setup.exe` (offline NSIS `.exe`), and `xolen-v<version>-windows-x64-portable.zip` (slim portable ZIP) to that GitHub Release.
2. **Local Build on Windows (PowerShell):**
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File setups/windows/setup.ps1
   npm run build:windows
   ```
3. **Local Cross-Compile from Linux (`cargo-xwin` + `makensis`):**
   ```bash
   bash setups/windows/setup-linux-cross.sh
   npm run build:windows:linux                               # default: light installer + portable zip
   bash setups/windows/build-from-linux.sh --portable-only   # slim portable zip (~5 MB)
   bash setups/windows/build-from-linux.sh --light-version   # light NSIS installer (~5–6 MB, online WebView2)
   bash setups/windows/build-from-linux.sh --offline-only    # offline NSIS installer (~290 MB, bundled WebView2)
   bash setups/windows/build-from-linux.sh --all             # all 3 artifacts (compiles xolen.exe once)
   ```
   Both local scripts output artifacts into `dist-windows/`.

> **Windows feature note:** Core file browsing, drives (`A:\`–`Z:\`), Recycle Bin (`trash`), archives, viewers, Disk Map, Encrypted Vault, Git, SSH, and LAN Web Server work natively on Windows. Linux-only features (`pkexec` Root mode, Unix `chmod`, `udisksctl` unmount, Flatpak/`.desktop` App Manager) are automatically hidden or disabled on Windows.

To cut a specific minor/major release manually, bump `version` in `package.json`, `Cargo.toml`, and `src-tauri/tauri.conf.json`, commit to `main`, and run **Actions → Release Linux App (Manual)** (optionally specifying `tag`, e.g. `v0.2.0`), then run the manual **Android**, **iOS**, and **Windows** release workflows to attach their artifacts to that release.

> **Android & iOS feature note:** Core file browsing, built-in **SSH Workspace & SFTP** (`russh` / `russh-sftp`) with the mobile terminal dock, archives, viewers (Markdown/Text/Hex/Image/PDF/SQLite/Video/Audio), Disk Map, Encrypted Vault, and the LAN Web Server work on both **Android** and **iOS** with single-tap navigation and long-press context menus. On iOS, XOLEN browses its App Documents directory (exposed in iOS **Files.app** via `UIFileSharingEnabled`) and builds via `.github/workflows/release-ios.yml` (`macos-latest`) or `setups/ios/`. Desktop-only features (`pkexec` Root mode, FreeDesktop Trash, `lsblk`/`udisksctl`, Flatpak/`.desktop` App Manager, local PTY shell, `git`) are automatically hidden on mobile.

---

## License

MIT — see [LICENSE](./LICENSE).
