use std::convert::Infallible;
use std::fs;
use std::path::{Path, PathBuf};

use rand::RngCore;
use russh::keys::ssh_key::private::{EcdsaKeypair, Ed25519Keypair, KeypairData, RsaKeypair};
use russh::keys::ssh_key::public::KeyData;
use russh::keys::ssh_key::rand_core::{TryCryptoRng, TryRng};
use russh::keys::ssh_key::{Certificate, EcdsaCurve, HashAlg, LineEnding, PrivateKey, PublicKey};
use russh::keys::{decode_secret_key, Error as KeyError};
use serde::{Deserialize, Serialize};

use crate::error::{XolenError, XolenResult};
use crate::platform::app_config_dir;

/// Adapter bridging `rand::rngs::OsRng` (rand_core 0.6) to `ssh-key`'s `rand_core` 0.10 traits.
struct SshOsRng(rand::rngs::OsRng);

impl SshOsRng {
    fn new() -> Self {
        Self(rand::rngs::OsRng)
    }
}

impl TryRng for SshOsRng {
    type Error = Infallible;

    fn try_next_u32(&mut self) -> Result<u32, Self::Error> {
        Ok(self.0.next_u32())
    }

    fn try_next_u64(&mut self) -> Result<u64, Self::Error> {
        Ok(self.0.next_u64())
    }

    fn try_fill_bytes(&mut self, dst: &mut [u8]) -> Result<(), Self::Error> {
        self.0.fill_bytes(dst);
        Ok(())
    }
}

