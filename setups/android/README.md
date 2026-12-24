# Android (arm64) — Setup, Dev & APK Build Guide

Initialize, develop, and build signed **XOLEN** Android `.apk` packages (`aarch64-linux-android`) from either **Linux** or **Windows**.

## Scripts in This Directory

| Script | Host OS | Purpose |
| :--- | :--- | :--- |
| [`setup.sh`](./setup.sh) | Linux | Installs/verifies Java 17, Android SDK 34 + NDK `26.3.11579264`, Rust `aarch64-linux-android`, `npm ci`, and runs `tauri android init` + `configure-android.py`. |
| [`dev.sh`](./dev.sh) | Linux | Re-applies `configure-android.py` and launches `npx tauri android dev` on a connected device/emulator. |
| [`build-apk.sh`](./build-apk.sh) | Linux | Builds the `aarch64` APK, runs `zipalign` + `apksigner` (release keystore or debug fallback) + verify, into `dist-android/`. |
| [`emulator-debug.sh`](./emulator-debug.sh) | Linux | Starts an Android emulator (if none running), auto-detects its ABI (`x86_64` / `arm64-v8a`), builds the debug APK, installs it via `adb`, and launches XOLEN. |
| [`adb-install-release.sh`](./adb-install-release.sh) | Linux | Builds an optimized, zipaligned & signed release APK for every attached `adb` device's ABI, installs it via `adb`, and launches XOLEN. |
| [`setup.ps1`](./setup.ps1) | Windows 10/11 | Installs/verifies Java 17 (Temurin), Android SDK 34 + NDK `26.3.11579264`, Rust `aarch64-linux-android`, `npm ci`, and runs `tauri android init` + `configure-android.py`. |
| [`dev.ps1`](./dev.ps1) | Windows 10/11 | Re-applies `configure-android.py` and launches `npx tauri android dev` on Windows. |
| [`build-apk.ps1`](./build-apk.ps1) | Windows 10/11 | Builds the `aarch64` APK, runs `zipalign` + `apksigner`, verifies signature, and outputs into `dist-android/`. |

---

## Required Android Toolchain Versions

Matches `.github/workflows/release-android.yml`:
- **JDK:** Java 17 (Temurin / OpenJDK 17)
- **Android SDK Platform:** `platforms;android-34`
- **Build Tools:** `build-tools;34.0.0`
- **Platform Tools:** `platform-tools` (`adb`)
- **NDK:** `ndk;26.3.11579264`
- **Rust target:** `aarch64-linux-android`
- **Android project patcher:** `.github/scripts/configure-android.py` (configures storage/LAN permissions, cleartext HTTP, and `MainActivity.kt` window insets & all-files permission prompt)

---

## 1. Setup on Linux

```bash
bash setups/android/setup.sh
```

If Android SDK Command-Line Tools are not installed yet:
1. Install Android Studio or download [Android Command-Line Tools](https://developer.android.com/studio#command-tools).
2. Place them under `~/Android/Sdk/cmdline-tools/latest/` (or export `ANDROID_HOME=/path/to/Sdk`).
3. Re-run `bash setups/android/setup.sh` — it automatically runs `sdkmanager` to accept licenses and install `platform-tools`, `build-tools;34.0.0`, `platforms;android-34`, and `ndk;26.3.11579264`.

---

## 2. Setup on Windows (PowerShell)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File setups/android/setup.ps1
```

`setup.ps1` can install Temurin JDK 17 and Python 3 via `winget` (if missing) and detects `%LOCALAPPDATA%\Android\Sdk` (or `$env:ANDROID_HOME`).

---

## 3. Running & Building APKs

### Live Dev on Device / Emulator (`adb`)

```bash
# Linux
bash setups/android/dev.sh
```
```powershell
# Windows
powershell -NoProfile -ExecutionPolicy Bypass -File setups/android/dev.ps1
```

### Release / Debug APK Build

```bash
# Linux: signed release APK (outputs to dist-android/)
bash setups/android/build-apk.sh

# Linux: debug APK for fast testing
bash setups/android/build-apk.sh --debug
```
```powershell
# Windows: signed release APK (outputs to dist-android/)
npm run build:android

# Windows: debug APK
powershell -NoProfile -ExecutionPolicy Bypass -File setups/android/build-apk.ps1 -DebugBuild
```

### Release Keystore Signing (Optional)

By default, local builds sign with `~/.android/debug.keystore` (`...-android-arm64-devsigned.apk`) so you can sideload immediately via `adb install -r <apk>`.

To sign with your own release keystore locally, set:
- `ANDROID_KEYSTORE_PATH` *(path to `.keystore`/`.jks`)* **or** `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`
