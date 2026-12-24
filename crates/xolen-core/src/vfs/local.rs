use std::cmp::Ordering;
use std::collections::HashSet;
use std::fs::{self, Metadata};
use std::io::{Read, Seek, SeekFrom};
#[cfg(unix)]
use std::os::unix::fs::PermissionsExt;
#[cfg(windows)]
use std::os::windows::fs::MetadataExt;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::process::Command;
use std::time::UNIX_EPOCH;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::error::{XolenError, XolenResult};
use crate::vfs::archive::detect_archive_format;
use crate::vfs::{
    EntryKind, ListOptions, SortField, SortOrder, VfsCapabilities, VfsEntry, VfsProvider, VfsUri,
};

pub struct LocalFsProvider;

impl LocalFsProvider {
    pub fn new() -> Self {
        Self
    }
}

impl Default for LocalFsProvider {
    fn default() -> Self {
        Self::new()
    }
}

fn metadata_to_entry(path: &Path, symlink_meta: &Metadata) -> VfsEntry {
    let is_symlink = symlink_meta.file_type().is_symlink();
    let symlink_target = if is_symlink {
        fs::read_link(path)
            .ok()
            .map(|p| p.to_string_lossy().to_string())
    } else {
        None
    };

    let target_meta = if is_symlink {
        fs::metadata(path).ok()
    } else {
        None
    };
    let effective_meta = target_meta.as_ref().unwrap_or(symlink_meta);

    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string());

    let extension = if effective_meta.is_dir() {
        None
    } else {
        path.extension()
            .map(|e| e.to_string_lossy().to_lowercase())
    };

    let kind = if effective_meta.is_dir() {
        EntryKind::Directory
    } else if effective_meta.is_file() {
        if detect_archive_format(path).is_some() {
            EntryKind::Archive
        } else {
            EntryKind::File
        }
    } else if is_symlink {
        EntryKind::Symlink
    } else {
        EntryKind::Other
    };

    let modified_ms = effective_meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64);

    #[cfg(unix)]
    let permissions_octal = {
        let mode = effective_meta.permissions().mode();
        Some(format!("{:04o}", mode & 0o7777))
    };
    #[cfg(not(unix))]
    let permissions_octal = None;

    let is_readonly = effective_meta.permissions().readonly();
    #[cfg(windows)]
    let is_hidden = (effective_meta.file_attributes() & 0x2) != 0 || name.starts_with('.');
    #[cfg(not(windows))]
    let is_hidden = name.starts_with('.');
    let path_str = path.to_string_lossy().to_string();

    VfsEntry {
        uri: format!("file://{}", path_str),
        path: path_str,
        name,
        kind,
        size: if effective_meta.is_dir() {
            0
        } else {
            effective_meta.len()
        },
        modified_ms,
        is_hidden,
        is_readonly,
        is_symlink,
        symlink_target,
        permissions_octal,
        extension,
        has_children_hint: matches!(kind, EntryKind::Directory | EntryKind::Archive),
    }
}

pub fn sort_entries(entries: &mut [VfsEntry], opts: &ListOptions) {
    entries.sort_by(|a, b| {
        if opts.folders_first {
            let a_dir = matches!(a.kind, EntryKind::Directory);
            let b_dir = matches!(b.kind, EntryKind::Directory);
            if a_dir != b_dir {
                return if a_dir {
                    Ordering::Less
                } else {
                    Ordering::Greater
                };
            }
        }

        let ord = match opts.sort_field {
            SortField::Name => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
            SortField::Size => a.size.cmp(&b.size),
            SortField::Modified => a.modified_ms.cmp(&b.modified_ms),
            SortField::Extension => a
                .extension
                .as_deref()
                .unwrap_or("")
                .cmp(b.extension.as_deref().unwrap_or("")),
        };

        let ord = if ord == Ordering::Equal {
            a.name.to_lowercase().cmp(&b.name.to_lowercase())
        } else {
            ord
        };

        match opts.sort_order {
            SortOrder::Asc => ord,
            SortOrder::Desc => ord.reverse(),
        }
    });
}

