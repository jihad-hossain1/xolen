use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Instant, UNIX_EPOCH};

use globset::{GlobBuilder, GlobMatcher};
use regex::Regex;
use serde::{Deserialize, Serialize};
use tokio_util::sync::CancellationToken;
use walkdir::WalkDir;

use crate::error::{XolenError, XolenResult};
use crate::vfs::{EntryKind, VfsEntry};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SearchMode {
    #[default]
    Files,
    Duplicates,
    Empty,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EntryTypeFilter {
    #[default]
    All,
    Files,
    Folders,
    Archives,
    Symlinks,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SearchQuery {
    pub root_path: String,
    #[serde(default)]
    pub root_paths: Vec<String>,
    #[serde(default)]
    pub mode: SearchMode,
    pub name_pattern: String,
    pub use_regex: bool,
    pub case_sensitive: bool,
    pub content_query: Option<String>,
    #[serde(default)]
    pub content_regex: bool,
    #[serde(default)]
    pub entry_type: EntryTypeFilter,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default)]
    pub exclude_patterns: Vec<String>,
    #[serde(default)]
    pub max_depth: Option<usize>,
    pub min_size: Option<u64>,
    pub max_size: Option<u64>,
    #[serde(default)]
    pub min_modified_ms: Option<i64>,
    #[serde(default)]
    pub max_modified_ms: Option<i64>,
    pub include_hidden: bool,
    #[serde(default)]
    pub search_in_archives: bool,
    pub max_results: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub entry: VfsEntry,
    pub matched_line: Option<String>,
    #[serde(default)]
    pub matched_line_number: Option<usize>,
    #[serde(default)]
    pub duplicate_group: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchProgressEvent {
    pub search_id: String,
    pub hits: Vec<SearchHit>,
    pub scanned: usize,
    pub matched: usize,
    pub done: bool,
    pub cancelled: bool,
    pub elapsed_ms: u64,
    pub truncated: bool,
}

fn effective_roots(query: &SearchQuery) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    let mut roots = Vec::new();
    let sources: Vec<&str> = if !query.root_paths.is_empty() {
        query.root_paths.iter().map(String::as_str).collect()
    } else {
        vec![query.root_path.as_str()]
    };
    for raw in sources {
        let clean = raw.trim();
        if clean.is_empty() {
            continue;
        }
        if seen.insert(clean.to_string()) {
            roots.push(PathBuf::from(clean));
        }
    }
    roots
}

fn compile_exclude_matchers(patterns: &[String]) -> Vec<(String, Option<GlobMatcher>)> {
    patterns
        .iter()
        .map(|p| p.trim())
        .filter(|p| !p.is_empty())
        .map(|p| {
            let matcher = GlobBuilder::new(p)
                .case_insensitive(true)
                .build()
                .ok()
                .map(|g| g.compile_matcher());
            (p.to_lowercase(), matcher)
        })
        .collect()
}

fn is_excluded(name: &str, matchers: &[(String, Option<GlobMatcher>)]) -> bool {
    if matchers.is_empty() {
        return false;
    }
    let lower = name.to_lowercase();
    matchers.iter().any(|(raw, glob)| {
        if lower == *raw {
            return true;
        }
        glob.as_ref().map(|g| g.is_match(name)).unwrap_or(false)
    })
}

fn normalize_extensions(exts: &[String]) -> HashSet<String> {
    exts.iter()
        .map(|e| e.trim().trim_start_matches('.').to_lowercase())
        .filter(|e| !e.is_empty())
        .collect()
}

fn classify_entry_kind(path: &Path, is_dir: bool) -> EntryKind {
    if is_dir {
        EntryKind::Directory
    } else if crate::vfs::archive::detect_archive_format(path).is_some() {
        EntryKind::Archive
    } else {
        EntryKind::File
    }
}

fn build_vfs_entry(
    path: &Path,
    name: String,
    meta: &fs::Metadata,
    is_symlink: bool,
) -> VfsEntry {
    let is_dir = meta.is_dir();
    let kind = classify_entry_kind(path, is_dir);
    let size = if is_dir { 0 } else { meta.len() };
    let path_str = path.to_string_lossy().to_string();
    let extension = if is_dir {
        None
    } else {
        path.extension().map(|e| e.to_string_lossy().to_lowercase())
    };
    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64);

    VfsEntry {
        uri: format!("file://{path_str}"),
        path: path_str,
        name: name.clone(),
        kind,
        size,
        modified_ms,
        is_hidden: name.starts_with('.'),
        is_readonly: meta.permissions().readonly(),
        is_symlink,
        symlink_target: None,
        permissions_octal: None,
        extension,
        has_children_hint: is_dir,
    }
}