impl TryCryptoRng for SshOsRng {}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SshCertificateInfo {
    pub cert_type: String,
    pub key_id: String,
    pub principals: Vec<String>,
    pub valid_after: u64,
    pub valid_before: u64,
    pub ca_fingerprint: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SshKeyInspection {
    pub valid: bool,
    #[serde(default)]
    pub key_type: Option<String>,
    #[serde(default)]
    pub fingerprint: Option<String>,
    #[serde(default)]
    pub public_key: Option<String>,
    #[serde(default)]
    pub is_encrypted: bool,
    #[serde(default)]
    pub needs_passphrase: bool,
    #[serde(default)]
    pub is_fido2: bool,
    #[serde(default)]
    pub certificate_info: Option<SshCertificateInfo>,
    #[serde(default)]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GeneratedSshKeypair {
    pub private_key: String,
    pub public_key: String,
    pub key_type: String,
    pub fingerprint: String,
    pub is_fido2: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManagedKeyPaths {
    pub key_path: String,
    #[serde(default)]
    pub public_key_path: Option<String>,
    #[serde(default)]
    pub certificate_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ImportedKeyBundle {
    pub suggested_label: String,
    #[serde(default)]
    pub private_key: Option<String>,
    #[serde(default)]
    pub public_key: Option<String>,
    #[serde(default)]
    pub certificate: Option<String>,
    pub inspection: SshKeyInspection,
}

pub fn managed_keys_dir() -> PathBuf {
    app_config_dir().join("ssh_keys")
}

pub fn sanitize_key_filename(raw: &str) -> XolenResult<String> {
    let input = raw.trim();
    if input.is_empty() || input.contains("..") || input.contains('/') || input.contains('\\') {
        return Err(XolenError::InvalidArgument(
            "Invalid SSH key identifier or filename".to_string(),
        ));
    }
    let cleaned: String = input
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == '.')
        .collect();
    let trimmed = cleaned.trim_matches('.').to_string();
    if trimmed.is_empty() {
        return Err(XolenError::InvalidArgument(
            "Invalid SSH key identifier or filename".to_string(),
        ));
    }
    Ok(trimmed)
}

fn format_key_type_from_public(pub_key: &PublicKey) -> (String, bool) {
    let alg = pub_key.algorithm();
    let alg_str = alg.as_str().to_lowercase();
    if alg_str.contains("sk-ssh-ed25519") {
        return ("ED25519-SK".to_string(), true);
    }
    if alg_str.contains("sk-ecdsa") {
        return ("ECDSA-SK".to_string(), true);
    }
    match pub_key.key_data() {
        KeyData::Ed25519(_) => ("ED25519".to_string(), false),
        KeyData::Ecdsa(ec) => {
            let label = match ec.curve() {
                EcdsaCurve::NistP256 => "ECDSA P-256",
                EcdsaCurve::NistP384 => "ECDSA P-384",
                EcdsaCurve::NistP521 => "ECDSA P-521",
            };
            (label.to_string(), false)
        }
        KeyData::Rsa(rsa) => {
            let bytes = rsa.n().as_bytes();
            let trimmed = bytes.iter().skip_while(|b| **b == 0).count();
            let approx_bits = trimmed * 8;
            let rounded = match approx_bits {
                1000..=1100 => 1024,
                2000..=2100 => 2048,
                3000..=3150 => 3072,
                4000..=4200 => 4096,
                8000..=8400 => 8192,
                other => other,
            };
            (format!("RSA {rounded}"), false)
        }
        KeyData::Dsa(_) => ("DSA".to_string(), false),
        _ => (alg.as_str().to_uppercase(), false),
    }
}

fn looks_like_fido2_key(raw: &str) -> bool {
    let lower = raw.to_lowercase();
    lower.contains("sk-ssh-ed25519") || lower.contains("sk-ecdsa-sha2-nistp256")
}

fn detect_openssh_encrypted_header(secret: &str) -> bool {
    // OpenSSH encrypted keys embed ciphername != "none" inside the base64 blob;
    // legacy PEM keys include "ENCRYPTED" in header lines.
    if secret.contains("ENCRYPTED") || secret.contains("Proc-Type: 4,ENCRYPTED") {
        return true;
    }
    if secret.contains("BEGIN OPENSSH PRIVATE KEY") {
        let b64: String = secret
            .lines()
            .filter(|l| !l.trim().starts_with("-----"))
            .collect::<Vec<_>>()
            .join("");
        use base64::Engine;
        if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64.trim()) {
            // Format: "openssh-key-v1\0" + u32 len + ciphername
            const MAGIC: &[u8] = b"openssh-key-v1\0";
            if bytes.starts_with(MAGIC) && bytes.len() >= MAGIC.len() + 4 {
                let len = u32::from_be_bytes([
                    bytes[MAGIC.len()],
                    bytes[MAGIC.len() + 1],
                    bytes[MAGIC.len() + 2],
                    bytes[MAGIC.len() + 3],
                ]) as usize;
                let start = MAGIC.len() + 4;
                if let Some(cipher) = bytes.get(start..start + len) {
                    return cipher != b"none";
                }
            }
        }
    }
    false
}

fn parse_certificate_info(cert_text: &str) -> Result<SshCertificateInfo, String> {
    let cert = Certificate::from_openssh(cert_text.trim())
        .map_err(|e| format!("Invalid SSH certificate: {e}"))?;
    let ca_fp = cert.signature_key().fingerprint(HashAlg::Sha256).to_string();
    Ok(SshCertificateInfo {
        cert_type: format!("{:?}", cert.cert_type()),
        key_id: cert.key_id().to_string(),
        principals: cert.valid_principals().to_vec(),
        valid_after: cert.valid_after(),
        valid_before: cert.valid_before(),
        ca_fingerprint: ca_fp,
    })
}

pub fn inspect_ssh_key(
    private_key: Option<&str>,
    passphrase: Option<&str>,
    public_key: Option<&str>,
    certificate: Option<&str>,
) -> SshKeyInspection {
    let priv_trimmed = private_key.map(str::trim).filter(|s| !s.is_empty());
    let pub_trimmed = public_key.map(str::trim).filter(|s| !s.is_empty());
    let cert_trimmed = certificate.map(str::trim).filter(|s| !s.is_empty());
    let pass_opt = passphrase.filter(|s| !s.is_empty());

    let mut info = SshKeyInspection::default();

    if let Some(cert_str) = cert_trimmed {
        match parse_certificate_info(cert_str) {
            Ok(ci) => {
                info.certificate_info = Some(ci);
                if priv_trimmed.is_none() && pub_trimmed.is_none() {
                    info.valid = true;
                    info.key_type = Some("CERTIFICATE".to_string());
                }
            }
            Err(e) => {
                info.error = Some(e);
            }
        }
    }

    if let Some(secret) = priv_trimmed {
        let header_encrypted = detect_openssh_encrypted_header(secret);
        let fido2_hint = looks_like_fido2_key(secret);
        match decode_secret_key(secret, pass_opt) {
            Ok(key) => {
                let pub_key = key.public_key();
                let (ktype, is_fido2) = format_key_type_from_public(pub_key);
                info.valid = true;
                info.key_type = Some(ktype);
                info.fingerprint = Some(pub_key.fingerprint(HashAlg::Sha256).to_string());
                info.public_key = pub_key.to_openssh().ok();
                info.is_encrypted = header_encrypted;
                info.needs_passphrase = false;
                info.is_fido2 = is_fido2 || fido2_hint;
                // Keep certificate parse error only if cert text itself was malformed
                if cert_trimmed.is_none() || info.certificate_info.is_some() {
                    info.error = None;
                }
            }
            Err(KeyError::KeyIsEncrypted) => {
                info.is_encrypted = true;
                info.needs_passphrase = true;
                info.is_fido2 = fido2_hint;
                info.valid = false;
                info.error = Some("Private key is encrypted — enter passphrase to unlock".to_string());
            }
            Err(e) => {
                info.is_encrypted = header_encrypted;
                info.needs_passphrase = header_encrypted && pass_opt.is_none();
                info.is_fido2 = fido2_hint;
                // FIDO2 sk-* OpenSSH private keys may not be supported directly by decode_secret_key
                if fido2_hint {
                    info.key_type = Some("ED25519-SK".to_string());
                    info.valid = true;
                    info.error = None;
                } else {
                    info.valid = false;
                    info.error = Some(if header_encrypted && pass_opt.is_some() {
                        "Incorrect passphrase or unsupported encrypted key format".to_string()
                    } else if header_encrypted {
                        "Private key is encrypted — enter passphrase to unlock".to_string()
                    } else {
                        format!("Could not parse private key: {e}")
                    });
                }
            }
        }
    }

    // Fill public key metadata when no private key unlocked it
    if info.public_key.is_none() {
        if let Some(pub_str) = pub_trimmed {
            if let Ok(pk) = PublicKey::from_openssh(pub_str) {
                let (ktype, is_fido2) = format_key_type_from_public(&pk);
                if info.key_type.is_none() {
                    info.key_type = Some(ktype);
                }
                if info.fingerprint.is_none() {
                    info.fingerprint = Some(pk.fingerprint(HashAlg::Sha256).to_string());
                }
                info.public_key = Some(pub_str.to_string());
                info.is_fido2 = info.is_fido2 || is_fido2;
                if priv_trimmed.is_none() {
                    info.valid = true;
                }
            } else if info.error.is_none() && priv_trimmed.is_none() {
                info.error = Some("Invalid OpenSSH public key format".to_string());
            }
        }
    }

    info
}

pub fn generate_ssh_keypair(
    algorithm: &str,
    comment: &str,
    passphrase: Option<&str>,
) -> XolenResult<GeneratedSshKeypair> {
    let alg_lower = algorithm.trim().to_lowercase();
    let comment_clean = comment.trim();
    let pass_opt = passphrase.filter(|s| !s.is_empty());

    if alg_lower == "ed25519-sk" || alg_lower == "fido2" {
        return generate_fido2_keypair(comment_clean, pass_opt);
    }

    let mut rng = SshOsRng::new();
    let key_data = match alg_lower.as_str() {
        "ed25519" => KeypairData::Ed25519(Ed25519Keypair::random(&mut rng)),
        "ecdsa-p256" | "ecdsa" => {
            KeypairData::Ecdsa(EcdsaKeypair::random(&mut rng, EcdsaCurve::NistP256).map_err(|e| {
                XolenError::CommandFailed(format!("Failed to generate ECDSA key: {e}"))
            })?)
        }
        "ecdsa-p384" => {
            KeypairData::Ecdsa(EcdsaKeypair::random(&mut rng, EcdsaCurve::NistP384).map_err(|e| {
                XolenError::CommandFailed(format!("Failed to generate ECDSA P-384 key: {e}"))
            })?)
        }
        "rsa-2048" => KeypairData::Rsa(RsaKeypair::random(&mut rng, 2048).map_err(|e| {
            XolenError::CommandFailed(format!("Failed to generate RSA 2048 key: {e}"))
        })?),
        "rsa-4096" | "rsa" => KeypairData::Rsa(RsaKeypair::random(&mut rng, 4096).map_err(|e| {
            XolenError::CommandFailed(format!("Failed to generate RSA 4096 key: {e}"))
        })?),
        other => {
            return Err(XolenError::InvalidArgument(format!(
                "Unsupported SSH key algorithm: {other}"
            )));
        }
    };

    let mut priv_key = PrivateKey::new(key_data, comment_clean)
        .map_err(|e| XolenError::CommandFailed(format!("Failed to assemble private key: {e}")))?;

    let pub_key = priv_key.public_key().clone();
    let (key_type, is_fido2) = format_key_type_from_public(&pub_key);
    let fingerprint = pub_key.fingerprint(HashAlg::Sha256).to_string();
    let public_key = pub_key
        .to_openssh()
        .map_err(|e| XolenError::CommandFailed(format!("Failed to encode public key: {e}")))?;

    if let Some(pw) = pass_opt {
        priv_key = priv_key
            .encrypt(&mut rng, pw.as_bytes())
            .map_err(|e| XolenError::CommandFailed(format!("Failed to encrypt private key: {e}")))?;
    }

    let private_key = priv_key
        .to_openssh(LineEnding::LF)
        .map_err(|e| XolenError::CommandFailed(format!("Failed to encode private key: {e}")))?
        .to_string();

    Ok(GeneratedSshKeypair {
        private_key,
        public_key,
        key_type,
        fingerprint,
        is_fido2,
    })
}

fn generate_fido2_keypair(comment: &str, passphrase: Option<&str>) -> XolenResult<GeneratedSshKeypair> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (comment, passphrase);
        Err(XolenError::InvalidArgument(
            "FIDO2 hardware key generation requires desktop OpenSSH (ssh-keygen)".to_string(),
        ))
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let tmp = managed_keys_dir().join(format!(".fido2-tmp-{}", uuid::Uuid::new_v4()));
        if let Some(parent) = tmp.parent() {
            fs::create_dir_all(parent)?;
        }
        let pass = passphrase.unwrap_or("");
        let output = std::process::Command::new("ssh-keygen")
            .args([
                "-t",
                "ed25519-sk",
                "-f",
                &tmp.to_string_lossy(),
                "-N",
                pass,
                "-C",
                comment,
            ])
            .output()
            .map_err(|e| XolenError::CommandFailed(format!("Failed to run ssh-keygen: {e}")))?;

