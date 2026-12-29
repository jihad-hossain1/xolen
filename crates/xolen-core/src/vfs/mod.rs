pub mod archive;
pub mod drives;
pub mod local;
pub mod root_helper;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::error::{XolenError, XolenResult};

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct VfsUri {
    pub scheme: String,
    pub path: String,
}

fn is_windows_local_path(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    let is_drive = bytes.len() >= 2
        && bytes[0].is_ascii_alphabetic()
        && bytes[1] == b':'
        && (bytes.len() == 2 || bytes[2] == b'\\' || bytes[2] == b'/');
    is_drive || raw.starts_with("\\\\")
}

impl VfsUri {
    pub fn file(path: impl AsRef<Path>) -> Self {
        Self {
            scheme: "file".to_string(),
            path: path.as_ref().to_string_lossy().to_string(),
        }
    }

    pub fn parse(raw: &str) -> XolenResult<Self> {
        if let Some((scheme, rest)) = raw.split_once("://") {
            if scheme.is_empty() {
                return Err(XolenError::InvalidUri(raw.to_string()));
            }
            let normalized_rest = if scheme.eq_ignore_ascii_case("file")
                && rest.starts_with('/')
                && is_windows_local_path(&rest[1..])
            {
                &rest[1..]
            } else {
                rest
            };
            Ok(Self {
                scheme: scheme.to_lowercase(),
                path: normalized_rest.to_string(),
            })
        } else if raw.starts_with('/') || is_windows_local_path(raw) {
            Ok(Self {
                scheme: "file".to_string(),
                path: raw.to_string(),
            })
        } else {
            Err(XolenError::InvalidUri(raw.to_string()))
        }
    }

    pub fn as_local_path(&self) -> XolenResult<PathBuf> {
        if self.scheme != "file" {
            return Err(XolenError::UnsupportedScheme(self.scheme.clone()));
        }
        Ok(PathBuf::from(&self.path))
    }

