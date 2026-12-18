use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use argon2::Argon2;
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};

use crate::error::{XplorarError, XplorarResult};

const VERIFIER_PLAINTEXT: &[u8] = b"LINUX_XPLORAR_VAULT_V1";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultEntry {
    pub id: String,
    pub name: String,
    pub original_path: String,
    pub size: u64,
    pub added_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VaultStatus {
    pub initialized: bool,
    pub unlocked: bool,
    pub item_count: usize,
    pub vault_dir: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct VaultMeta {
    salt_b64: String,
    verifier_b64: String,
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
        let dir = dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("/tmp"))
            .join("linux-xplorar")
            .join("vault");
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

    fn derive_key(password: &str, salt: &[u8]) -> XplorarResult<[u8; 32]> {
        let mut key = [0u8; 32];
        Argon2::default()
            .hash_password_into(password.as_bytes(), salt, &mut key)
            .map_err(|e| XplorarError::CommandFailed(format!("Key derivation failed: {e}")))?;
        Ok(key)
    }

    fn encrypt_bytes(key_bytes: &[u8; 32], plaintext: &[u8]) -> XplorarResult<Vec<u8>> {
        let key = Key::<Aes256Gcm>::from_slice(key_bytes);
        let cipher = Aes256Gcm::new(key);
        let mut nonce_bytes = [0u8; 12];
        rand::thread_rng().fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = cipher
            .encrypt(nonce, plaintext)
            .map_err(|e| XplorarError::CommandFailed(format!("Encryption failed: {e}")))?;
        let mut out = Vec::with_capacity(12 + ciphertext.len());
        out.extend_from_slice(&nonce_bytes);
        out.extend_from_slice(&ciphertext);
        Ok(out)
    }

    fn decrypt_bytes(key_bytes: &[u8; 32], data: &[u8]) -> XplorarResult<Vec<u8>> {
        if data.len() < 12 {
            return Err(XplorarError::InvalidArgument(
                "Corrupted encrypted payload".to_string(),
            ));
        }
        let key = Key::<Aes256Gcm>::from_slice(key_bytes);
        let cipher = Aes256Gcm::new(key);
        let nonce = Nonce::from_slice(&data[..12]);
        cipher
            .decrypt(nonce, &data[12..])
            .map_err(|_| XplorarError::PermissionDenied("Invalid vault password or corrupted data".to_string()))
    }

    fn current_key(&self) -> XplorarResult<[u8; 32]> {
        self.unlocked_key
            .lock()
            .unwrap()
            .ok_or_else(|| XplorarError::PermissionDenied("Vault is locked".to_string()))
    }

    fn read_index_with_key(&self, key: &[u8; 32]) -> XplorarResult<Vec<VaultEntry>> {
        let idx = self.index_path();
        if !idx.exists() {
            return Ok(Vec::new());
        }
        let enc = fs::read(idx)?;
        let plain = Self::decrypt_bytes(key, &enc)?;
        let entries: Vec<VaultEntry> = serde_json::from_slice(&plain)?;
        Ok(entries)
    }

    fn write_index_with_key(&self, key: &[u8; 32], entries: &[VaultEntry]) -> XplorarResult<()> {
        let plain = serde_json::to_vec(entries)?;
        let enc = Self::encrypt_bytes(key, &plain)?;
        fs::write(self.index_path(), enc)?;
        Ok(())
    }

    pub fn status(&self) -> VaultStatus {
        let initialized = self.meta_path().exists();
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
        }
    }

    pub fn init(&self, password: &str) -> XplorarResult<VaultStatus> {
        if password.len() < 4 {
            return Err(XplorarError::InvalidArgument(
                "Vault password must be at least 4 characters".to_string(),
            ));
        }
        if self.meta_path().exists() {
            return Err(XplorarError::AlreadyExists("Vault is already initialized".to_string()));
        }
        fs::create_dir_all(self.blobs_dir())?;

        let mut salt = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut salt);
        let key = Self::derive_key(password, &salt)?;
        let verifier = Self::encrypt_bytes(&key, VERIFIER_PLAINTEXT)?;

        let meta = VaultMeta {
            salt_b64: base64::engine::general_purpose::STANDARD.encode(salt),
            verifier_b64: base64::engine::general_purpose::STANDARD.encode(verifier),
        };
        fs::write(self.meta_path(), serde_json::to_string_pretty(&meta)?)?;
        self.write_index_with_key(&key, &[])?;
        *self.unlocked_key.lock().unwrap() = Some(key);
        Ok(self.status())
    }

    pub fn unlock(&self, password: &str) -> XplorarResult<VaultStatus> {
        if !self.meta_path().exists() {
            return Err(XplorarError::NotFound("Vault has not been initialized yet".to_string()));
        }
        let meta: VaultMeta = serde_json::from_str(&fs::read_to_string(self.meta_path())?)?;
        let salt = base64::engine::general_purpose::STANDARD
            .decode(&meta.salt_b64)
            .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;
        let verifier = base64::engine::general_purpose::STANDARD
            .decode(&meta.verifier_b64)
            .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;

        let key = Self::derive_key(password, &salt)?;
        let plain = Self::decrypt_bytes(&key, &verifier)?;
        if plain != VERIFIER_PLAINTEXT {
            return Err(XplorarError::PermissionDenied("Incorrect vault password".to_string()));
        }
        *self.unlocked_key.lock().unwrap() = Some(key);
        Ok(self.status())
    }

    pub fn lock(&self) -> VaultStatus {
        *self.unlocked_key.lock().unwrap() = None;
        self.status()
    }

    pub fn list_entries(&self) -> XplorarResult<Vec<VaultEntry>> {
        let key = self.current_key()?;
        self.read_index_with_key(&key)
    }

    pub fn add_files(&self, paths: &[String], delete_originals: bool) -> XplorarResult<Vec<VaultEntry>> {
        let key = self.current_key()?;
        fs::create_dir_all(self.blobs_dir())?;
        let mut index = self.read_index_with_key(&key)?;
        let mut added = Vec::new();

        for raw in paths {
            let p = Path::new(raw);
            if !p.is_file() {
                continue;
            }
            let plain = fs::read(p)?;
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
                    .unwrap_or_else(|| "file".to_string()),
                original_path: raw.clone(),
                size: plain.len() as u64,
                added_at_ms: now_ms,
            };
            if delete_originals {
                let _ = fs::remove_file(p);
            }
            index.push(entry.clone());
            added.push(entry);
        }

        self.write_index_with_key(&key, &index)?;
        Ok(added)
    }

    pub fn extract_file(&self, id: &str, dest_dir: &Path) -> XplorarResult<String> {
        let key = self.current_key()?;
        let index = self.read_index_with_key(&key)?;
        let entry = index
            .iter()
            .find(|e| e.id == id)
            .ok_or_else(|| XplorarError::NotFound(id.to_string()))?;

        let blob_path = self.blobs_dir().join(format!("{id}.enc"));
        let enc = fs::read(blob_path)?;
        let plain = Self::decrypt_bytes(&key, &enc)?;

        fs::create_dir_all(dest_dir)?;
        let out_path = dest_dir.join(&entry.name);
        fs::write(&out_path, plain)?;
        Ok(out_path.to_string_lossy().to_string())
    }

    pub fn delete_file(&self, id: &str) -> XplorarResult<()> {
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
