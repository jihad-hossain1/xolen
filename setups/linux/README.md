# Linux Desktop — Setup, Dev & Build Guide

Build and run **Linux Xplorar** natively on Linux (Fedora, Ubuntu/Debian, Arch).

## Scripts in This Directory

| Script | Purpose |
| :--- | :--- |
| [`setup.sh`](./setup.sh) | Installs OS Tauri v2 dependencies (`dnf`/`apt`/`pacman`), Rust toolchain, verifies Node.js, and installs npm dependencies. |
| [`dev.sh`](./dev.sh) | Runs `npx tauri dev` with live frontend hot-reload. |
| [`build.sh`](./build.sh) | Runs tests (`npm run build`, `npm test`, `cargo test -p xplorar-core`), builds release bundles, and copies outputs to `dist-linux/`. |

---

## 1. Prerequisites

### Fedora / RHEL

```bash
sudo dnf install -y \
  gcc gcc-c++ make pkgconf-pkg-config curl file \
  webkit2gtk4.1-devel \
  gtk3-devel \
  librsvg2-devel \
  libsoup3-devel \
  javascriptcoregtk4.1-devel \
  libappindicator-gtk3-devel \
  openssl-devel \
  patchelf \
  rpm-build
```

### Ubuntu / Debian

```bash
sudo apt-get update
sudo apt-get install -y \
  build-essential curl wget file patchelf rpm \
  libwebkit2gtk-4.1-dev \
  libssl-dev \
  librsvg2-dev \
  libxdo-dev \
  libayatana-appindicator3-dev
```
*(On Ubuntu 22.04, `libappindicator3-dev` can also be used if `libayatana-appindicator3-dev` is unavailable.)*

### Arch Linux

```bash
sudo pacman -S --needed --noconfirm \
  base-devel curl wget file openssl patchelf rpm-tools \
  webkit2gtk-4.1 \
  appmenu-gtk-module \
  libappindicator-gtk3 \
  librsvg
```

### Optional Runtime CLI Integrations

Linux Xplorar integrates with these optional system tools when present:
- `git` — Git Repository Explorer
- `openssh-clients` (`ssh` / `scp`) — SSH Shell & SFTP
- `rclone` — Cloud Storage (Google Drive, OneDrive, Dropbox, etc.)
- `samba-client` (`smbclient`) — LAN / SMB browsing
- `flatpak` — Flatpak app listing & uninstall in App Manager
- `udisks2` (`udisksctl`) & `polkit` (`pkexec`) — Removable drive unmount & elevated Root Mode

---

## 2. Automated Setup

```bash
bash setups/linux/setup.sh
```

Or install only system/toolchain packages and skip `npm ci`:

```bash
bash setups/linux/setup.sh --skip-npm
```

---

## 3. Development & Verification

```bash
# Start desktop app in dev mode
bash setups/linux/dev.sh

# Or run the full verification gate (frontend build + vitest + xplorar-core + tauri check)
bash .agents/skills/verify-and-release/scripts/verify.sh
```

---

## 4. Production Release Build

```bash
# Build all default Linux bundles (AppImage, DEB, RPM) into dist-linux/
bash setups/linux/build.sh

# Build specific bundle type(s) only:
bash setups/linux/build.sh --bundles deb,rpm

# Skip unit tests before bundling:
bash setups/linux/build.sh --skip-tests
```

Artifacts are copied to `dist-linux/`:
- `dist-linux/linux-xplorar-v<version>-linux-x86_64.AppImage`
- `dist-linux/linux-xplorar-v<version>-linux-amd64.deb`
- `dist-linux/linux-xplorar-v<version>-linux-x86_64.rpm`

---

## 5. Manual GitHub Actions Release

Trigger **Actions → Release Linux App (Manual) → Run workflow** (`.github/workflows/release-linux.yml`):
- Optionally provide a `tag` (e.g. `v0.2.0`), or leave blank to use `v<package.json version>` if unused / auto-increment the latest patch version.
- Runs `verify`, builds `.AppImage`, `.deb`, and `.rpm` using `setups/linux/build.sh` on `ubuntu-22.04`, and publishes/updates the GitHub Release.