    pub fn to_uri_string(&self) -> String {
        format!("{}://{}", self.scheme, self.path)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EntryKind {
    Directory,
    File,
    Symlink,
    Archive,
    Other,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VfsEntry {
    pub uri: String,
    pub path: String,
    pub name: String,
    pub kind: EntryKind,
    pub size: u64,
    pub modified_ms: Option<i64>,
    pub is_hidden: bool,
    pub is_readonly: bool,
    pub is_symlink: bool,
    pub symlink_target: Option<String>,
    pub permissions_octal: Option<String>,
    pub extension: Option<String>,
    pub has_children_hint: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct VfsCapabilities {
    pub read: bool,
    pub write: bool,
    pub rename: bool,
    pub delete: bool,
    pub trash: bool,
    pub chmod: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SortField {
    #[default]
    Name,
    Size,
    Modified,
    Extension,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum SortOrder {
    #[default]
    Asc,
    Desc,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ListOptions {
    pub show_hidden: bool,
    pub hidden_paths: Vec<String>,
    pub sort_field: SortField,
    pub sort_order: SortOrder,
    pub folders_first: bool,
}

#[async_trait]
pub trait VfsProvider: Send + Sync {
    fn scheme(&self) -> &'static str;
    fn capabilities(&self) -> VfsCapabilities;

    async fn list_dir(&self, uri: &VfsUri, opts: &ListOptions) -> XolenResult<Vec<VfsEntry>>;
    async fn stat(&self, uri: &VfsUri) -> XolenResult<VfsEntry>;
    async fn read_range(&self, uri: &VfsUri, offset: u64, len: usize) -> XolenResult<Vec<u8>>;
    async fn create_dir(&self, uri: &VfsUri) -> XolenResult<()>;
    async fn create_file(&self, uri: &VfsUri) -> XolenResult<()>;
    async fn rename(&self, from: &VfsUri, to: &VfsUri) -> XolenResult<()>;
    async fn delete(&self, uri: &VfsUri, permanent: bool) -> XolenResult<()>;
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BatchDeleteFailure {
    pub uri: String,
    pub error: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct BatchDeleteResult {
    pub succeeded: Vec<String>,
    pub failed: Vec<BatchDeleteFailure>,
}

fn normalize_path_for_prefix(path: &str) -> String {
    let unified = path.replace('\\', "/");
    if unified == "/" {
        return "/".to_string();
    }
    let trimmed = unified.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".to_string()
    } else if trimmed.len() == 2 && trimmed.as_bytes()[1] == b':' {
        // Windows drive root like "C:" -> "C:/"
        format!("{trimmed}/")
    } else {
        trimmed.to_string()
    }
}

fn is_strict_child_path(parent: &str, candidate: &str) -> bool {
    let p = normalize_path_for_prefix(parent);
    let c = normalize_path_for_prefix(candidate);
    if p == c {
        return false;
    }
    if p.ends_with('/') {
        return c.starts_with(&p);
    }
    c.starts_with(&p) && c.as_bytes().get(p.len()) == Some(&b'/')
}

/// Deduplicates delete URIs and drops `file://` child paths whose ancestor directory
/// is also present in the same batch (so deleting the parent doesn't cause spurious
/// "not found" failures for already-deleted children).
pub fn deduplicate_delete_uris(uris: &[String]) -> Vec<String> {
    use std::collections::HashSet;

    let mut seen = HashSet::new();
    let mut unique: Vec<String> = Vec::with_capacity(uris.len());
    for raw in uris {
        if seen.insert(raw.clone()) {
            unique.push(raw.clone());
        }
    }

    let local_paths: Vec<Option<String>> = unique
        .iter()
        .map(|raw| {
            let parsed = VfsUri::parse(raw).ok()?;
            if parsed.scheme == "file" {
                Some(normalize_path_for_prefix(&parsed.path))
            } else {
                None
            }
        })
        .collect();

    let mut result = Vec::with_capacity(unique.len());
    for (idx, raw) in unique.iter().enumerate() {
        let Some(ref cand) = local_paths[idx] else {
            result.push(raw.clone());
            continue;
        };
        let has_ancestor = local_paths.iter().enumerate().any(|(other_idx, other)| {
            if other_idx == idx {
                return false;
            }
            match other {
                Some(parent) => is_strict_child_path(parent, cand),
                None => false,
            }
        });
        if !has_ancestor {
            result.push(raw.clone());
        }
    }
    result
}

pub struct VfsRouter {
    providers: HashMap<String, Arc<dyn VfsProvider>>,
}

impl VfsRouter {
    pub fn new() -> Self {
        Self {
            providers: HashMap::new(),
        }
    }

    pub fn with_default_providers() -> Self {
        let mut router = Self::new();
        router.register(Arc::new(local::LocalFsProvider::new()));
        router.register(Arc::new(archive::ArchiveVfsProvider::new()));
        router
    }

    pub fn register(&mut self, provider: Arc<dyn VfsProvider>) {
        self.providers
            .insert(provider.scheme().to_string(), provider);
    }

    pub fn provider_for(&self, uri: &VfsUri) -> XolenResult<Arc<dyn VfsProvider>> {
        self.providers
            .get(&uri.scheme)
            .cloned()
            .ok_or_else(|| XolenError::UnsupportedScheme(uri.scheme.clone()))
    }

    pub async fn list_dir(
        &self,
        raw_uri: &str,
        opts: &ListOptions,
    ) -> XolenResult<Vec<VfsEntry>> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?.list_dir(&uri, opts).await
    }

    pub async fn stat(&self, raw_uri: &str) -> XolenResult<VfsEntry> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?.stat(&uri).await
    }

    pub async fn read_range(
        &self,
        raw_uri: &str,
        offset: u64,
        len: usize,
    ) -> XolenResult<Vec<u8>> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?
            .read_range(&uri, offset, len)
            .await
    }

    pub async fn create_dir(&self, raw_uri: &str) -> XolenResult<()> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?.create_dir(&uri).await
    }

    pub async fn create_file(&self, raw_uri: &str) -> XolenResult<()> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?.create_file(&uri).await
    }

    pub async fn rename(&self, from_raw: &str, to_raw: &str) -> XolenResult<()> {
        let from = VfsUri::parse(from_raw)?;
        let to = VfsUri::parse(to_raw)?;
        if from.scheme != to.scheme {
            return Err(XolenError::InvalidArgument(
                "Cross-scheme rename is not supported; use move job instead".to_string(),
            ));
        }
        self.provider_for(&from)?.rename(&from, &to).await
    }

    pub async fn delete(&self, raw_uri: &str, permanent: bool) -> XolenResult<()> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?.delete(&uri, permanent).await
    }

    pub async fn delete_batch(&self, uris: &[String], permanent: bool) -> BatchDeleteResult {
        let deduped = deduplicate_delete_uris(uris);
        let mut out = BatchDeleteResult::default();
        for uri in deduped {
            match self.delete(&uri, permanent).await {
                Ok(()) => out.succeeded.push(uri),
                Err(err) => out.failed.push(BatchDeleteFailure {
                    uri,
                    error: err.to_string(),
                }),
            }
        }
        out
    }
}

impl Default for VfsRouter {
    fn default() -> Self {
        Self::with_default_providers()
    }
}
