use std::fs;
use std::path::Path;

use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::error::{XolenError, XolenResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiskNode {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub is_dir: bool,
    pub file_count: u64,
    pub children: Vec<DiskNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiskUsageTarget {
    pub name: String,
    pub path: String,
    /// Logical section: "home" | "system" | "storage" | "drive"
    pub group: String,
    pub is_restricted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiskUsageItem {
    pub name: String,
    pub path: String,
    pub group: String,
    pub size: u64,
    pub file_count: u64,
    pub is_restricted: bool,
}

/// Top-level Linux virtual/pseudo mount directories excluded from the Disk Map overview scan.
pub const EXCLUDED_LINUX_ROOT_DIRS: &[&str] = &[
    "proc",
    "sys",
    "dev",
    "run",
    "snap",
    "lost+found",
    "cdrom",
    "media",
    "mnt",
];

fn is_dir_restricted(path: &Path) -> bool {
    fs::read_dir(path).is_err()
}

pub fn list_disk_overview_targets() -> XolenResult<Vec<DiskUsageTarget>> {
    let mut targets = Vec::new();

    #[cfg(target_os = "android")]
    {
        let root = Path::new("/storage/emulated/0");
        if let Ok(rd) = fs::read_dir(root) {
            for entry in rd.flatten() {
                let p = entry.path();
                if !p.is_dir() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with('.') {
                    continue;
                }
                let restricted = is_dir_restricted(&p);
                targets.push(DiskUsageTarget {
                    name,
                    path: p.to_string_lossy().to_string(),
                    group: "storage".to_string(),
                    is_restricted: restricted,
                });
            }
        }
        targets.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    }

    #[cfg(target_os = "ios")]
    {
        let home = crate::platform::app_home_dir();
        if let Ok(rd) = fs::read_dir(&home) {
            for entry in rd.flatten() {
                let p = entry.path();
                if !p.is_dir() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                let restricted = is_dir_restricted(&p);
                targets.push(DiskUsageTarget {
                    name,
                    path: p.to_string_lossy().to_string(),
                    group: "storage".to_string(),
                    is_restricted: restricted,
                });
            }
        }
        targets.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    }

    #[cfg(target_os = "windows")]
    {
        let home = crate::platform::app_home_dir();
        if let Ok(rd) = fs::read_dir(&home) {
            for entry in rd.flatten() {
                let p = entry.path();
                if !p.is_dir() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with('.') || name.starts_with("NTUSER") {
                    continue;
                }
                let restricted = is_dir_restricted(&p);
                targets.push(DiskUsageTarget {
                    name,
                    path: p.to_string_lossy().to_string(),
                    group: "home".to_string(),
                    is_restricted: restricted,
                });
            }
        }
        targets.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    }

    #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
    {
        let home = crate::platform::app_home_dir();
        let mut home_targets = Vec::new();
        if let Ok(rd) = fs::read_dir(&home) {
            for entry in rd.flatten() {
                let p = entry.path();
                if !p.is_dir() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                // Show standard user folders + notable cache/local dirs, skip tiny dot-configs
                if name.starts_with('.') && name != ".cache" && name != ".local" {
                    continue;
                }
                let restricted = is_dir_restricted(&p);
                home_targets.push(DiskUsageTarget {
                    name,
                    path: p.to_string_lossy().to_string(),
                    group: "home".to_string(),
                    is_restricted: restricted,
                });
            }
        }
        home_targets.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        targets.extend(home_targets);

        let mut system_targets = Vec::new();
        if let Ok(rd) = fs::read_dir("/") {
            for entry in rd.flatten() {
                let p = entry.path();
                let Ok(meta) = fs::symlink_metadata(&p) else {
                    continue;
                };
                if meta.file_type().is_symlink() || !meta.is_dir() {
                    continue;
                }
                let name = entry.file_name().to_string_lossy().to_string();
                if EXCLUDED_LINUX_ROOT_DIRS.contains(&name.as_str()) {
                    continue;
                }
                let restricted = is_dir_restricted(&p);
                system_targets.push(DiskUsageTarget {
                    name: format!("/{name}"),
                    path: p.to_string_lossy().to_string(),
                    group: "system".to_string(),
                    is_restricted: restricted,
                });
            }
        }
        system_targets.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        targets.extend(system_targets);
    }

    Ok(targets)
}

/// Computes total recursive size and file count for a single directory without allocating a full tree.
/// Silently skips unreadable/restricted subdirectories.
pub fn compute_dir_usage(path: &Path) -> (u64, u64, bool) {
    let Ok(rd) = fs::read_dir(path) else {
        return (0, 0, true);
    };
    let entries: Vec<_> = rd.flatten().map(|e| e.path()).collect();
    let (size, files) = entries
        .par_iter()
        .map(|entry| {
            let Ok(meta) = fs::symlink_metadata(entry) else {
                return (0u64, 0u64);
            };
            if meta.file_type().is_symlink() {
                return (0u64, 0u64);
            }
            if meta.is_file() {
                return (meta.len(), 1u64);
            }
            if meta.is_dir() {
                let (s, f, _) = compute_dir_usage(entry);
                return (s, f);
            }
            (0u64, 0u64)
        })
        .reduce(|| (0u64, 0u64), |(s1, f1), (s2, f2)| (s1 + s2, f1 + f2));
    (size, files, false)
}

pub async fn scan_disk_overview_dir(
    path: String,
    group: String,
    name: String,
) -> XolenResult<DiskUsageItem> {
    let target = std::path::PathBuf::from(&path);
    tokio::task::spawn_blocking(move || {
        let (size, file_count, is_restricted) = compute_dir_usage(&target);
        Ok(DiskUsageItem {
            name,
            path,
            group,
            size,
            file_count,
            is_restricted,
        })
    })
    .await
    .map_err(|e| XolenError::CommandFailed(e.to_string()))?
}

fn scan_recursive(path: &Path, depth: usize, max_tree_depth: usize) -> DiskNode {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string());
    let path_str = path.to_string_lossy().to_string();

    let Ok(meta) = fs::symlink_metadata(path) else {
        return DiskNode {
            name,
            path: path_str,
            size: 0,
            is_dir: false,
            file_count: 0,
            children: Vec::new(),
        };
    };

    if meta.file_type().is_symlink() {
        return DiskNode {
            name,
            path: path_str,
            size: meta.len(),
            is_dir: false,
            file_count: 1,
            children: Vec::new(),
        };
    }

    if !meta.is_dir() {
        return DiskNode {
            name,
            path: path_str,
            size: meta.len(),
            is_dir: false,
            file_count: 1,
            children: Vec::new(),
        };
    }

    let entries: Vec<_> = match fs::read_dir(path) {
        Ok(rd) => rd.flatten().map(|e| e.path()).collect(),
        Err(_) => Vec::new(),
    };

    let mut child_nodes: Vec<DiskNode> = if depth < 2 {
        entries
            .par_iter()
            .map(|p| scan_recursive(p, depth + 1, max_tree_depth))
            .collect()
    } else {
        entries
            .iter()
            .map(|p| scan_recursive(p, depth + 1, max_tree_depth))
            .collect()
    };

    let total_size: u64 = child_nodes.iter().map(|c| c.size).sum();
    let total_files: u64 = child_nodes.iter().map(|c| c.file_count).sum();

    let kept_children = if depth < max_tree_depth {
        child_nodes.sort_by(|a, b| b.size.cmp(&a.size));
        child_nodes.truncate(200);
        child_nodes
    } else {
        Vec::new()
    };

    DiskNode {
        name,
        path: path_str,
        size: total_size,
        is_dir: true,
        file_count: total_files,
        children: kept_children,
    }
}

pub async fn scan_disk_map(root_path: String, max_depth: usize) -> XolenResult<DiskNode> {
    let root = std::path::PathBuf::from(&root_path);
    if !root.exists() {
        return Err(XolenError::NotFound(root_path));
    }
    let clamped_depth = max_depth.clamp(1, 6);
    tokio::task::spawn_blocking(move || Ok(scan_recursive(&root, 0, clamped_depth)))
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
}