        if !output.status.success() {
            let _ = fs::remove_file(&tmp);
            let _ = fs::remove_file(format!("{}.pub", tmp.to_string_lossy()));
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(XolenError::CommandFailed(if stderr.is_empty() {
                "FIDO2 key generation failed (ensure a security key is connected and OpenSSH 8.2+ is installed)".to_string()
            } else {
                stderr
            }));
        }

        let pub_path = PathBuf::from(format!("{}.pub", tmp.to_string_lossy()));
        let private_key = fs::read_to_string(&tmp)?;
        let public_key = fs::read_to_string(&pub_path).unwrap_or_default();
        let _ = fs::remove_file(&tmp);
        let _ = fs::remove_file(&pub_path);

        let inspection = inspect_ssh_key(Some(&private_key), passphrase, Some(&public_key), None);
        Ok(GeneratedSshKeypair {
            private_key,
            public_key: public_key.trim().to_string(),
            key_type: inspection.key_type.unwrap_or_else(|| "ED25519-SK".to_string()),
            fingerprint: inspection.fingerprint.unwrap_or_default(),
            is_fido2: true,
        })
    }
}

fn write_private_file(path: &Path, content: &str) -> XolenResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, content)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn write_public_file(path: &Path, content: &str) -> XolenResult<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let normalized = if content.ends_with('\n') {
        content.to_string()
    } else {
        format!("{content}\n")
    };
    fs::write(path, normalized)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o644));
    }
    Ok(())
}