/// Computes a fast, streaming 128-bit content fingerprint (dual independent 64-bit hashes)
/// using constant memory for accurate duplicate file detection.
pub fn compute_file_fingerprint(path: &Path, cancel: &CancellationToken) -> Option<(u64, u64)> {
    let mut file = fs::File::open(path).ok()?;
    let mut h1: u64 = 0xcbf29ce484222325; // FNV-1a 64-bit
    let mut h2: u64 = 0x517cc1b727220a95; // Independent mixing lane
    let mut buf = [0u8; 64 * 1024];
    loop {
        if cancel.is_cancelled() {
            return None;
        }
        let n = file.read(&mut buf).ok()?;
        if n == 0 {
            break;
        }
        for &b in &buf[..n] {
            h1 ^= u64::from(b);
            h1 = h1.wrapping_mul(0x100000001b3);
            h2 = h2.rotate_left(7).wrapping_add(u64::from(b)).wrapping_mul(0x9e3779b97f4a7c15);
        }
    }
    Some((h1, h2))
}

pub async fn search_files(
    query: SearchQuery,
    cancel: CancellationToken,
) -> XolenResult<Vec<SearchHit>> {
    search_files_streaming(String::new(), query, cancel, None).await
}

pub async fn search_files_streaming(
    search_id: String,
    query: SearchQuery,
    cancel: CancellationToken,
    on_progress: Option<Arc<dyn Fn(SearchProgressEvent) + Send + Sync>>,
) -> XolenResult<Vec<SearchHit>> {
    tokio::task::spawn_blocking(move || {
        let start = Instant::now();
        let roots = effective_roots(&query);
        if roots.is_empty() {
            return Err(XolenError::InvalidArgument(
                "At least one search folder is required.".to_string(),
            ));
        }
        for r in &roots {
            if !r.exists() {
                return Err(XolenError::NotFound(r.to_string_lossy().to_string()));
            }
        }

        let name_regex = if !query.name_pattern.is_empty() && query.use_regex {
            let pat = if query.case_sensitive {
                query.name_pattern.clone()
            } else {
                format!("(?i){}", query.name_pattern)
            };
            Some(Regex::new(&pat)?)
        } else {
            None
        };

        let name_glob = if !query.name_pattern.is_empty() && !query.use_regex {
            let pat = if query.name_pattern.contains('*') || query.name_pattern.contains('?') {
                query.name_pattern.clone()
            } else {
                format!("*{}*", query.name_pattern)
            };
            Some(
                GlobBuilder::new(&pat)
                    .case_insensitive(!query.case_sensitive)
                    .build()
                    .map_err(|e| XolenError::InvalidArgument(e.to_string()))?
                    .compile_matcher(),
            )
        } else {
            None
        };

        let content_raw = query
            .content_query
            .as_ref()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);

        let content_regex = if query.content_regex {
            if let Some(ref pat_raw) = content_raw {
                let pat = if query.case_sensitive {
                    pat_raw.clone()
                } else {
                    format!("(?i){pat_raw}")
                };
                Some(Regex::new(&pat)?)
            } else {
                None
            }
        } else {
            None
        };

        let content_needle = if !query.content_regex {
            content_raw.as_ref().map(|s| {
                if query.case_sensitive {
                    s.clone()
                } else {
                    s.to_lowercase()
                }
            })
        } else {
            None
        };

        let ext_set = normalize_extensions(&query.extensions);
        let exclude_matchers = compile_exclude_matchers(&query.exclude_patterns);
        let limit = query.max_results.unwrap_or(1000).max(1);

        let mut scanned: usize = 0;
        let mut matched: usize = 0;
        let mut truncated = false;
        let mut hits: Vec<SearchHit> = Vec::new();
        let mut pending_batch: Vec<SearchHit> = Vec::new();
        let mut last_emit = Instant::now();
        let mut seen_paths: HashSet<String> = HashSet::new();

        // For duplicate detection: bucket candidate files by exact byte size first.
        let mut size_buckets: HashMap<u64, Vec<VfsEntry>> = HashMap::new();

        let emit = |batch: Vec<SearchHit>,
                    scanned: usize,
                    matched: usize,
                    done: bool,
                    cancelled: bool,
                    truncated: bool| {
            if let Some(cb) = &on_progress {
                cb(SearchProgressEvent {
                    search_id: search_id.clone(),
                    hits: batch,
                    scanned,
                    matched,
                    done,
                    cancelled,
                    elapsed_ms: start.elapsed().as_millis() as u64,
                    truncated,
                });
            }
        };

        'outer: for root in &roots {
            let mut walker = WalkDir::new(root).follow_links(false);
            if let Some(depth) = query.max_depth {
                walker = walker.max_depth(depth.saturating_add(1));
            }
            for dent in walker
                .into_iter()
                .filter_entry(|e| {
                    if e.depth() == 0 {
                        return true;
                    }
                    let fname = e.file_name().to_string_lossy();
                    if !query.include_hidden && fname.starts_with('.') {
                        return false;
                    }
                    if is_excluded(&fname, &exclude_matchers) {
                        return false;
                    }
                    true
                })
                .flatten()
            {
                if cancel.is_cancelled() {
                    emit(
                        std::mem::take(&mut pending_batch),
                        scanned,
                        matched,
                        true,
                        true,
                        truncated,
                    );
                    return Ok(hits);
                }
                if dent.depth() == 0 {
                    continue;
                }
                scanned += 1;
                let path = dent.path();
                let name = dent.file_name().to_string_lossy().to_string();
                let is_symlink = dent.path_is_symlink();

                // Archive inner search (Files mode only)
                if query.mode == SearchMode::Files
                    && query.search_in_archives
                    && !query.name_pattern.is_empty()
                    && crate::vfs::archive::detect_archive_format(path).is_some()
                {
                    let needle = query.name_pattern.replace('*', "").to_lowercase();
                    if let Ok(inner_hits) =
                        crate::vfs::archive::search_inside_archive(path, &needle)
                    {
                        for entry in inner_hits {
                            if !seen_paths.insert(entry.path.clone()) {
                                continue;
                            }
                            let hit = SearchHit {
                                entry,
                                matched_line: Some("[Inside Archive]".to_string()),
                                matched_line_number: None,
                                duplicate_group: None,
                            };
                            matched += 1;
                            pending_batch.push(hit.clone());
                            hits.push(hit);
                            if hits.len() >= limit {
                                truncated = true;
                                break 'outer;
                            }
                        }
                    }
                }

                let Ok(meta) = dent.metadata() else {
                    continue;
                };
                let is_dir = meta.is_dir();
                let size = if is_dir { 0 } else { meta.len() };
                let kind = classify_entry_kind(path, is_dir);
                let modified_ms = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as i64);

                // Mode-specific pre-filters
                match query.mode {
                    SearchMode::Empty => {
                        if is_dir || is_symlink || size != 0 {
                            continue;
                        }
                    }
                    SearchMode::Duplicates => {
                        if is_dir || is_symlink || size == 0 {
                            continue;
                        }
                    }
                    SearchMode::Files => {}
                }

                // Entry type filter
                match query.entry_type {
                    EntryTypeFilter::All => {}
                    EntryTypeFilter::Files => {
                        if is_dir || is_symlink {
                            continue;
                        }
                    }
                    EntryTypeFilter::Folders => {
                        if !is_dir {
                            continue;
                        }
                    }
                    EntryTypeFilter::Archives => {
                        if kind != EntryKind::Archive {
                            continue;
                        }
                    }
                    EntryTypeFilter::Symlinks => {
                        if !is_symlink {
                            continue;
                        }
                    }
                }

                // Filename pattern check
                let name_ok = if let Some(re) = &name_regex {
                    re.is_match(&name)
                } else if let Some(glob) = &name_glob {
                    glob.is_match(&name)
                } else {
                    true
                };
                if !name_ok {
                    continue;
                }

                // Extension filter
                if !ext_set.is_empty() {
                    if is_dir {
                        continue;
                    }
                    let ext = path
                        .extension()
                        .map(|e| e.to_string_lossy().to_lowercase())
                        .unwrap_or_default();
                    if !ext_set.contains(&ext) {
                        continue;
                    }
                }

                // Size filters (Files & Duplicates modes)
                if query.mode != SearchMode::Empty {
                    if let Some(min) = query.min_size {
                        if size < min {
                            continue;
                        }
                    }
                    if let Some(max) = query.max_size {
                        if size > max {
                            continue;
                        }
                    }
                }

                // Modified date filters
                if let Some(min_ms) = query.min_modified_ms {
                    match modified_ms {
                        Some(m) if m >= min_ms => {}
                        _ => continue,
                    }
                }
                if let Some(max_ms) = query.max_modified_ms {
                    match modified_ms {
                        Some(m) if m <= max_ms => {}
                        _ => continue,
                    }
                }

                let path_str = path.to_string_lossy().to_string();
                if !seen_paths.insert(path_str) {
                    continue;
                }

                if query.mode == SearchMode::Duplicates {
                    let entry = build_vfs_entry(path, name, &meta, is_symlink);
                    size_buckets.entry(size).or_default().push(entry);
                    if last_emit.elapsed().as_millis() >= 120 {
                        emit(Vec::new(), scanned, matched, false, false, false);
                        last_emit = Instant::now();
                    }
                    continue;
                }

                // Content match (Files mode only)
                let mut matched_line = None;
                let mut matched_line_number = None;
                if query.mode == SearchMode::Files
                    && (content_regex.is_some() || content_needle.is_some())
                {
                    if is_dir || size > 10 * 1024 * 1024 {
                        continue;
                    }
                    let Ok(text) = fs::read_to_string(path) else {
                        continue;
                    };
                    let found = text.lines().enumerate().find(|(_, line)| {
                        if let Some(re) = &content_regex {
                            re.is_match(line)
                        } else if let Some(needle) = &content_needle {
                            if query.case_sensitive {
                                line.contains(needle)
                            } else {
                                line.to_lowercase().contains(needle)
                            }
                        } else {
                            false
                        }
                    });
                    match found {
                        Some((idx, line)) => {
                            matched_line_number = Some(idx + 1);
                            matched_line = Some(line.trim().chars().take(180).collect());
                        }
                        None => continue,
                    }
                }

                let hit = SearchHit {
                    entry: build_vfs_entry(path, name, &meta, is_symlink),
                    matched_line,
                    matched_line_number,
                    duplicate_group: None,
                };
                matched += 1;
                pending_batch.push(hit.clone());
                hits.push(hit);

                if pending_batch.len() >= 50 || last_emit.elapsed().as_millis() >= 100 {
                    emit(
                        std::mem::take(&mut pending_batch),
                        scanned,
                        matched,
                        false,
                        false,
                        false,
                    );
                    last_emit = Instant::now();
                }

                if hits.len() >= limit {
                    truncated = true;
                    break 'outer;
                }
            }
        }

        // Stage 2 of Duplicate Finder: hash only size-colliding files.
        if query.mode == SearchMode::Duplicates {
            let mut candidate_groups: Vec<(u64, Vec<VfsEntry>)> = size_buckets
                .into_iter()
                .filter(|(_, entries)| entries.len() >= 2)
                .collect();
            // Process largest potential savings first.
            candidate_groups.sort_by(|a, b| {
                let save_a = a.0.saturating_mul((a.1.len() as u64).saturating_sub(1));
                let save_b = b.0.saturating_mul((b.1.len() as u64).saturating_sub(1));
                save_b.cmp(&save_a)
            });

            let mut group_idx = 0usize;
            'dup: for (_size, entries) in candidate_groups {
                if cancel.is_cancelled() {
                    emit(
                        std::mem::take(&mut pending_batch),
                        scanned,
                        matched,
                        true,
                        true,
                        truncated,
                    );
                    return Ok(hits);
                }
                let mut by_hash: HashMap<(u64, u64), Vec<VfsEntry>> = HashMap::new();
                for entry in entries {
                    if let Some(fp) = compute_file_fingerprint(Path::new(&entry.path), &cancel) {
                        by_hash.entry(fp).or_default().push(entry);
                    } else if cancel.is_cancelled() {
                        emit(
                            std::mem::take(&mut pending_batch),
                            scanned,
                            matched,
                            true,
                            true,
                            truncated,
                        );
                        return Ok(hits);
                    }
                }
                for (_, dup_entries) in by_hash {
                    if dup_entries.len() < 2 {
                        continue;
                    }
                    group_idx += 1;
                    let group_label = format!("dup-{group_idx}");
                    for entry in dup_entries {
                        let hit = SearchHit {
                            entry,
                            matched_line: None,
                            matched_line_number: None,
                            duplicate_group: Some(group_label.clone()),
                        };
                        matched += 1;
                        pending_batch.push(hit.clone());
                        hits.push(hit);
                        if hits.len() >= limit {
                            truncated = true;
                            break 'dup;
                        }
                    }
                    if pending_batch.len() >= 25 || last_emit.elapsed().as_millis() >= 100 {
                        emit(
                            std::mem::take(&mut pending_batch),
                            scanned,
                            matched,
                            false,
                            false,
                            false,
                        );
                        last_emit = Instant::now();
                    }
                }
            }
        }

        emit(
            std::mem::take(&mut pending_batch),
            scanned,
            matched,
            true,
            false,
            truncated,
        );
        Ok(hits)
    })
    .await
    .map_err(|e| XolenError::CommandFailed(e.to_string()))?
}
