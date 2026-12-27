use std::fs;
use std::io::Cursor;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use argon2::Argon2;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};

use crate::error::{XolenError, XolenResult};

const VERIFIER_PLAINTEXT: &[u8] = b"XOLEN_VAULT_V1";
const LEGACY_VERIFIER_PLAINTEXT: &[u8] = b"LINUX_XPLORAR_VAULT_V1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultEntry {
    pub id: String,
    pub name: String,
    pub original_path: String,
    pub size: u64,
    pub added_at_ms: i64,
    #[serde(default)]
    pub is_dir: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultStatus {
    pub initialized: bool,
    pub unlocked: bool,
    pub item_count: usize,
    pub vault_dir: String,
    #[serde(default)]
    pub has_recovery_key: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultInitResult {
    pub status: VaultStatus,
    pub recovery_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct VaultMeta {
    salt_b64: String,
    verifier_b64: String,
    /// v2 envelope: DEK wrapped with password-derived KEK. Absent in legacy v1 vaults.
    #[serde(default)]
    wrapped_key_b64: Option<String>,
    /// Optional recovery KEK salt.
    #[serde(default)]
    recovery_salt_b64: Option<String>,
    /// Optional DEK wrapped with recovery-key-derived KEK.
    #[serde(default)]
    recovery_wrapped_key_b64: Option<String>,
}

pub struct VaultService {
    vault_dir: PathBuf,
    unlocked_key: Mutex<Option<[u8; 32]>>,
}

impl VaultService {
    pub fn new(vault_dir: PathBuf) -> Self {
        Self {
            vault_dir,
            unlocked_key: Mutex::new(None),
        }
    }

    pub fn default_location() -> Self {
        let dir = crate::platform::app_data_dir().join("vault");
        Self::new(dir)
    }

    fn meta_path(&self) -> PathBuf {
        self.vault_dir.join("meta.json")
    }

    fn index_path(&self) -> PathBuf {
        self.vault_dir.join("index.enc")
    }

    fn blobs_dir(&self) -> PathBuf {
        self.vault_dir.join("blobs")
    }

    fn derive_key(secret: &str, salt: &[u8]) -> XolenResult<[u8; 32]> {
        let mut key = [0u8; 32];
        Argon2::default()
            .hash_password_into(secret.as_bytes(), salt, &mut key)
            .map_err(|e| XolenError::CommandFailed(format!("Key derivation failed: {e}")))?;
        Ok(key)
    }

    /// Generates a formatted 128-bit recovery key: `XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX`.
    fn generate_recovery_key() -> String {
        let mut raw = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut raw);
        let hex: String = raw.iter().map(|b| format!("{b:02X}")).collect();
        hex.as_bytes()
            .chunks(4)
            .map(|c| std::str::from_utf8(c).unwrap_or(""))
            .collect::<Vec<_>>()
            .join("-")
    }

    fn normalize_recovery_key(input: &str) -> String {
        input
            .chars()
            .filter(|c| c.is_ascii_alphanumeric())
            .map(|c| c.to_ascii_uppercase())
            .collect()
    }

    fn encrypt_bytes(key_bytes: &[u8; 32], plaintext: &[u8]) -> XolenResult<Vec<u8>> {
        let key = Key::<Aes256Gcm>::from_slice(key_bytes);
        let cipher = Aes256Gcm::new(key);
        let mut nonce_bytes = [0u8; 12];
        rand::thread_rng().fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = cipher
            .encrypt(nonce, plaintext)
            .map_err(|e| XolenError::CommandFailed(format!("Encryption failed: {e}")))?;
        let mut out = Vec::with_capacity(12 + ciphertext.len());
        out.extend_from_slice(&nonce_bytes);
        out.extend_from_slice(&ciphertext);
        Ok(out)
    }

    fn decrypt_bytes(key_bytes: &[u8; 32], data: &[u8]) -> XolenResult<Vec<u8>> {
        if data.len() < 12 {
            return Err(XolenError::InvalidArgument(
                "Corrupted encrypted payload".to_string(),
            ));
        }
        let key = Key::<Aes256Gcm>::from_slice(key_bytes);
        let cipher = Aes256Gcm::new(key);
        let nonce = Nonce::from_slice(&data[..12]);
        cipher
            .decrypt(nonce, &data[12..])
            .map_err(|_| XolenError::PermissionDenied("Invalid vault password or corrupted data".to_string()))
    }

    fn decode_key_from_bytes(bytes: &[u8]) -> XolenResult<[u8; 32]> {
        if bytes.len() != 32 {
            return Err(XolenError::CommandFailed("Corrupted wrapped vault key".to_string()));
        }
        let mut key = [0u8; 32];
        key.copy_from_slice(bytes);
        Ok(key)
    }

    fn load_meta(&self) -> XolenResult<VaultMeta> {
        if !self.meta_path().exists() {
            return Err(XolenError::NotFound("Vault has not been initialized yet".to_string()));
        }
        let meta: VaultMeta = serde_json::from_str(&fs::read_to_string(self.meta_path())?)?;
        Ok(meta)
    }

    fn unwrap_dek_with_password(&self, meta: &VaultMeta, password: &str) -> XolenResult<[u8; 32]> {
        let salt = base64::engine::general_purpose::STANDARD
            .decode(&meta.salt_b64)
            .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
        let verifier = base64::engine::general_purpose::STANDARD
            .decode(&meta.verifier_b64)
            .map_err(|e| XolenError::CommandFailed(e.to_string()))?;

        let derived = Self::derive_key(password, &salt)?;
        let dek = if let Some(wrapped_b64) = &meta.wrapped_key_b64 {
            let wrapped = base64::engine::general_purpose::STANDARD
                .decode(wrapped_b64)
                .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
            let dek_bytes = Self::decrypt_bytes(&derived, &wrapped)?;
            Self::decode_key_from_bytes(&dek_bytes)?
        } else {
            // Legacy v1 vault: password-derived key is directly the DEK
            derived
        };

        let plain = Self::decrypt_bytes(&dek, &verifier)?;
        if plain != VERIFIER_PLAINTEXT && plain != LEGACY_VERIFIER_PLAINTEXT {
            return Err(XolenError::PermissionDenied("Incorrect vault password".to_string()));
        }
        Ok(dek)
    }

    fn current_key(&self) -> XolenResult<[u8; 32]> {
        self.unlocked_key
            .lock()
            .unwrap()
            .ok_or_else(|| XolenError::PermissionDenied("Vault is locked".to_string()))
    }

    fn read_index_with_key(&self, key: &[u8; 32]) -> XolenResult<Vec<VaultEntry>> {
        let idx = self.index_path();
        if !idx.exists() {
            return Ok(Vec::new());
        }
        let enc = fs::read(idx)?;
        let plain = Self::decrypt_bytes(key, &enc)?;
        let entries: Vec<VaultEntry> = serde_json::from_slice(&plain)?;
        Ok(entries)
    }

    fn write_index_with_key(&self, key: &[u8; 32], entries: &[VaultEntry]) -> XolenResult<()> {
        let plain = serde_json::to_vec(entries)?;
        let enc = Self::encrypt_bytes(key, &plain)?;
        fs::write(self.index_path(), enc)?;
        Ok(())
    }

    pub fn status(&self) -> VaultStatus {
        let initialized = self.meta_path().exists();
        let has_recovery_key = self
            .load_meta()
            .map(|m| m.recovery_salt_b64.is_some() && m.recovery_wrapped_key_b64.is_some())
            .unwrap_or(false);
        let key_opt = *self.unlocked_key.lock().unwrap();
        let item_count = key_opt
            .and_then(|k| self.read_index_with_key(&k).ok())
            .map(|v| v.len())
            .unwrap_or(0);
        VaultStatus {
            initialized,
            unlocked: key_opt.is_some(),
            item_count,
            vault_dir: self.vault_dir.to_string_lossy().to_string(),
            has_recovery_key,
        }
    }

    pub fn init(&self, password: &str) -> XolenResult<VaultInitResult> {
        if password.len() < 4 {
            return Err(XolenError::InvalidArgument(
                "Vault password must be at least 4 characters".to_string(),
            ));
        }
        if self.meta_path().exists() {
            return Err(XolenError::AlreadyExists("Vault is already initialized".to_string()));
        }
        fs::create_dir_all(self.blobs_dir())?;

        // Generate random 256-bit Data Encryption Key (DEK)
        let mut dek = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut dek);

        // Wrap DEK with password KEK
        let mut salt = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut salt);
        let password_kek = Self::derive_key(password, &salt)?;
        let wrapped_key = Self::encrypt_bytes(&password_kek, &dek)?;

        // Generate one-time Recovery Key and wrap the same DEK
        let recovery_key = Self::generate_recovery_key();
        let normalized_rk = Self::normalize_recovery_key(&recovery_key);
        let mut recovery_salt = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut recovery_salt);
        let recovery_kek = Self::derive_key(&normalized_rk, &recovery_salt)?;
        let recovery_wrapped = Self::encrypt_bytes(&recovery_kek, &dek)?;

        let verifier = Self::encrypt_bytes(&dek, VERIFIER_PLAINTEXT)?;

        let meta = VaultMeta {
            salt_b64: base64::engine::general_purpose::STANDARD.encode(salt),
            verifier_b64: base64::engine::general_purpose::STANDARD.encode(verifier),
            wrapped_key_b64: Some(base64::engine::general_purpose::STANDARD.encode(wrapped_key)),
            recovery_salt_b64: Some(
                base64::engine::general_purpose::STANDARD.encode(recovery_salt),
            ),
            recovery_wrapped_key_b64: Some(
                base64::engine::general_purpose::STANDARD.encode(recovery_wrapped),
            ),
        };
        fs::write(self.meta_path(), serde_json::to_string_pretty(&meta)?)?;
        self.write_index_with_key(&dek, &[])?;
        *self.unlocked_key.lock().unwrap() = Some(dek);
        Ok(VaultInitResult {
            status: self.status(),
            recovery_key,
        })
    }

    pub fn unlock(&self, password: &str) -> XolenResult<VaultStatus> {
        let meta = self.load_meta()?;
        let dek = self.unwrap_dek_with_password(&meta, password)?;
        *self.unlocked_key.lock().unwrap() = Some(dek);
        Ok(self.status())
    }

    pub fn change_password(
        &self,
        current_password: &str,
        new_password: &str,
    ) -> XolenResult<VaultStatus> {
        if new_password.len() < 4 {
            return Err(XolenError::InvalidArgument(
                "New vault password must be at least 4 characters".to_string(),
            ));
        }
        let mut meta = self.load_meta()?;
        let dek = self.unwrap_dek_with_password(&meta, current_password)?;

        let mut new_salt = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut new_salt);
        let new_kek = Self::derive_key(new_password, &new_salt)?;
        let new_wrapped = Self::encrypt_bytes(&new_kek, &dek)?;

        meta.salt_b64 = base64::engine::general_purpose::STANDARD.encode(new_salt);
        meta.wrapped_key_b64 = Some(base64::engine::general_purpose::STANDARD.encode(new_wrapped));
        fs::write(self.meta_path(), serde_json::to_string_pretty(&meta)?)?;
        *self.unlocked_key.lock().unwrap() = Some(dek);
        Ok(self.status())
    }

    pub fn regenerate_recovery_key(&self) -> XolenResult<String> {
        let dek = self.current_key()?;
        let mut meta = self.load_meta()?;

        let recovery_key = Self::generate_recovery_key();
        let normalized_rk = Self::normalize_recovery_key(&recovery_key);
        let mut recovery_salt = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut recovery_salt);
        let recovery_kek = Self::derive_key(&normalized_rk, &recovery_salt)?;
        let recovery_wrapped = Self::encrypt_bytes(&recovery_kek, &dek)?;

        meta.recovery_salt_b64 =
            Some(base64::engine::general_purpose::STANDARD.encode(recovery_salt));
        meta.recovery_wrapped_key_b64 =
            Some(base64::engine::general_purpose::STANDARD.encode(recovery_wrapped));
        fs::write(self.meta_path(), serde_json::to_string_pretty(&meta)?)?;
        Ok(recovery_key)
    }

    pub fn recover_with_key(
        &self,
        recovery_key: &str,
        new_password: &str,
    ) -> XolenResult<VaultStatus> {
        if new_password.len() < 4 {
            return Err(XolenError::InvalidArgument(
                "New vault password must be at least 4 characters".to_string(),
            ));
        }
        let mut meta = self.load_meta()?;
        let (Some(rec_salt_b64), Some(rec_wrapped_b64)) = (
            meta.recovery_salt_b64.as_ref(),
            meta.recovery_wrapped_key_b64.as_ref(),
        ) else {
            return Err(XolenError::InvalidArgument(
                "No recovery key is configured for this vault".to_string(),
            ));
        };

        let normalized_rk = Self::normalize_recovery_key(recovery_key);
        if normalized_rk.is_empty() {
            return Err(XolenError::InvalidArgument(
                "Recovery key cannot be empty".to_string(),
            ));
        }

        let rec_salt = base64::engine::general_purpose::STANDARD
            .decode(rec_salt_b64)
            .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
        let rec_wrapped = base64::engine::general_purpose::STANDARD
            .decode(rec_wrapped_b64)
            .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
        let verifier = base64::engine::general_purpose::STANDARD
            .decode(&meta.verifier_b64)
            .map_err(|e| XolenError::CommandFailed(e.to_string()))?;

        let rec_kek = Self::derive_key(&normalized_rk, &rec_salt)?;
        let dek_bytes = Self::decrypt_bytes(&rec_kek, &rec_wrapped)
            .map_err(|_| XolenError::PermissionDenied("Invalid recovery key".to_string()))?;
        let dek = Self::decode_key_from_bytes(&dek_bytes)?;

        let plain = Self::decrypt_bytes(&dek, &verifier)?;
        if plain != VERIFIER_PLAINTEXT && plain != LEGACY_VERIFIER_PLAINTEXT {
            return Err(XolenError::PermissionDenied("Invalid recovery key".to_string()));
        }

        // Re-wrap DEK with the new master password
        let mut new_salt = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut new_salt);
        let new_kek = Self::derive_key(new_password, &new_salt)?;
        let new_wrapped = Self::encrypt_bytes(&new_kek, &dek)?;

        meta.salt_b64 = base64::engine::general_purpose::STANDARD.encode(new_salt);
        meta.wrapped_key_b64 = Some(base64::engine::general_purpose::STANDARD.encode(new_wrapped));
        fs::write(self.meta_path(), serde_json::to_string_pretty(&meta)?)?;
        *self.unlocked_key.lock().unwrap() = Some(dek);
        Ok(self.status())
    }

    pub fn reset_vault(&self) -> XolenResult<VaultStatus> {
        *self.unlocked_key.lock().unwrap() = None;
        if self.meta_path().exists() {
            fs::remove_file(self.meta_path())?;
        }
        if self.index_path().exists() {
            fs::remove_file(self.index_path())?;
        }
        if self.blobs_dir().exists() {
            fs::remove_dir_all(self.blobs_dir())?;
        }
        Ok(self.status())
    }

    pub fn lock(&self) -> VaultStatus {
        *self.unlocked_key.lock().unwrap() = None;
        self.status()
    }

    pub fn list_entries(&self) -> XolenResult<Vec<VaultEntry>> {
        let key = self.current_key()?;
        self.read_index_with_key(&key)
    }

    fn pack_dir_to_tar(dir: &Path) -> XolenResult<(Vec<u8>, u64)> {
        let mut total_size = 0u64;
        for entry in walkdir::WalkDir::new(dir).follow_links(false).into_iter().flatten() {
            if entry.file_type().is_file() {
                total_size = total_size.saturating_add(entry.metadata().map(|m| m.len()).unwrap_or(0));
            }
        }
        let mut builder = tar::Builder::new(Vec::new());
        builder.follow_symlinks(false);
        builder
            .append_dir_all(".", dir)
            .map_err(|e| XolenError::CommandFailed(format!("Failed to archive directory: {e}")))?;
        let bytes = builder
            .into_inner()
            .map_err(|e| XolenError::CommandFailed(format!("Failed to finalize directory archive: {e}")))?;
        Ok((bytes, total_size))
    }

    fn unpack_tar_safely(tar_bytes: &[u8], dest_dir: &Path) -> XolenResult<()> {
        fs::create_dir_all(dest_dir)?;
        let mut archive = tar::Archive::new(Cursor::new(tar_bytes));
        for entry_res in archive
            .entries()
            .map_err(|e| XolenError::CommandFailed(format!("Failed to read vault archive: {e}")))?
        {
            let mut entry = entry_res
                .map_err(|e| XolenError::CommandFailed(format!("Corrupted vault archive entry: {e}")))?;
            let rel_path = entry
                .path()
                .map_err(|e| XolenError::CommandFailed(format!("Invalid archive path: {e}")))?
                .into_owned();
            let mut clean = PathBuf::new();
            for comp in rel_path.components() {
                match comp {
                    Component::Normal(c) => clean.push(c),
                    Component::CurDir => {}
                    Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                        return Err(XolenError::PermissionDenied(
                            "Unsafe path inside vault directory archive".to_string(),
                        ));
                    }
                }
            }
            if clean.as_os_str().is_empty() {
                continue;
            }
            let out_path = dest_dir.join(clean);
            if entry.header().entry_type().is_dir() {
                fs::create_dir_all(&out_path)?;
            } else if entry.header().entry_type().is_file() {
                if let Some(parent) = out_path.parent() {
                    fs::create_dir_all(parent)?;
                }
                entry.unpack(&out_path).map_err(|e| {
                    XolenError::CommandFailed(format!("Failed to extract vault file: {e}"))
                })?;
            }
        }
        Ok(())
    }

    pub fn add_files(&self, paths: &[String], delete_originals: bool) -> XolenResult<Vec<VaultEntry>> {
        let key = self.current_key()?;
        fs::create_dir_all(self.blobs_dir())?;
        let mut index = self.read_index_with_key(&key)?;
        let mut added = Vec::new();

        for raw in paths {
            let p = Path::new(raw);
            let is_dir = p.is_dir();
            if !is_dir && !p.is_file() {
                continue;
            }

            let (plain, display_size) = if is_dir {
                Self::pack_dir_to_tar(p)?
            } else {
                let bytes = fs::read(p)?;
                let len = bytes.len() as u64;
                (bytes, len)
            };

            let enc = Self::encrypt_bytes(&key, &plain)?;
            let id = uuid::Uuid::new_v4().to_string();
            fs::write(self.blobs_dir().join(format!("{id}.enc")), enc)?;

            let now_ms = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            let entry = VaultEntry {
                id,
                name: p
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| if is_dir { "folder".to_string() } else { "file".to_string() }),
                original_path: raw.clone(),
                size: display_size,
                added_at_ms: now_ms,
                is_dir,
            };
            if delete_originals {
                if is_dir {
                    let _ = fs::remove_dir_all(p);
                } else {
                    let _ = fs::remove_file(p);
                }
            }
            index.push(entry.clone());
            added.push(entry);
        }

        self.write_index_with_key(&key, &index)?;
        Ok(added)
    }

    pub fn extract_file(&self, id: &str, dest_dir: &Path) -> XolenResult<String> {
        let key = self.current_key()?;
        let index = self.read_index_with_key(&key)?;
        let entry = index
            .iter()
            .find(|e| e.id == id)
            .ok_or_else(|| XolenError::NotFound(id.to_string()))?;

        let blob_path = self.blobs_dir().join(format!("{id}.enc"));
        let enc = fs::read(blob_path)?;
        let plain = Self::decrypt_bytes(&key, &enc)?;

        fs::create_dir_all(dest_dir)?;
        let out_path = dest_dir.join(&entry.name);
        if entry.is_dir {
            Self::unpack_tar_safely(&plain, &out_path)?;
        } else {
            fs::write(&out_path, plain)?;
        }
        Ok(out_path.to_string_lossy().to_string())
    }

    pub fn delete_file(&self, id: &str) -> XolenResult<()> {
        let key = self.current_key()?;
        let mut index = self.read_index_with_key(&key)?;
        index.retain(|e| e.id != id);
        let blob_path = self.blobs_dir().join(format!("{id}.enc"));
        if blob_path.exists() {
            let _ = fs::remove_file(blob_path);
        }
        self.write_index_with_key(&key, &index)?;
        Ok(())
    }
}