pub fn write_key_files_in_dir(
    dir: &Path,
    base_name: &str,
    private_key: Option<&str>,
    public_key: Option<&str>,
    certificate: Option<&str>,
) -> XolenResult<ManagedKeyPaths> {
    let safe = sanitize_key_filename(base_name)?;
    fs::create_dir_all(dir)?;

    let key_path = dir.join(&safe);
    if let Some(priv_str) = private_key.map(str::trim).filter(|s| !s.is_empty()) {
        let normalized = if priv_str.ends_with('\n') {
            priv_str.to_string()
        } else {
            format!("{priv_str}\n")
        };
        write_private_file(&key_path, &normalized)?;
    }

    let mut public_key_path = None;
    if let Some(pub_str) = public_key.map(str::trim).filter(|s| !s.is_empty()) {
        let p = dir.join(format!("{safe}.pub"));
        write_public_file(&p, pub_str)?;
        public_key_path = Some(p.to_string_lossy().to_string());
    }

    let mut certificate_path = None;
    if let Some(cert_str) = certificate.map(str::trim).filter(|s| !s.is_empty()) {
        let p = dir.join(format!("{safe}-cert.pub"));
        write_public_file(&p, cert_str)?;
        certificate_path = Some(p.to_string_lossy().to_string());
    }

    Ok(ManagedKeyPaths {
        key_path: key_path.to_string_lossy().to_string(),
        public_key_path,
        certificate_path,
    })
}

