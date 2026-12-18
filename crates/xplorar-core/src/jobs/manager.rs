use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tokio_util::sync::CancellationToken;
use walkdir::WalkDir;

use crate::error::{XplorarError, XplorarResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobKind {
    Copy,
    Move,
    Delete,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum JobStatus {
    Running,
    Completed,
    Cancelled,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum ConflictStrategy {
    #[default]
    Rename,
    Overwrite,
    Skip,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JobProgress {
    pub id: String,
    pub kind: JobKind,
    pub status: JobStatus,
    pub current_item: String,
    pub items_done: usize,
    pub items_total: usize,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub error: Option<String>,
}

pub type ProgressCallback = Arc<dyn Fn(JobProgress) + Send + Sync>;

#[derive(Default)]
pub struct JobManager {
    tokens: Mutex<HashMap<String, CancellationToken>>,
    jobs: Mutex<HashMap<String, JobProgress>>,
}

impl JobManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn list_jobs(&self) -> Vec<JobProgress> {
        let guard = self.jobs.lock().unwrap();
        guard.values().cloned().collect()
    }

    pub fn cancel_job(&self, id: &str) -> bool {
        let guard = self.tokens.lock().unwrap();
        if let Some(token) = guard.get(id) {
            token.cancel();
            true
        } else {
            false
        }
    }

    pub fn clear_finished(&self) {
        let mut jobs = self.jobs.lock().unwrap();
        jobs.retain(|_, j| j.status == JobStatus::Running);
    }

    pub fn start_transfer(
        self: &Arc<Self>,
        kind: JobKind,
        sources: Vec<String>,
        destination_dir: String,
        conflict: ConflictStrategy,
        on_progress: ProgressCallback,
    ) -> String {
        let id = uuid::Uuid::new_v4().to_string();
        let token = CancellationToken::new();

        let initial = JobProgress {
            id: id.clone(),
            kind,
            status: JobStatus::Running,
            current_item: "Scanning files...".to_string(),
            items_done: 0,
            items_total: sources.len(),
            bytes_done: 0,
            bytes_total: 0,
            error: None,
        };

        {
            self.tokens.lock().unwrap().insert(id.clone(), token.clone());
            self.jobs.lock().unwrap().insert(id.clone(), initial.clone());
        }
        on_progress(initial);

        let manager = Arc::clone(self);
        let job_id = id.clone();

        tokio::task::spawn_blocking(move || {
            let res = run_transfer_blocking(
                &job_id,
                kind,
                &sources,
                Path::new(&destination_dir),
                conflict,
                &token,
                &manager,
                &on_progress,
            );

            let final_state = {
                let mut jobs = manager.jobs.lock().unwrap();
                let entry = jobs.get_mut(&job_id).unwrap();
                match res {
                    Ok(()) => {
                        entry.status = JobStatus::Completed;
                        entry.current_item = "Done".to_string();
                    }
                    Err(XplorarError::Cancelled) => {
                        entry.status = JobStatus::Cancelled;
                        entry.current_item = "Cancelled".to_string();
                    }
                    Err(err) => {
                        entry.status = JobStatus::Failed;
                        entry.error = Some(err.to_string());
                    }
                }
                entry.clone()
            };

            manager.tokens.lock().unwrap().remove(&job_id);
            on_progress(final_state);
        });

        id
    }
}

fn unique_target_path(dst: &Path) -> PathBuf {
    if !dst.exists() {
        return dst.to_path_buf();
    }
    let parent = dst.parent().unwrap_or_else(|| Path::new("/"));
    let stem = dst
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "item".to_string());
    let ext = dst.extension().map(|e| e.to_string_lossy().to_string());

    for n in 1..10_000 {
        let candidate_name = match &ext {
            Some(e) => format!("{stem} ({n}).{e}"),
            None => format!("{stem} ({n})"),
        };
        let candidate = parent.join(candidate_name);
        if !candidate.exists() {
            return candidate;
        }
    }
    dst.to_path_buf()
}

fn copy_file_chunked(
    src: &Path,
    dst: &Path,
    token: &CancellationToken,
    on_bytes: &mut dyn FnMut(u64),
) -> XplorarResult<()> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut reader = fs::File::open(src)?;
    let mut writer = fs::File::create(dst)?;
    let mut buf = vec![0u8; 256 * 1024];

    loop {
        if token.is_cancelled() {
            let _ = fs::remove_file(dst);
            return Err(XplorarError::Cancelled);
        }
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        writer.write_all(&buf[..n])?;
        on_bytes(n as u64);
    }

    if let Ok(meta) = fs::metadata(src) {
        let _ = fs::set_permissions(dst, meta.permissions());
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn run_transfer_blocking(
    job_id: &str,
    kind: JobKind,
    sources: &[String],
    dest_dir: &Path,
    conflict: ConflictStrategy,
    token: &CancellationToken,
    manager: &JobManager,
    on_progress: &ProgressCallback,
) -> XplorarResult<()> {
    if !dest_dir.is_dir() {
        return Err(XplorarError::NotFound(dest_dir.to_string_lossy().to_string()));
    }

    // Pre-scan total items and bytes
    let mut bytes_total: u64 = 0;
    let mut items_total: usize = 0;
    for raw in sources {
        if token.is_cancelled() {
            return Err(XplorarError::Cancelled);
        }
        let src = Path::new(raw);
        if src.is_dir() {
            for entry in WalkDir::new(src).into_iter().flatten() {
                if entry.file_type().is_file() {
                    items_total += 1;
                    bytes_total += entry.metadata().map(|m| m.len()).unwrap_or(0);
                }
            }
        } else if src.exists() {
            items_total += 1;
            bytes_total += fs::metadata(src).map(|m| m.len()).unwrap_or(0);
        }
    }

    let mut items_done: usize = 0;
    let mut bytes_done: u64 = 0;

    let emit = |current: &str, done_items: usize, done_bytes: u64| {
        let snapshot = {
            let mut jobs = manager.jobs.lock().unwrap();
            let entry = jobs.get_mut(job_id).unwrap();
            entry.current_item = current.to_string();
            entry.items_done = done_items;
            entry.items_total = items_total.max(1);
            entry.bytes_done = done_bytes;
            entry.bytes_total = bytes_total;
            entry.clone()
        };
        on_progress(snapshot);
    };

    for raw in sources {
        if token.is_cancelled() {
            return Err(XplorarError::Cancelled);
        }
        let src = Path::new(raw);
        let Some(name) = src.file_name() else {
            continue;
        };
        let initial_target = dest_dir.join(name);
        let target = if initial_target.exists() {
            match conflict {
                ConflictStrategy::Skip => continue,
                ConflictStrategy::Overwrite => initial_target,
                ConflictStrategy::Rename => unique_target_path(&initial_target),
            }
        } else {
            initial_target
        };

        // Fast-path atomic rename for Move on same filesystem
        if kind == JobKind::Move && fs::rename(src, &target).is_ok() {
            let moved_bytes = if target.is_file() {
                fs::metadata(&target).map(|m| m.len()).unwrap_or(0)
            } else {
                0
            };
            items_done += 1;
            bytes_done += moved_bytes;
            emit(&name.to_string_lossy(), items_done, bytes_done);
            continue;
        }

        if src.is_dir() {
            fs::create_dir_all(&target)?;
            for entry in WalkDir::new(src).into_iter().flatten() {
                if token.is_cancelled() {
                    return Err(XplorarError::Cancelled);
                }
                let rel = entry.path().strip_prefix(src).unwrap_or(entry.path());
                let dst_path = target.join(rel);
                if entry.file_type().is_dir() {
                    fs::create_dir_all(&dst_path)?;
                } else if entry.file_type().is_file() {
                    let label = entry.file_name().to_string_lossy().to_string();
                    copy_file_chunked(entry.path(), &dst_path, token, &mut |n| {
                        bytes_done += n;
                    })?;
                    items_done += 1;
                    emit(&label, items_done, bytes_done);
                }
            }
            if kind == JobKind::Move {
                fs::remove_dir_all(src)?;
            }
        } else {
            let label = name.to_string_lossy().to_string();
            copy_file_chunked(src, &target, token, &mut |n| {
                bytes_done += n;
            })?;
            if kind == JobKind::Move {
                fs::remove_file(src)?;
            }
            items_done += 1;
            emit(&label, items_done, bytes_done);
        }
    }

    Ok(())
}
