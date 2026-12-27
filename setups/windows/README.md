# Windows Desktop (x64) — Setup, Dev & Build Guide

Develop, run, and package **XOLEN** for Windows 10/11 (`x86_64-pc-windows-msvc`), either **natively on Windows** or by **cross-compiling from Linux**.

## Scripts in This Directory

| Script | Host OS | Purpose |
| :--- | :--- | :--- |
| [`setup.ps1`](./setup.ps1) | Windows 10/11 | Installs Node.js LTS, Rustup (`x86_64-pc-windows-msvc`), VS 2022 C++ Build Tools, WebView2, NSIS via `winget`, and runs `npm ci`. |
| [`dev.ps1`](./dev.ps1) | Windows 10/11 | Launches `npx tauri dev` locally on Windows. |
| [`build.ps1`](./build.ps1) | Windows 10/11 | Runs checks and produces `*-windows-x64.msi` (offline MSI), `*-windows-x64-setup.exe` (offline NSIS), and `*-windows-x64-portable.zip` (slim portable archive) in `dist-windows/`. |
| [`setup-linux-cross.sh`](./setup-linux-cross.sh) | Linux | Installs `lld`, `llvm`, `clang`, `nsis`, `zip`, Rust `x86_64-pc-windows-msvc`, and `cargo-xwin`. |
| [`build-from-linux.sh`](./build-from-linux.sh) | Linux | Cross-compiles Windows x64 NSIS installer & portable zip from Linux into `dist-windows/`. |

---

## Option A: Native Windows Setup & Build (PowerShell)

1. **Install prerequisites (via `winget`):**
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File setups/windows/setup.ps1
   ```
   *(Re-open your PowerShell terminal if `winget` newly installed Rustup or Node.js so `PATH` reloads.)*

   Manual equivalents if not using `winget`:
   - [Node.js 22 LTS](https://nodejs.org/)
   - [Rustup](https://rustup.rs/) (`rustup target add x86_64-pc-windows-msvc`)
   - [Visual Studio 2022 Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with **Desktop development with C++**
   - [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) (preinstalled on Windows 11)
   - [NSIS 3.x](https://nsis.sourceforge.io/) (for `*-setup.exe` installer)

2. **Run in Dev Mode:**
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File setups/windows/dev.ps1
   ```

3. **Build Release Offline MSI, NSIS EXE & Portable Zip:**
   ```powershell
   npm run build:windows
   # Or skip tests / build portable zip only:
   powershell -NoProfile -ExecutionPolicy Bypass -File setups/windows/build.ps1 -SkipTests
   powershell -NoProfile -ExecutionPolicy Bypass -File setups/windows/build.ps1 -PortableOnly
   ```
   - `xolen-v<ver>-windows-x64.msi`: Offline MSI installer with bundled **WebView2 Offline Installer** (`offlineInstaller`, silent).
   - `xolen-v<ver>-windows-x64-setup.exe`: Offline NSIS `.exe` installer with bundled **WebView2 Offline Installer** (`offlineInstaller`, silent).
   - `xolen-v<ver>-windows-x64-portable.zip`: Slim, optimally compressed portable archive (`xolen.exe` + `README.txt`) that uses the system WebView2 runtime on Windows 10/11.

---

## Option B: Cross-Compile Windows x64 from Linux

1. **Install cross-compilation toolchain:**
   ```bash
   bash setups/windows/setup-linux-cross.sh
   ```
   This installs:
   - System packages: `lld`, `llvm`, `clang`, `nsis` / `mingw64-nsis`, `zip`
   - Rust target: `x86_64-pc-windows-msvc`
   - Cargo runner: `cargo-xwin`

2. **Build Windows Installers & Portable Zip:**
   ```bash
   # Default: light installer (~5–6 MB, online WebView2 bootstrapper) + portable zip (~5 MB)
   npm run build:windows:linux

   # Or choose a specific variant:
   bash setups/windows/build-from-linux.sh --portable-only   # xolen-v<ver>-windows-x64-portable.zip
   bash setups/windows/build-from-linux.sh --light-version   # xolen-v<ver>-windows-x64-setup-light.exe (alias: --light)
   bash setups/windows/build-from-linux.sh --offline-only    # xolen-v<ver>-windows-x64-setup-offline.exe (aliases: --offline, --full)
   bash setups/windows/build-from-linux.sh --all             # all 3 artifacts (compiles xolen.exe once)
   ```
   Flags like `--skip-tests` and `--out-dir <dir>` work with any variant.

---

## Manual GitHub Actions Release

Trigger **Actions → Release Windows App (Manual) → Run workflow** (`.github/workflows/release-windows.yml`). It invokes `setups/windows/build.ps1` on `windows-latest` and attaches both artifacts to the selected `v*` GitHub Release.
