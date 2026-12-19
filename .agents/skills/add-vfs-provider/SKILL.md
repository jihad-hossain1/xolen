---
name: add-vfs-provider
description: >-
  Use this skill when adding, modifying, or removing a virtual filesystem provider,
  archive format, drive handler, or remote/cloud protocol (FTP, SFTP, SMB, WebDAV,
  DLNA, rclone) in Linux Xplorar.
---

# Add or Modify a VFS / Archive / Remote Provider

## 1. Local & Virtual Filesystem Providers (`crates/xplorar-core/src/vfs/`)

1. Implement the `VfsProvider` trait from `crates/xplorar-core/src/vfs/mod.rs`:
   - `scheme(&self) -> &'static str`
   - `capabilities(&self) -> VfsCapabilities`
   - `list_dir`, `stat`, `read_range`, `create_dir`, `create_file`, `rename`, `delete`
2. Register the provider inside `VfsRouter::with_default_providers()` in `crates/xplorar-core/src/vfs/mod.rs`.
3. Never block the Tokio runtime with heavy sync I/O — wrap blocking calls in `tokio::task::spawn_blocking(...)`.

## 2. Archive Formats (`crates/xplorar-core/src/vfs/archive.rs`)

- **Single source of truth**: Define supported formats ONLY inside `detect_archive_format(path)`.
- `crates/xplorar-core/src/vfs/local.rs` calls `detect_archive_format(path)` to classify `EntryKind::Archive`. Never duplicate an extension array elsewhere.
- Remember: standalone compressed files (e.g., `.sql.gz`, `.bz2`, `.xz`) are NOT multi-file browsable archives unless explicitly implemented in `read_archive_index` and `read_archive_entry_bytes`.
- Always update `archive_zip_vfs_roundtrip` or add a format-specific test in `crates/xplorar-core/src/lib.rs`.

## 3. Remote & Cloud Protocols (`crates/xplorar-core/src/services/remote.rs`)

- Normalize user-entered hosts (strip `protocol://`, trailing slashes, and embedded `:port`).
- Always configure explicit connect and read/write timeouts (e.g., 6s connect, 15s read/write) so offline LAN devices never hang the UI.
- Wire a `remote_test_connection` path for every new protocol so the **Test** button in `NetworkManagerView.tsx` works.
- Document required external CLI tools (e.g., `rclone`, `smbclient`) and auth troubleshooting steps in `README.md`.
- For Linux-only protocols/CLIs, expose a capability flag in `PlatformCapabilities` (`crates/xplorar-core/src/platform.rs`) and hide the option in `NetworkManagerView.tsx` on Android.

## 4. Verification

- Add tests in `crates/xplorar-core/src/lib.rs`.
- Run `bash .agents/skills/verify-and-release/scripts/verify.sh`.
