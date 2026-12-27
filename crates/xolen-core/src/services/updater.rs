use std::collections::HashMap;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::io::AsyncWriteExt;

use crate::error::{XolenError, XolenResult};

pub const GITHUB_REPO: &str = "jihad-hossain1/linux_xplorar";
pub const MANIFEST_URL: &str =
    "https://github.com/jihad-hossain1/linux_xplorar/releases/latest/download/latest.json";
pub const RELEASES_API_URL: &str =
    "https://api.github.com/repos/jihad-hossain1/linux_xplorar/releases/latest";
pub const RELEASES_PAGE_URL: &str =
    "https://github.com/jihad-hossain1/linux_xplorar/releases/latest";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct UpdateAsset {
    pub name: String,
    pub url: String,
    #[serde(default)]
    pub size: u64,
    #[serde(default)]
    pub sha256: Option<String>,
    #[serde(default)]
    pub signature: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub package_kind: String,
    pub os: String,
    pub arch: String,
    pub notes: String,
    pub published_at: Option<String>,
    pub release_url: String,
    pub asset: Option<UpdateAsset>,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateDownloadProgress {
    pub file_name: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateInstallOutcome {
    pub action: String, // "relaunched" | "installer_launched" | "installed" | "android_bridge" | "open_browser"
    pub file_path: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct InstallPingPayload {
    pub install_id: String,
    pub version: String,
    pub os: String,
    pub arch: String,
    pub package_kind: String,
    pub event: String, // "check" | "updated"
    pub timestamp_secs: u64,
}

#[derive(Debug, Deserialize)]
struct ReleaseManifest {
    version: String,
    #[serde(default)]
    notes: String,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    release_url: Option<String>,
    #[serde(default)]
    platforms: HashMap<String, UpdateAsset>,
}

#[derive(Debug, Deserialize)]
struct GhRelease {
    tag_name: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    html_url: Option<String>,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Debug, Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
    #[serde(default)]
    size: u64,
}

/// Parses `v1.2.3` or `1.2.3-beta.1` into `(major, minor, patch)`.
pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim();
    let stripped = trimmed.strip_prefix('v').or_else(|| trimmed.strip_prefix('V')).unwrap_or(trimmed);
    let core = stripped.split('-').next()?.split('+').next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    match (parse_semver(current), parse_semver(candidate)) {
        (Some(cur), Some(cand)) => cand > cur,
        _ => false,
    }
}

/// Detects the current running OS, architecture, and package/installer format.
pub fn detect_package_kind() -> String {
    if cfg!(target_os = "android") {
        return "android-apk".to_string();
    }
    if cfg!(target_os = "ios") {
        return "ios".to_string();
    }
    if cfg!(target_os = "windows") {
        if let Ok(exe) = std::env::current_exe() {
            let path_lower = exe.to_string_lossy().to_lowercase();
            let dir = exe.parent();
            let has_uninstaller = dir
                .map(|d| d.join("uninstall.exe").exists())
                .unwrap_or(false);
            if has_uninstaller
                || path_lower.contains("\\program files\\")
                || path_lower.contains("\\program files (x86)\\")
                || path_lower.contains("\\appdata\\local\\programs\\")
            {
                return "windows-installer".to_string();
            }
        }
        return "windows-portable".to_string();
    }
    if cfg!(target_os = "linux") {
        if std::env::var_os("APPIMAGE").is_some() {
            return "appimage".to_string();
        }
        if let Ok(out) = std::process::Command::new("dpkg").args(["-s", "xolen"]).output() {
            if out.status.success() {
                return "deb".to_string();
            }
        }
        if let Ok(out) = std::process::Command::new("rpm").args(["-q", "xolen"]).output() {
            if out.status.success() {
                return "rpm".to_string();
            }
        }
        return "appimage".to_string();
    }
    "unknown".to_string()
}

pub fn current_os_arch() -> (&'static str, &'static str) {
    let os = if cfg!(target_os = "android") {
        "android"
    } else if cfg!(target_os = "ios") {
        "ios"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else if cfg!(target_os = "macos") {
        "macos"
    } else {
        "linux"
    };
    let arch = if cfg!(target_arch = "aarch64") {
        "aarch64"
    } else {
        "x86_64"
    };
    (os, arch)
}

pub fn select_asset_for_platform(
    assets: &[UpdateAsset],
    os: &str,
    _arch: &str,
    package_kind: &str,
) -> Option<UpdateAsset> {
    let find_matching = |pred: &dyn Fn(&str) -> bool| -> Option<UpdateAsset> {
        assets.iter().find(|a| pred(&a.name.to_lowercase())).cloned()
    };

    match (os, package_kind) {
        ("android", _) => find_matching(&|n| n.ends_with(".apk") && !n.contains("devsigned"))
            .or_else(|| find_matching(&|n| n.ends_with(".apk"))),
        ("windows", "windows-portable") => find_matching(&|n| n.ends_with("portable.zip"))
            .or_else(|| find_matching(&|n| n.ends_with("setup-light.exe")))
            .or_else(|| find_matching(&|n| n.ends_with("-setup.exe"))),
        ("windows", _) => find_matching(&|n| n.ends_with("setup-light.exe"))
            .or_else(|| find_matching(&|n| n.ends_with("-setup.exe")))
            .or_else(|| find_matching(&|n| n.ends_with(".msi")))
            .or_else(|| find_matching(&|n| n.ends_with("portable.zip"))),
        ("linux", "deb") => find_matching(&|n| n.ends_with(".deb"))
            .or_else(|| find_matching(&|n| n.ends_with(".appimage"))),
        ("linux", "rpm") => find_matching(&|n| n.ends_with(".rpm"))
            .or_else(|| find_matching(&|n| n.ends_with(".appimage"))),
        ("linux", _) => find_matching(&|n| n.ends_with(".appimage"))
            .or_else(|| find_matching(&|n| n.ends_with(".deb")))
            .or_else(|| find_matching(&|n| n.ends_with(".rpm"))),
        _ => None,
    }
}

pub fn parse_manifest_json(
    raw: &str,
    current_version: &str,
    os: &str,
    arch: &str,
    package_kind: &str,
) -> XolenResult<UpdateCheckResult> {
    let manifest: ReleaseManifest = serde_json::from_str(raw)?;
    let key_specific = format!("{os}-{arch}-{package_kind}");
    let key_generic = format!("{os}-{arch}");
    let asset = manifest
        .platforms
        .get(&key_specific)
        .or_else(|| manifest.platforms.get(package_kind))
        .or_else(|| manifest.platforms.get(&key_generic))
        .cloned();

    let latest = manifest
        .version
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();

    Ok(UpdateCheckResult {
        current_version: current_version.to_string(),
        update_available: is_newer_version(current_version, &latest),
        latest_version: latest,
        package_kind: package_kind.to_string(),
        os: os.to_string(),
        arch: arch.to_string(),
        notes: manifest.notes,
        published_at: manifest.published_at,
        release_url: manifest
            .release_url
            .unwrap_or_else(|| RELEASES_PAGE_URL.to_string()),
        asset,
        source: "manifest".to_string(),
    })
}

pub fn parse_github_release_json(
    raw: &str,
    current_version: &str,
    os: &str,
    arch: &str,
    package_kind: &str,
) -> XolenResult<UpdateCheckResult> {
    let rel: GhRelease = serde_json::from_str(raw)?;
    let latest = rel
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();
    let assets: Vec<UpdateAsset> = rel
        .assets
        .into_iter()
        .map(|a| UpdateAsset {
            name: a.name,
            url: a.browser_download_url,
            size: a.size,
            sha256: None,
            signature: None,
        })
        .collect();
    let asset = select_asset_for_platform(&assets, os, arch, package_kind);

    Ok(UpdateCheckResult {
        current_version: current_version.to_string(),
        update_available: is_newer_version(current_version, &latest),
        latest_version: latest,
        package_kind: package_kind.to_string(),
        os: os.to_string(),
        arch: arch.to_string(),
        notes: rel.body.unwrap_or_default(),
        published_at: rel.published_at,
        release_url: rel
            .html_url
            .unwrap_or_else(|| RELEASES_PAGE_URL.to_string()),
        asset,
        source: "github-api".to_string(),
    })
}

/// Pure-Rust FIPS 180-4 SHA-256 streaming hasher (zero extra dependencies).
pub struct Sha256 {
    state: [u32; 8],
    bit_len: u64,
    buf: [u8; 64],
    buf_len: usize,
}

impl Default for Sha256 {
    fn default() -> Self {
        Self::new()
    }
}

impl Sha256 {
    const K: [u32; 64] = [
        0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4,
        0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe,
        0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f,
        0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
        0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc,
        0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
        0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116,
        0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
        0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
        0xc67178f2,
    ];

    pub fn new() -> Self {
        Self {
            state: [
                0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c,
                0x1f83d9ab, 0x5be0cd19,
            ],
            bit_len: 0,
            buf: [0u8; 64],
            buf_len: 0,
        }
    }

    fn compress(state: &mut [u32; 8], block: &[u8; 64]) {
        let mut w = [0u32; 64];
        for (i, slot) in w.iter_mut().take(16).enumerate() {
            *slot = u32::from_be_bytes([
                block[i * 4],
                block[i * 4 + 1],
                block[i * 4 + 2],
                block[i * 4 + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut h] = *state;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = h
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(Self::K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);
            h = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        state[0] = state[0].wrapping_add(a);
        state[1] = state[1].wrapping_add(b);
        state[2] = state[2].wrapping_add(c);
        state[3] = state[3].wrapping_add(d);
        state[4] = state[4].wrapping_add(e);
        state[5] = state[5].wrapping_add(f);
        state[6] = state[6].wrapping_add(g);
        state[7] = state[7].wrapping_add(h);
    }

    pub fn update(&mut self, data: &[u8]) {
        self.bit_len = self.bit_len.wrapping_add((data.len() as u64).wrapping_mul(8));
        let mut offset = 0usize;
        if self.buf_len > 0 {
            let take = (64 - self.buf_len).min(data.len());
            self.buf[self.buf_len..self.buf_len + take].copy_from_slice(&data[..take]);
            self.buf_len += take;
            offset += take;
            if self.buf_len == 64 {
                Self::compress(&mut self.state, &self.buf);
                self.buf_len = 0;
            }
        }
        while offset + 64 <= data.len() {
            let block: &[u8; 64] = data[offset..offset + 64].try_into().unwrap();
            Self::compress(&mut self.state, block);
            offset += 64;
        }
        if offset < data.len() {
            let rem = data.len() - offset;
            self.buf[..rem].copy_from_slice(&data[offset..]);
            self.buf_len = rem;
        }
    }

    pub fn finalize_hex(mut self) -> String {
        let bit_len = self.bit_len;
        self.buf[self.buf_len] = 0x80;
        self.buf_len += 1;
        if self.buf_len > 56 {
            for b in &mut self.buf[self.buf_len..64] {
                *b = 0;
            }
            Self::compress(&mut self.state, &self.buf);
            self.buf_len = 0;
        }
        for b in &mut self.buf[self.buf_len..56] {
            *b = 0;
        }
        self.buf[56..64].copy_from_slice(&bit_len.to_be_bytes());
        Self::compress(&mut self.state, &self.buf);

        let mut hex = String::with_capacity(64);
        for word in self.state {
            use std::fmt::Write;
            let _ = write!(&mut hex, "{word:08x}");
        }
        hex
    }
}

pub fn sha256_bytes_hex(bytes: &[u8]) -> String {
    let mut h = Sha256::new();
    h.update(bytes);
    h.finalize_hex()
}

pub fn sha256_file_hex(path: &Path) -> XolenResult<String> {
    let mut file = File::open(path)?;
    let mut h = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize_hex())
}

pub fn verify_file_sha256(path: &Path, expected_hex: &str) -> XolenResult<()> {
    let expected = expected_hex.trim().to_lowercase();
    if expected.is_empty() {
        return Ok(());
    }
    let actual = sha256_file_hex(path)?;
    if actual != expected {
        return Err(XolenError::CommandFailed(format!(
            "SHA-256 verification failed (expected {expected}, got {actual})"
        )));
    }
    Ok(())
}

fn http_client() -> XolenResult<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent("XOLEN-Updater")
        .build()
        .map_err(|e| XolenError::CommandFailed(e.to_string()))
}

pub async fn check_for_updates(current_version: &str) -> XolenResult<UpdateCheckResult> {
    let (os, arch) = current_os_arch();
    let package_kind = detect_package_kind();
    let client = http_client()?;

    // 1. Prefer `latest.json` manifest (carries SHA-256 checksums + optional signatures)
    if let Ok(resp) = client.get(MANIFEST_URL).send().await {
        if resp.status().is_success() {
            if let Ok(body) = resp.text().await {
                if let Ok(parsed) =
                    parse_manifest_json(&body, current_version, os, arch, &package_kind)
                {
                    return Ok(parsed);
                }
            }
        }
    }

    // 2. Fallback to GitHub Releases API directly
    let resp = client
        .get(RELEASES_API_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| XolenError::CommandFailed(format!("Update check failed: {e}")))?;

    if !resp.status().is_success() {
        return Err(XolenError::CommandFailed(format!(
            "GitHub Releases returned HTTP {}",
            resp.status().as_u16()
        )));
    }
    let body = resp
        .text()
        .await
        .map_err(|e| XolenError::CommandFailed(format!("Failed to read release response: {e}")))?;
    parse_github_release_json(&body, current_version, os, arch, &package_kind)
}

fn sanitize_update_filename(name: &str) -> String {
    let cleaned: String = Path::new(name)
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "xolen-update".to_string())
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    if cleaned.is_empty() {
        "xolen-update".to_string()
    } else {
        cleaned
    }
}

pub async fn download_update(
    asset_url: &str,
    file_name: &str,
    expected_sha256: Option<&str>,
    on_progress: Option<Arc<dyn Fn(UpdateDownloadProgress) + Send + Sync>>,
) -> XolenResult<PathBuf> {
    if !asset_url.starts_with("https://") {
        return Err(XolenError::InvalidArgument(
            "Update downloads must use HTTPS.".to_string(),
        ));
    }

    let cache_dir = crate::platform::app_cache_dir().join("updates");
    fs::create_dir_all(&cache_dir)?;
    let safe_name = sanitize_update_filename(file_name);
    let dest = cache_dir.join(&safe_name);
    let part = cache_dir.join(format!("{safe_name}.part"));

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(600))
        .user_agent("XOLEN-Updater")
        .build()
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?;

    let mut resp = client
        .get(asset_url)
        .send()
        .await
        .map_err(|e| XolenError::CommandFailed(format!("Download failed: {e}")))?;
    if !resp.status().is_success() {
        return Err(XolenError::CommandFailed(format!(
            "Download returned HTTP {}",
            resp.status().as_u16()
        )));
    }

    let total_bytes = resp.content_length().unwrap_or(0);
    let mut out = tokio::fs::File::create(&part).await?;
    let mut downloaded_bytes: u64 = 0;

    while let Some(chunk) = resp
        .chunk()
        .await
        .map_err(|e| XolenError::CommandFailed(format!("Download stream error: {e}")))?
    {
        out.write_all(&chunk).await?;
        downloaded_bytes = downloaded_bytes.saturating_add(chunk.len() as u64);
        if let Some(cb) = &on_progress {
            cb(UpdateDownloadProgress {
                file_name: safe_name.clone(),
                downloaded_bytes,
                total_bytes,
                done: false,
            });
        }
    }
    out.flush().await?;
    drop(out);

    if let Some(expected) = expected_sha256 {
        let part_clone = part.clone();
        let expected_owned = expected.to_string();
        let verify_res =
            tokio::task::spawn_blocking(move || verify_file_sha256(&part_clone, &expected_owned))
                .await
                .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
        if let Err(err) = verify_res {
            let _ = fs::remove_file(&part);
            return Err(err);
        }
    }

    let _ = fs::remove_file(&dest);
    fs::rename(&part, &dest)?;

    if let Some(cb) = &on_progress {
        cb(UpdateDownloadProgress {
            file_name: safe_name,
            downloaded_bytes,
            total_bytes: total_bytes.max(downloaded_bytes),
            done: true,
        });
    }
    Ok(dest)
}

pub fn install_update_package(file_path: &Path, package_kind: &str) -> XolenResult<UpdateInstallOutcome> {
    if !file_path.exists() {
        return Err(XolenError::NotFound(file_path.to_string_lossy().to_string()));
    }
    let path_str = file_path.to_string_lossy().to_string();

    #[cfg(target_os = "android")]
    {
        let _ = package_kind;
        return Ok(UpdateInstallOutcome {
            action: "android_bridge".to_string(),
            file_path: path_str,
            message: "Launching Android APK installer…".to_string(),
        });
    }

    #[cfg(target_os = "ios")]
    {
        let _ = package_kind;
        return Ok(UpdateInstallOutcome {
            action: "open_browser".to_string(),
            file_path: path_str,
            message: "Open GitHub Releases to update XOLEN on iOS.".to_string(),
        });
    }

    #[cfg(all(target_os = "linux", not(target_os = "android")))]
    {
        use std::os::unix::fs::PermissionsExt;
        use std::process::Command;

        let lower = path_str.to_lowercase();
        if package_kind == "appimage" || lower.ends_with(".appimage") {
            let mut perms = fs::metadata(file_path)?.permissions();
            perms.set_mode(0o755);
            fs::set_permissions(file_path, perms)?;

            if let Some(target_appimage) = std::env::var_os("APPIMAGE").map(PathBuf::from) {
                let backup = target_appimage.with_extension("AppImage.old");
                let _ = fs::remove_file(&backup);
                let _ = fs::rename(&target_appimage, &backup);
                if let Err(e) = fs::copy(file_path, &target_appimage) {
                    let _ = fs::rename(&backup, &target_appimage);
                    return Err(XolenError::Io(e));
                }
                let mut tperms = fs::metadata(&target_appimage)?.permissions();
                tperms.set_mode(0o755);
                let _ = fs::set_permissions(&target_appimage, tperms);
                let _ = Command::new(&target_appimage).spawn();
                return Ok(UpdateInstallOutcome {
                    action: "relaunched".to_string(),
                    file_path: target_appimage.to_string_lossy().to_string(),
                    message: "AppImage updated and relaunched. You can close this window.".to_string(),
                });
            }

            let _ = Command::new(file_path).spawn();
            return Ok(UpdateInstallOutcome {
                action: "relaunched".to_string(),
                file_path: path_str,
                message: "New AppImage launched.".to_string(),
            });
        }

        if lower.ends_with(".deb") {
            let status = Command::new("pkexec")
                .args(["apt-get", "install", "-y", &path_str])
                .status()
                .or_else(|_| Command::new("pkexec").args(["dpkg", "-i", &path_str]).status())
                .map_err(|e| XolenError::CommandFailed(format!("pkexec failed: {e}")))?;
            if !status.success() {
                return Err(XolenError::CommandFailed(
                    "DEB package install cancelled or failed.".to_string(),
                ));
            }
            return Ok(UpdateInstallOutcome {
                action: "installed".to_string(),
                file_path: path_str,
                message: "Update installed via DEB package. Please restart XOLEN.".to_string(),
            });
        }

        if lower.ends_with(".rpm") {
            let status = Command::new("pkexec")
                .args(["dnf", "install", "-y", &path_str])
                .status()
                .or_else(|_| Command::new("pkexec").args(["rpm", "-Uvh", &path_str]).status())
                .map_err(|e| XolenError::CommandFailed(format!("pkexec failed: {e}")))?;
            if !status.success() {
                return Err(XolenError::CommandFailed(
                    "RPM package install cancelled or failed.".to_string(),
                ));
            }
            return Ok(UpdateInstallOutcome {
                action: "installed".to_string(),
                file_path: path_str,
                message: "Update installed via RPM package. Please restart XOLEN.".to_string(),
            });
        }

        Ok(UpdateInstallOutcome {
            action: "open_browser".to_string(),
            file_path: path_str,
            message: "Downloaded update package ready in cache.".to_string(),
        })
    }

    #[cfg(target_os = "windows")]
    {
        use std::process::Command;
        let lower = path_str.to_lowercase();

        if lower.ends_with(".zip") {
            // Portable update: extract xolen.exe, replace after current PID exits, relaunch.
            let extract_dir = file_path
                .parent()
                .unwrap_or_else(|| Path::new("."))
                .join("portable-extract");
            let _ = fs::remove_dir_all(&extract_dir);
            fs::create_dir_all(&extract_dir)?;

            let zip_file = File::open(file_path)?;
            let mut archive = zip::ZipArchive::new(zip_file)
                .map_err(|e| XolenError::CommandFailed(format!("Invalid zip: {e}")))?;
            let mut new_exe: Option<PathBuf> = None;
            for i in 0..archive.len() {
                let mut entry = archive
                    .by_index(i)
                    .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                if entry.name().to_lowercase().ends_with(".exe") {
                    let target = extract_dir.join("xolen.exe");
                    let mut out = File::create(&target)?;
                    std::io::copy(&mut entry, &mut out)?;
                    new_exe = Some(target);
                    break;
                }
            }
            let Some(new_exe) = new_exe else {
                return Err(XolenError::NotFound("xolen.exe not found inside update zip".into()));
            };
            let current_exe = std::env::current_exe()?;
            let pid = std::process::id();
            let script = format!(
                "Wait-Process -Id {pid} -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 300; Copy-Item -Force '{}' '{}'; Start-Process '{}'",
                new_exe.to_string_lossy().replace('\'', "''"),
                current_exe.to_string_lossy().replace('\'', "''"),
                current_exe.to_string_lossy().replace('\'', "''"),
            );
            let _ = Command::new("powershell")
                .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
                .spawn();
            return Ok(UpdateInstallOutcome {
                action: "relaunched".to_string(),
                file_path: path_str,
                message: "Portable update ready — close XOLEN to swap and relaunch.".to_string(),
            });
        }

        if lower.ends_with(".exe") {
            Command::new(file_path)
                .arg("/S")
                .spawn()
                .map_err(|e| XolenError::CommandFailed(format!("Failed to launch installer: {e}")))?;
            return Ok(UpdateInstallOutcome {
                action: "installer_launched".to_string(),
                file_path: path_str,
                message: "Silent installer started. XOLEN will update and finish shortly.".to_string(),
            });
        }

        if lower.ends_with(".msi") {
            Command::new("msiexec")
                .args(["/i", &path_str, "/passive"])
                .spawn()
                .map_err(|e| XolenError::CommandFailed(format!("Failed to launch MSI: {e}")))?;
            return Ok(UpdateInstallOutcome {
                action: "installer_launched".to_string(),
                file_path: path_str,
                message: "MSI installer started.".to_string(),
            });
        }

        Ok(UpdateInstallOutcome {
            action: "open_browser".to_string(),
            file_path: path_str,
            message: "Downloaded update package ready.".to_string(),
        })
    }

    #[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "android", target_os = "ios")))]
    {
        let _ = package_kind;
        Ok(UpdateInstallOutcome {
            action: "open_browser".to_string(),
            file_path: path_str,
            message: "Open GitHub Releases to finish updating.".to_string(),
        })
    }
}

pub async fn send_install_ping(ping_url: &str, payload: InstallPingPayload) -> XolenResult<()> {
    let url = ping_url.trim();
    if url.is_empty() || !url.starts_with("https://") {
        return Ok(());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .user_agent("XOLEN-Updater")
        .build()
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
    let _ = client.post(url).json(&payload).send().await;
    Ok(())
}
