use std::path::Path;
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::error::{XplorarError, XplorarResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitCommitInfo {
    pub hash: String,
    pub short_hash: String,
    pub author: String,
    pub date: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitStatusEntry {
    pub status: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitRepoSummary {
    pub repo_root: String,
    pub branch: String,
    pub branches: Vec<String>,
    pub remote_url: Option<String>,
    pub status: Vec<GitStatusEntry>,
    pub commits: Vec<GitCommitInfo>,
}

fn run_git(dir: &Path, args: &[&str]) -> XplorarResult<String> {
    let out = Command::new("git")
        .current_dir(dir)
        .args(args)
        .output()
        .map_err(|e| XplorarError::CommandFailed(format!("Failed to run git: {e}")))?;
    if !out.status.success() {
        return Err(XplorarError::CommandFailed(
            String::from_utf8_lossy(&out.stderr).trim().to_string(),
        ));
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn inspect_git_repo(path: &Path) -> XplorarResult<GitRepoSummary> {
    let repo_root = run_git(path, &["rev-parse", "--show-toplevel"])?
        .trim()
        .to_string();
    let root_path = Path::new(&repo_root);

    let branch = run_git(root_path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .unwrap_or_else(|_| "HEAD".to_string())
        .trim()
        .to_string();

    let branches: Vec<String> = run_git(root_path, &["branch", "--format=%(refname:short)"])
        .unwrap_or_default()
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
        .collect();

    let remote_url = run_git(root_path, &["config", "--get", "remote.origin.url"])
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let status: Vec<GitStatusEntry> = run_git(root_path, &["status", "--porcelain"])
        .unwrap_or_default()
        .lines()
        .filter_map(|line| {
            if line.len() < 4 {
                return None;
            }
            Some(GitStatusEntry {
                status: line[..2].trim().to_string(),
                path: line[3..].trim().to_string(),
            })
        })
        .collect();

    let log_raw = run_git(
        root_path,
        &["log", "-n", "40", "--pretty=format:%H\t%h\t%an\t%ad\t%s", "--date=short"],
    )
    .unwrap_or_default();

    let commits: Vec<GitCommitInfo> = log_raw
        .lines()
        .filter_map(|line| {
            let parts: Vec<&str> = line.splitn(5, '\t').collect();
            if parts.len() < 5 {
                return None;
            }
            Some(GitCommitInfo {
                hash: parts[0].to_string(),
                short_hash: parts[1].to_string(),
                author: parts[2].to_string(),
                date: parts[3].to_string(),
                message: parts[4].to_string(),
            })
        })
        .collect();

    Ok(GitRepoSummary {
        repo_root,
        branch,
        branches,
        remote_url,
        status,
        commits,
    })
}

pub fn git_commit_diff(repo_root: &Path, commit_hash: &str) -> XplorarResult<String> {
    run_git(repo_root, &["show", "--stat", "--patch", commit_hash])
}
