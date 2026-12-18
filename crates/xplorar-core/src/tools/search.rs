use std::fs;
use std::path::PathBuf;

use globset::GlobBuilder;
use regex::Regex;
use serde::{Deserialize, Serialize};
use tokio_util::sync::CancellationToken;
use walkdir::WalkDir;

use crate::error::{XplorarError, XplorarResult};
use crate::vfs::{EntryKind, VfsEntry};

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct SearchQuery {
    pub root_path: String,
    pub name_pattern: String,
    pub use_regex: bool,
    pub case_sensitive: bool,
    pub content_query: Option<String>,
    pub min_size: Option<u64>,
    pub max_size: Option<u64>,
    pub include_hidden: bool,
    #[serde(default)]
    pub search_in_archives: bool,
    pub max_results: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub entry: VfsEntry,
    pub matched_line: Option<String>,
}

pub async fn search_files(
    query: SearchQuery,
    cancel: CancellationToken,
) -> XplorarResult<Vec<SearchHit>> {
    tokio::task::spawn_blocking(move || {
        let root = PathBuf::from(&query.root_path);
        if !root.exists() {
            return Err(XplorarError::NotFound(query.root_path.clone()));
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
                    .map_err(|e| XplorarError::InvalidArgument(e.to_string()))?
                    .compile_matcher(),
            )
        } else {
            None
        };

        let content_needle = query
            .content_query
            .as_ref()
            .filter(|s| !s.is_empty())
            .map(|s| {
                if query.case_sensitive {
                    s.clone()
                } else {
                    s.to_lowercase()
                }
            });

        let limit = query.max_results.unwrap_or(1000);
        let mut hits = Vec::new();

        for dent in WalkDir::new(&root)
            .follow_links(false)
            .into_iter()
            .filter_entry(|e| {
                if e.depth() == 0 {
                    return true;
                }
                if query.include_hidden {
                    return true;
                }
                !e.file_name().to_string_lossy().starts_with('.')
            })
            .flatten()
        {
            if cancel.is_cancelled() {
                return Err(XplorarError::Cancelled);
            }
            if dent.depth() == 0 {
                continue;
            }
            let path = dent.path();
            let name = dent.file_name().to_string_lossy().to_string();

            if query.search_in_archives
                && !query.name_pattern.is_empty()
                && crate::vfs::archive::detect_archive_format(path).is_some()
            {
                let needle = query.name_pattern.replace('*', "").to_lowercase();
                if let Ok(inner_hits) = crate::vfs::archive::search_inside_archive(path, &needle) {
                    for entry in inner_hits {
                        hits.push(SearchHit {
                            entry,
                            matched_line: Some("[Inside Archive]".to_string()),
                        });
                        if hits.len() >= limit {
                            return Ok(hits);
                        }
                    }
                }
            }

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

            let Ok(meta) = dent.metadata() else {
                continue;
            };
            let is_dir = meta.is_dir();
            let size = if is_dir { 0 } else { meta.len() };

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

            let mut matched_line = None;
            if let Some(needle) = &content_needle {
                if is_dir || size > 10 * 1024 * 1024 {
                    continue;
                }
                let Ok(text) = fs::read_to_string(path) else {
                    continue;
                };
                let found = text.lines().find(|line| {
                    if query.case_sensitive {
                        line.contains(needle)
                    } else {
                        line.to_lowercase().contains(needle)
                    }
                });
                match found {
                    Some(line) => matched_line = Some(line.trim().chars().take(160).collect()),
                    None => continue,
                }
            }

            let path_str = path.to_string_lossy().to_string();
            let extension = if is_dir {
                None
            } else {
                path.extension().map(|e| e.to_string_lossy().to_lowercase())
            };
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64);

            hits.push(SearchHit {
                entry: VfsEntry {
                    uri: format!("file://{path_str}"),
                    path: path_str,
                    name: name.clone(),
                    kind: if is_dir {
                        EntryKind::Directory
                    } else {
                        EntryKind::File
                    },
                    size,
                    modified_ms,
                    is_hidden: name.starts_with('.'),
                    is_readonly: meta.permissions().readonly(),
                    is_symlink: dent.path_is_symlink(),
                    symlink_target: None,
                    permissions_octal: None,
                    extension,
                    has_children_hint: is_dir,
                },
                matched_line,
            });

            if hits.len() >= limit {
                break;
            }
        }

        Ok(hits)
    })
    .await
    .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
}
