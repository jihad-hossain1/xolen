# Linux Xplorar — Development & Build Setups

This directory contains self-contained setup guides, dev launchers, and release build scripts organized by target platform:

| Target | Directory | Supported Host OS | Primary Outputs |
| :--- | :--- | :--- | :--- |
| **Linux Desktop** | [`setups/linux/`](./linux/README.md) | Linux (Fedora, Ubuntu/Debian, Arch) | `.AppImage`, `.deb`, `.rpm` (`dist-linux/`) |
| **Windows Desktop (x64)** | [`setups/windows/`](./windows/README.md) | Windows 10/11 & Linux cross-compile | `*-setup.exe` (NSIS), `*-portable.zip` (`dist-windows/`) |
| **Android (arm64)** | [`setups/android/`](./android/README.md) | Linux & Windows 10/11 | Signed `.apk` (`dist-android/`) |

---

## Quick Start by Host OS

### On Linux

```bash
# 1. Linux desktop development & build
bash setups/linux/setup.sh
bash setups/linux/dev.sh
bash setups/linux/build.sh

# 2. Cross-compile Windows x64 installer & portable zip from Linux
bash setups/windows/setup-linux-cross.sh
bash setups/windows/build-from-linux.sh

# 3. Android APK development & build from Linux
bash setups/android/setup.sh
bash setups/android/dev.sh
bash setups/android/build-apk.sh
```

### On Windows (PowerShell)

```powershell
# 1. Windows desktop development & build
powershell -NoProfile -ExecutionPolicy Bypass -File setups/windows/setup.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File setups/windows/dev.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File setups/windows/build.ps1

# 2. Android APK development & build from Windows
powershell -NoProfile -ExecutionPolicy Bypass -File setups/android/setup.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File setups/android/dev.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File setups/android/build-apk.ps1
```

---

## Common Requirements Across All Platforms

- **Node.js 22.12+** (or 24+) & **npm**
- **Rust stable toolchain** via [`rustup`](https://rustup.rs/)
- **Python 3** (used by Android manifest/activity patching in `.github/scripts/configure-android.py` and archive helpers)
