# Linux Xplorar

A fast, **X-plore-inspired dual-pane file manager for Linux**, built with **Tauri v2 (Rust + React + TypeScript + Tailwind CSS)**.

## Features

- **Dual-Pane Tree Explorer:** Side-by-side collapsible folder trees, active/inactive pane focus, always-available checkboxes (folder checkbox toggles children), center action toolbar, favorites, hidden folders, FreeDesktop Trash, removable USB drive detection/unmount, and `pkexec` Root mode.
- **File Operations & Tools:** Async chunked Copy/Move job queue with progress & cancel, Batch Rename (find/replace, regex, counter, case, extension), recursive file & content search (including inside archives), Unix permissions (`chmod`), and MIME default-app handler inspection/reset.
- **Virtual Archives:** Browse ZIP, APK, JAR, TAR, TAR.GZ, and 7z archives inline as folders; pack selected items to ZIP; extract to the opposite pane.
- **Built-in Viewers:** Fast Image Viewer (zoom/rotate/slideshow), Text/Code Editor (find/replace, save), chunked Hex Viewer, read-only SQLite `.db` Explorer, PDF Viewer (`pdfjs-dist`), Video Player with automatic `.srt`/`.vtt` subtitles, and persistent Audio Mini-Player.
- **Power Tools:** Parallel **Disk Map** treemap analyzer, **Encrypted Vault** (Argon2id + AES-256-GCM), **Linux App Manager** (`.desktop`, Flatpak, AppImage), **Git Repository Explorer**, and customizable toolbar settings.
- **Network, SSH & LAN Web Server:** WebDAV, FTP, SFTP, LAN/SMB, DLNA/UPnP discovery, Cloud Storage (`rclone`), built-in **SSH Shell**, and an embedded **Axum LAN Web File Server** with PIN protection and QR code for phone/PC browser access.

## Prerequisites (Fedora 42)

```bash
sudo dnf install -y \
  webkit2gtk4.1-devel \
  gtk3-devel \
  librsvg2-devel \
  libsoup3-devel \
  javascriptcoregtk4.1-devel \
  libappindicator-gtk3-devel
```

## Development & Testing

```bash
# Install frontend dependencies
npm install

# Run Rust core unit & integration tests
cargo test -p xplorar-core

# Run frontend typecheck, build & unit tests
npm run build
npm test

# Launch the desktop app in dev mode
npm run tauri dev

# Build release Linux bundles (AppImage / RPM / DEB)
npm run tauri build
```

```bash
git push origin main
git tag v0.1.0
git push origin v0.1.0
```

## Connecting Google Drive & Cloud Storage

Linux Xplorar integrates with `rclone` to browse and download from **Google Drive**, **OneDrive**, **Dropbox**, **Box**, and 40+ other cloud providers without manually managing OAuth client secrets.

### 1. Install `rclone`

```bash
# Fedora
sudo dnf install -y rclone

# Ubuntu / Debian
sudo apt install -y rclone

# Arch Linux
sudo pacman -S rclone
```

### 2. Authorize Google Drive (one-time browser sign-in)

```bash
rclone config create gdrive drive
```

This opens your browser to authorize access to your Google account and saves the remote as `gdrive`. Verify it works with:

```bash
rclone lsd gdrive:
```

*(For other providers, run `rclone config create onedrive onedrive` or `rclone config create dropbox dropbox`.)*

### 3. Browse in Linux Xplorar

1. Click **Net** in the top toolbar to open **Network & Cloud Storage**.
2. Your configured remote (**`gdrive:`**) appears automatically in the left sidebar under **Detected Cloud (rclone)** — click it to browse folders and download files directly into your active pane.
3. Optionally, save a named profile via **+ Add Server**:
   - **Profile name:** `Google Drive`
   - **Protocol:** `Cloud (rclone: GDrive/OneDrive/Dropbox)`
   - **Host:** `gdrive` *(the rclone remote name)*
   - **Port / Username / Password:** leave blank
   - **Base path:** `/`

## License

MIT — see [LICENSE](./LICENSE).
