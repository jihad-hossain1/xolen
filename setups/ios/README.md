# XOLEN — iOS Setup & Build (macOS Required)

Build and run **XOLEN** on iOS (iPhone / iPad) using **macOS + Xcode**, or via the `macos-latest` GitHub Actions workflow (`.github/workflows/release-ios.yml`).

## Scripts

| Script | Purpose |
| :--- | :--- |
| [`setup.sh`](./setup.sh) | Installs Rust iOS targets, runs `tauri ios init`, generates iOS app icons, and patches `Info.plist` (`UIFileSharingEnabled`, `LSSupportsOpeningDocumentsInPlace`, `NSLocalNetworkUsageDescription`). |
| [`dev.sh`](./dev.sh) | Launches XOLEN on an iOS Simulator or connected iOS device (`npx tauri ios dev`). |
| [`build-ipa.sh`](./build-ipa.sh) | Builds an ARM64 `.ipa` into `dist-ios/` (signed if `APPLE_DEVELOPMENT_TEAM` is set, otherwise unsigned sideloadable `.ipa` for AltStore / SideStore / TrollStore). |

## Quick Commands

```bash
npm run setup:ios
npm run dev:ios
npm run build:ios
```

## GitHub Actions Signing Secrets (Optional)

In `.github/workflows/release-ios.yml`:
- If `APPLE_CERTIFICATE_BASE64`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_PROVISIONING_PROFILE_BASE64`, and `APPLE_TEAM_ID` are set, CI outputs a signed `xolen-v<version>-ios-arm64.ipa`.
- Otherwise, CI automatically outputs an unsigned `xolen-v<version>-ios-arm64-unsigned.ipa`.
