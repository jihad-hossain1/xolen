use std::fs;
use std::path::Path;

use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::error::{XplorarError, XplorarResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiskNode {
    pub name: String,
    pub path: String,
    pub size: u64,
    pub is_dir: bool,
    pub file_count: u64,
    pub children: Vec<DiskNode>,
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

pub async fn scan_disk_map(root_path: String, max_depth: usize) -> XplorarResult<DiskNode> {
    let root = std::path::PathBuf::from(&root_path);
    if !root.exists() {
        return Err(XplorarError::NotFound(root_path));
    }
    let clamped_depth = max_depth.clamp(1, 6);
    tokio::task::spawn_blocking(move || Ok(scan_recursive(&root, 0, clamped_depth)))
        .await
        .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
}