pub fn write_managed_key(
    id: &str,
    private_key: Option<&str>,
    public_key: Option<&str>,
    certificate: Option<&str>,
) -> XolenResult<ManagedKeyPaths> {
    write_key_files_in_dir(&managed_keys_dir(), id, private_key, public_key, certificate)
}

pub fn delete_managed_key_in_dir(dir: &Path, id: &str) -> XolenResult<()> {
    let safe = sanitize_key_filename(id)?;
    for suffix in ["", ".pub", "-cert.pub"] {
        let p = dir.join(format!("{safe}{suffix}"));
        if p.exists() {
            let _ = fs::remove_file(p);
        }
    }
    Ok(())
}

pub fn delete_managed_key(id: &str) -> XolenResult<()> {
    delete_managed_key_in_dir(&managed_keys_dir(), id)
}

pub fn read_key_bundle(
    key_path: &str,
    certificate_path: Option<&str>,
) -> XolenResult<ImportedKeyBundle> {
    let expanded = expand_tilde_path(key_path.trim());
    let private_key = if expanded.is_file() {
        Some(fs::read_to_string(&expanded)?)
    } else {
        None
    };

    let pub_candidate = PathBuf::from(format!("{}.pub", expanded.to_string_lossy()));
    let public_key = if pub_candidate.is_file() {
        fs::read_to_string(&pub_candidate).ok()
    } else {
        None
    };

    let cert_candidate = certificate_path
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(expand_tilde_path)
        .unwrap_or_else(|| PathBuf::from(format!("{}-cert.pub", expanded.to_string_lossy())));
    let certificate = if cert_candidate.is_file() {
        fs::read_to_string(&cert_candidate).ok()
    } else {
        None
    };

    let file_name = expanded
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("SSH Key");
    let suggested_label = file_name
        .trim_end_matches(".pem")
        .trim_end_matches(".key")
        .to_string();

    let inspection = inspect_ssh_key(
        private_key.as_deref(),
        None,
        public_key.as_deref(),
        certificate.as_deref(),
    );

    Ok(ImportedKeyBundle {
        suggested_label,
        private_key,
        public_key,
        certificate,
        inspection,
    })
}

pub fn export_key_to_dir(
    dest_dir: &str,
    base_name: &str,
    private_key: Option<&str>,
    public_key: Option<&str>,
    certificate: Option<&str>,
) -> XolenResult<ManagedKeyPaths> {
    let expanded_dir = expand_tilde_path(dest_dir.trim());
    write_key_files_in_dir(&expanded_dir, base_name, private_key, public_key, certificate)
}

fn expand_tilde_path(raw: &str) -> PathBuf {
    if raw == "~" {
        return crate::platform::app_home_dir();
    }
    if let Some(rest) = raw.strip_prefix("~/") {
        return crate::platform::app_home_dir().join(rest);
    }
    PathBuf::from(raw)
}
