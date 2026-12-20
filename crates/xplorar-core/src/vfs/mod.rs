pub mod archive;
pub mod drives;
pub mod local;
pub mod root_helper;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::error::{XplorarError, XplorarResult};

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

    pub fn parse(raw: &str) -> XplorarResult<Self> {
        if let Some((scheme, rest)) = raw.split_once("://") {
            if scheme.is_empty() {
                return Err(XplorarError::InvalidUri(raw.to_string()));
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
            Err(XplorarError::InvalidUri(raw.to_string()))
        }
    }

    pub fn as_local_path(&self) -> XplorarResult<PathBuf> {
        if self.scheme != "file" {
            return Err(XplorarError::UnsupportedScheme(self.scheme.clone()));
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

    async fn list_dir(&self, uri: &VfsUri, opts: &ListOptions) -> XplorarResult<Vec<VfsEntry>>;
    async fn stat(&self, uri: &VfsUri) -> XplorarResult<VfsEntry>;
    async fn read_range(&self, uri: &VfsUri, offset: u64, len: usize) -> XplorarResult<Vec<u8>>;
    async fn create_dir(&self, uri: &VfsUri) -> XplorarResult<()>;
    async fn create_file(&self, uri: &VfsUri) -> XplorarResult<()>;
    async fn rename(&self, from: &VfsUri, to: &VfsUri) -> XplorarResult<()>;
    async fn delete(&self, uri: &VfsUri, permanent: bool) -> XplorarResult<()>;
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

    pub fn provider_for(&self, uri: &VfsUri) -> XplorarResult<Arc<dyn VfsProvider>> {
        self.providers
            .get(&uri.scheme)
            .cloned()
            .ok_or_else(|| XplorarError::UnsupportedScheme(uri.scheme.clone()))
    }

    pub async fn list_dir(
        &self,
        raw_uri: &str,
        opts: &ListOptions,
    ) -> XplorarResult<Vec<VfsEntry>> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?.list_dir(&uri, opts).await
    }

    pub async fn stat(&self, raw_uri: &str) -> XplorarResult<VfsEntry> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?.stat(&uri).await
    }

    pub async fn read_range(
        &self,
        raw_uri: &str,
        offset: u64,
        len: usize,
    ) -> XplorarResult<Vec<u8>> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?
            .read_range(&uri, offset, len)
            .await
    }

    pub async fn create_dir(&self, raw_uri: &str) -> XplorarResult<()> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?.create_dir(&uri).await
    }

    pub async fn create_file(&self, raw_uri: &str) -> XplorarResult<()> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?.create_file(&uri).await
    }

    pub async fn rename(&self, from_raw: &str, to_raw: &str) -> XplorarResult<()> {
        let from = VfsUri::parse(from_raw)?;
        let to = VfsUri::parse(to_raw)?;
        if from.scheme != to.scheme {
            return Err(XplorarError::InvalidArgument(
                "Cross-scheme rename is not supported; use move job instead".to_string(),
            ));
        }
        self.provider_for(&from)?.rename(&from, &to).await
    }

    pub async fn delete(&self, raw_uri: &str, permanent: bool) -> XplorarResult<()> {
        let uri = VfsUri::parse(raw_uri)?;
        self.provider_for(&uri)?.delete(&uri, permanent).await
    }
}

impl Default for VfsRouter {
    fn default() -> Self {
        Self::with_default_providers()
    }
}