#[async_trait]
impl VfsProvider for LocalFsProvider {
    fn scheme(&self) -> &'static str {
        "file"
    }

    fn capabilities(&self) -> VfsCapabilities {
        VfsCapabilities {
            read: true,
            write: true,
            rename: true,
            delete: true,
            trash: true,
            chmod: cfg!(unix),
        }
    }

    async fn list_dir(&self, uri: &VfsUri, opts: &ListOptions) -> XolenResult<Vec<VfsEntry>> {
        let dir_path = uri.as_local_path()?;
        let opts = opts.clone();

        tokio::task::spawn_blocking(move || {
            let hidden_set: HashSet<String> = opts.hidden_paths.iter().cloned().collect();
            let read_dir = fs::read_dir(&dir_path).map_err(|e| {
                if e.kind() == std::io::ErrorKind::PermissionDenied {
                    XolenError::PermissionDenied(dir_path.to_string_lossy().to_string())
                } else if e.kind() == std::io::ErrorKind::NotFound {
                    XolenError::NotFound(dir_path.to_string_lossy().to_string())
                } else {
                    XolenError::Io(e)
                }
            })?;

            let mut entries = Vec::new();
            for item in read_dir.flatten() {
                let path = item.path();
                let Ok(meta) = fs::symlink_metadata(&path) else {
                    continue;
                };
                let entry = metadata_to_entry(&path, &meta);
                let is_user_hidden = hidden_set.contains(&entry.path);
                if !opts.show_hidden && (entry.is_hidden || is_user_hidden) {
                    continue;
                }
                entries.push(entry);
            }

            sort_entries(&mut entries, &opts);
            Ok(entries)
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }

    async fn stat(&self, uri: &VfsUri) -> XolenResult<VfsEntry> {
        let path = uri.as_local_path()?;
        tokio::task::spawn_blocking(move || {
            let meta = fs::symlink_metadata(&path)?;
            Ok(metadata_to_entry(&path, &meta))
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }

    async fn read_range(&self, uri: &VfsUri, offset: u64, len: usize) -> XolenResult<Vec<u8>> {
        let path = uri.as_local_path()?;
        tokio::task::spawn_blocking(move || {
            let mut file = fs::File::open(&path)?;
            file.seek(SeekFrom::Start(offset))?;
            let mut buf = vec![0u8; len];
            let read_bytes = file.read(&mut buf)?;
            buf.truncate(read_bytes);
            Ok(buf)
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }

    async fn create_dir(&self, uri: &VfsUri) -> XolenResult<()> {
        let path = uri.as_local_path()?;
        tokio::task::spawn_blocking(move || {
            if path.exists() {
                return Err(XolenError::AlreadyExists(
                    path.to_string_lossy().to_string(),
                ));
            }
            fs::create_dir_all(&path)?;
            Ok(())
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }

    async fn create_file(&self, uri: &VfsUri) -> XolenResult<()> {
        let path = uri.as_local_path()?;
        tokio::task::spawn_blocking(move || {
            if path.exists() {
                return Err(XolenError::AlreadyExists(
                    path.to_string_lossy().to_string(),
                ));
            }
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent)?;
            }
            fs::File::create(&path)?;
            Ok(())
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }

    async fn rename(&self, from: &VfsUri, to: &VfsUri) -> XolenResult<()> {
        let from_path = from.as_local_path()?;
        let to_path = to.as_local_path()?;
        tokio::task::spawn_blocking(move || {
            if !from_path.exists() {
                return Err(XolenError::NotFound(
                    from_path.to_string_lossy().to_string(),
                ));
            }
            if to_path.exists() {
                return Err(XolenError::AlreadyExists(
                    to_path.to_string_lossy().to_string(),
                ));
            }
            fs::rename(&from_path, &to_path)?;
            Ok(())
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }

    async fn delete(&self, uri: &VfsUri, permanent: bool) -> XolenResult<()> {
        let path = uri.as_local_path()?;
        tokio::task::spawn_blocking(move || {
            if !path.exists() && fs::symlink_metadata(&path).is_err() {
                return Err(XolenError::NotFound(path.to_string_lossy().to_string()));
            }
            if permanent {
                let meta = fs::symlink_metadata(&path)?;
                if meta.is_dir() {
                    fs::remove_dir_all(&path)?;
                } else {
                    fs::remove_file(&path)?;
                }
            } else {
                #[cfg(not(any(target_os = "android", target_os = "ios")))]
                {
                    trash::delete(&path).map_err(|e| XolenError::Trash(e.to_string()))?;
                }
                #[cfg(any(target_os = "android", target_os = "ios"))]
                {
                    return Err(XolenError::Trash(
                        "Trash is not supported on Android. Use permanent delete (Shift+Delete) instead."
                            .to_string(),
                    ));
                }
            }
            Ok(())
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }
}

pub fn set_permissions(path: &Path, octal_mode: u32) -> XolenResult<()> {
    #[cfg(unix)]
    {
        let perms = fs::Permissions::from_mode(octal_mode);
        fs::set_permissions(path, perms)?;
        Ok(())
    }
    #[cfg(not(unix))]
    {
        let _ = (path, octal_mode);
        Err(XolenError::InvalidArgument(
            "POSIX chmod permissions are only supported on Unix systems".to_string(),
        ))
    }
}

pub fn open_with_system_app(path: &Path) -> XolenResult<()> {
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("cmd")
            .args(["/C", "start", ""])
            .arg(path)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| XolenError::CommandFailed(format!("Failed to open with Windows shell: {e}")))?;
        Ok(())
    }
    #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
    {
        Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|e| XolenError::CommandFailed(format!("Failed to launch xdg-open: {e}")))?;
        Ok(())
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = path;
        Err(XolenError::InvalidArgument(
            "Opening with external desktop app is not available on Android".to_string(),
        ))
    }
}

/// Opens a platform installer package (`.msi`/`.exe` on Windows, `.deb`/`.rpm` on Linux).
/// On Android, `.apk` installation is triggered via the native `window.XolenAndroid.installApk` bridge.
pub fn open_installer(path: &Path) -> XolenResult<()> {
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();
        if ext == "msi" {
            Command::new("msiexec")
                .arg("/i")
                .arg(path)
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| {
                    XolenError::CommandFailed(format!("Failed to launch Windows Installer: {e}"))
                })?;
        } else {
            Command::new("cmd")
                .args(["/C", "start", ""])
                .arg(path)
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| {
                    XolenError::CommandFailed(format!("Failed to launch installer: {e}"))
                })?;
        }
        Ok(())
    }
    #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
    {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_lowercase();

        // Check if a desktop GUI installer is associated via xdg-mime; prefer xdg-open when available
        let has_gui_handler = query_default_app(path)
            .map(|info| info.default_desktop_file.is_some())
            .unwrap_or(false);

        if has_gui_handler {
            if Command::new("xdg-open").arg(path).spawn().is_ok() {
                return Ok(());
            }
        }

        // Fallback: launch package manager via pkexec for .deb / .rpm when no GUI handler is bound
        match ext.as_str() {
            "deb" => {
                Command::new("pkexec")
                    .args(["apt", "install", "-y"])
                    .arg(path)
                    .spawn()
                    .or_else(|_| {
                        Command::new("pkexec")
                            .args(["dpkg", "-i"])
                            .arg(path)
                            .spawn()
                    })
                    .map_err(|e| {
                        XolenError::CommandFailed(format!(
                            "No GUI installer found and pkexec fallback failed: {e}"
                        ))
                    })?;
                Ok(())
            }
            "rpm" => {
                Command::new("pkexec")
                    .args(["dnf", "install", "-y"])
                    .arg(path)
                    .spawn()
                    .or_else(|_| {
                        Command::new("pkexec")
                            .args(["rpm", "-Uvh"])
                            .arg(path)
                            .spawn()
                    })
                    .map_err(|e| {
                        XolenError::CommandFailed(format!(
                            "No GUI installer found and pkexec fallback failed: {e}"
                        ))
                    })?;
                Ok(())
            }
            _ => open_with_system_app(path),
        }
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = path;
        Err(XolenError::InvalidArgument(
            "Use the native Android package installer bridge for .apk files.".to_string(),
        ))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MimeHandlerInfo {
    pub mime_type: String,
    pub default_desktop_file: Option<String>,
}

pub fn query_default_app(path: &Path) -> XolenResult<MimeHandlerInfo> {
    #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
    {
        let mime_out = Command::new("xdg-mime")
            .args(["query", "filetype"])
            .arg(path)
            .output()
            .map_err(|e| XolenError::CommandFailed(e.to_string()))?;

        let mime_type = String::from_utf8_lossy(&mime_out.stdout).trim().to_string();
        if mime_type.is_empty() {
            return Ok(MimeHandlerInfo {
                mime_type: "application/octet-stream".to_string(),
                default_desktop_file: None,
            });
        }

        let app_out = Command::new("xdg-mime")
            .args(["query", "default", &mime_type])
            .output()
            .map_err(|e| XolenError::CommandFailed(e.to_string()))?;

        let desktop = String::from_utf8_lossy(&app_out.stdout).trim().to_string();
        Ok(MimeHandlerInfo {
            mime_type,
            default_desktop_file: if desktop.is_empty() {
                None
            } else {
                Some(desktop)
            },
        })
    }
    #[cfg(any(target_os = "android", target_os = "ios", target_os = "windows"))]
    {
        let _ = path;
        Ok(MimeHandlerInfo {
            mime_type: "application/octet-stream".to_string(),
            default_desktop_file: None,
        })
    }
}

pub fn clear_default_app_handler(mime_type: &str) -> XolenResult<bool> {
    #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
    {
        let Some(config_dir) = dirs::config_dir() else {
            return Ok(false);
        };
        let mimeapps = config_dir.join("mimeapps.list");
        if !mimeapps.exists() {
            return Ok(false);
        }

        let content = fs::read_to_string(&mimeapps)?;
        let prefix = format!("{mime_type}=");
        let mut removed = false;
        let filtered: Vec<&str> = content
            .lines()
            .filter(|line| {
                let trimmed = line.trim();
                if trimmed.starts_with(&prefix) {
                    removed = true;
                    false
                } else {
                    true
                }
            })
            .collect();

        if removed {
            fs::write(&mimeapps, format!("{}\n", filtered.join("\n")))?;
        }
        Ok(removed)
    }
    #[cfg(any(target_os = "android", target_os = "ios", target_os = "windows"))]
    {
        let _ = mime_type;
        Ok(false)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrashEntry {
    pub id: String,
    pub name: String,
    pub original_parent: String,
    pub original_path: String,
    pub deleted_at_secs: i64,
}

pub fn list_trash_entries() -> XolenResult<Vec<TrashEntry>> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let items =
            trash::os_limited::list().map_err(|e| XolenError::Trash(e.to_string()))?;
        let mut result: Vec<TrashEntry> = items
            .into_iter()
            .map(|item| {
                let orig_path = item.original_path();
                TrashEntry {
                    id: item.id.to_string_lossy().to_string(),
                    name: item.name.to_string_lossy().to_string(),
                    original_parent: item.original_parent.to_string_lossy().to_string(),
                    original_path: orig_path.to_string_lossy().to_string(),
                    deleted_at_secs: item.time_deleted,
                }
            })
            .collect();
        result.sort_by(|a, b| b.deleted_at_secs.cmp(&a.deleted_at_secs));
        Ok(result)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Ok(Vec::new())
    }
}

pub fn restore_trash_entries(ids: &[String]) -> XolenResult<usize> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let id_set: HashSet<&str> = ids.iter().map(|s| s.as_str()).collect();
        let items =
            trash::os_limited::list().map_err(|e| XolenError::Trash(e.to_string()))?;
        let to_restore: Vec<_> = items
            .into_iter()
            .filter(|item| id_set.contains(item.id.to_string_lossy().as_ref()))
            .collect();
        let count = to_restore.len();
        trash::os_limited::restore_all(to_restore)
            .map_err(|e| XolenError::Trash(e.to_string()))?;
        Ok(count)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = ids;
        Ok(0)
    }
}

pub fn purge_trash_entries(ids: &[String]) -> XolenResult<usize> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let id_set: HashSet<&str> = ids.iter().map(|s| s.as_str()).collect();
        let items =
            trash::os_limited::list().map_err(|e| XolenError::Trash(e.to_string()))?;
        let to_purge: Vec<_> = items
            .into_iter()
            .filter(|item| id_set.contains(item.id.to_string_lossy().as_ref()))
            .collect();
        let count = to_purge.len();
        trash::os_limited::purge_all(to_purge)
            .map_err(|e| XolenError::Trash(e.to_string()))?;
        Ok(count)
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = ids;
        Ok(0)
    }
}

pub fn home_dir_path() -> PathBuf {
    crate::platform::app_home_dir()
}
