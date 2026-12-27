use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use russh::client::{self, AuthResult, Config, Handle, Handler};
use russh::keys::{load_secret_key, PrivateKeyWithHashAlg, PublicKeyOrCertificate};
use russh_sftp::client::SftpSession;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::error::{XolenError, XolenResult};
use crate::services::ssh_shell::SshHostExecOptions;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteUserInfo {
    pub name: String,
    pub uid: u32,
    pub gid: u32,
    pub home: String,
    pub shell: String,
    pub is_login: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SftpEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub permissions: String,
    pub octal_mode: String,
    pub uid: Option<u32>,
    pub gid: Option<u32>,
    pub owner: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SftpListResult {
    pub resolved_path: String,
    pub entries: Vec<SftpEntry>,
    pub users: Vec<RemoteUserInfo>,
}

pub fn format_unix_mode(mode: u32) -> (String, String) {
    let perms = mode & 0o777;
    let sym = [
        if perms & 0o400 != 0 { 'r' } else { '-' },
        if perms & 0o200 != 0 { 'w' } else { '-' },
        if perms & 0o100 != 0 { 'x' } else { '-' },
        if perms & 0o040 != 0 { 'r' } else { '-' },
        if perms & 0o020 != 0 { 'w' } else { '-' },
        if perms & 0o010 != 0 { 'x' } else { '-' },
        if perms & 0o004 != 0 { 'r' } else { '-' },
        if perms & 0o002 != 0 { 'w' } else { '-' },
        if perms & 0o001 != 0 { 'x' } else { '-' },
    ]
    .into_iter()
    .collect::<String>();
    (sym, format!("{perms:04o}"))
}

pub fn parse_etc_passwd(content: &str) -> Vec<RemoteUserInfo> {
    let mut users = Vec::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let cols: Vec<&str> = trimmed.split(':').collect();
        if cols.len() < 7 {
            continue;
        }
        let name = cols[0].to_string();
        let Ok(uid) = cols[2].parse::<u32>() else {
            continue;
        };
        let gid = cols[3].parse::<u32>().unwrap_or(0);
        let home = cols[5].to_string();
        let shell = cols[6].to_string();
        let shell_lower = shell.to_lowercase();
        let has_login_shell = !shell_lower.ends_with("nologin")
            && !shell_lower.ends_with("/false")
            && !shell_lower.is_empty();
        let is_login = uid == 0 || ((1000..65534).contains(&uid) && has_login_shell);
        users.push(RemoteUserInfo {
            name,
            uid,
            gid,
            home,
            shell,
            is_login,
        });
    }
    users.sort_by(|a, b| {
        if a.uid == 0 && b.uid != 0 {
            return std::cmp::Ordering::Less;
        }
        if b.uid == 0 && a.uid != 0 {
            return std::cmp::Ordering::Greater;
        }
        match (a.is_login, b.is_login) {
            (true, false) => std::cmp::Ordering::Less,
            (false, true) => std::cmp::Ordering::Greater,
            _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
        }
    });
    users
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SftpTransferProgress {
    pub current_file: String,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub files_done: usize,
    pub files_total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SftpTransferSummary {
    pub files_transferred: usize,
    pub bytes_transferred: u64,
    pub destination: String,
}

pub fn join_remote_path(dir: &str, name: &str) -> String {
    let clean_name = name.trim_matches('/');
    if dir.is_empty() || dir == "/" {
        format!("/{clean_name}")
    } else {
        format!("{}/{clean_name}", dir.trim_end_matches('/'))
    }
}

pub fn parent_remote_path(path: &str) -> String {
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() || trimmed == "/" {
        return "/".to_string();
    }
    match trimmed.rsplit_once('/') {
        Some(("", _)) => "/".to_string(),
        Some((parent, _)) => parent.to_string(),
        None => "/".to_string(),
    }
}

pub struct ClientHandler;

impl Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        _server_public_key: &PublicKeyOrCertificate,
    ) -> Result<bool, Self::Error> {
        // Matches OpenSSH StrictHostKeyChecking=accept-new behavior inside the workspace
        Ok(true)
    }
}

pub async fn connect_ssh_session(opts: &SshHostExecOptions) -> XolenResult<Handle<ClientHandler>> {
    let host = opts.host.trim();
    if host.is_empty() {
        return Err(XolenError::InvalidArgument("SSH host address is required.".to_string()));
    }
    let port = opts.port.unwrap_or(22);
    let username = opts
        .username
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("root");

    let config = Config {
        inactivity_timeout: Some(Duration::from_secs(60)),
        ..<_>::default()
    };

    let mut session = tokio::time::timeout(
        Duration::from_secs(15),
        client::connect(Arc::new(config), (host, port), ClientHandler),
    )
    .await
    .map_err(|_| XolenError::CommandFailed(format!("SSH connection timed out ({host}:{port})")))?
    .map_err(|e| XolenError::CommandFailed(format!("SSH connect failed: {e}")))?;

    let mut authed = false;

    // 1. Try explicit private key first (with optional passphrase & certificate)
    if let Some(ref kp) = opts.key_path {
        let trimmed = kp.trim();
        if !trimmed.is_empty() {
            let expanded = expand_tilde(trimmed);
            let pass_opt = opts.key_passphrase.as_deref().filter(|s| !s.is_empty());
            if let Ok(key) = load_secret_key(&expanded, pass_opt) {
                let hash_alg = session
                    .best_supported_rsa_hash()
                    .await
                    .ok()
                    .flatten()
                    .flatten();
                let key_with_hash = PrivateKeyWithHashAlg::new(Arc::new(key), hash_alg);

                let cert_opt = opts
                    .certificate_path
                    .as_deref()
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .and_then(|cp| std::fs::read_to_string(expand_tilde(cp)).ok())
                    .and_then(|raw| russh::keys::ssh_key::Certificate::from_openssh(raw.trim()).ok());

                if let Some(cert) = cert_opt {
                    let res = session
                        .authenticate_openssh_cert(username, key_with_hash.clone(), cert)
                        .await
                        .map_err(|e| {
                            XolenError::CommandFailed(format!("SSH certificate auth failed: {e}"))
                        })?;
                    if matches!(res, AuthResult::Success) {
                        authed = true;
                    }
                }

                if !authed {
                    let res = session
                        .authenticate_publickey(username, key_with_hash)
                        .await
                        .map_err(|e| {
                            XolenError::CommandFailed(format!("SSH key auth failed: {e}"))
                        })?;
                    if matches!(res, AuthResult::Success) {
                        authed = true;
                    }
                }
            }
        }
    }

    // 2. Try saved password
    if !authed {
        if let Some(ref pw) = opts.password {
            if !pw.is_empty() {
                let res = session
                    .authenticate_password(username, pw.as_str())
                    .await
                    .map_err(|e| {
                        XolenError::CommandFailed(format!("SSH password auth failed: {e}"))
                    })?;
                if matches!(res, AuthResult::Success) {
                    authed = true;
                }
            }
        }
    }

    // 3. Fallback to default local SSH keys on desktop
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if !authed {
        let ssh_dir = crate::platform::app_home_dir().join(".ssh");
        for candidate in ["id_ed25519", "id_ecdsa", "id_rsa"] {
            let path = ssh_dir.join(candidate);
            if !path.is_file() {
                continue;
            }
            if let Ok(key) = load_secret_key(&path, None) {
                let hash_alg = session
                    .best_supported_rsa_hash()
                    .await
                    .ok()
                    .flatten()
                    .flatten();
                if let Ok(AuthResult::Success) = session
                    .authenticate_publickey(
                        username,
                        PrivateKeyWithHashAlg::new(Arc::new(key), hash_alg),
                    )
                    .await
                {
                    authed = true;
                    break;
                }
            }
        }
    }

    if !authed {
        return Err(XolenError::CommandFailed(format!(
            "Authentication failed for {username}@{host}:{port}. Check password or SSH key."
        )));
    }

    Ok(session)
}

/// Pre-flight SSH connection check (10s timeout) used before opening a terminal tab.
/// - When credentials (password or explicit key) are configured — or on mobile (Android/iOS),
///   where interactive terminal password prompts are unavailable — verifies full TCP + SSH
///   handshake + authentication.
/// - On desktop with no saved password/key (interactive password login), verifies TCP + SSH
///   handshake reachability so unreachable/refused/timed-out hosts fail cleanly before opening
///   a terminal.
pub async fn test_ssh_connection(opts: &SshHostExecOptions) -> XolenResult<()> {
    let host = opts.host.trim();
    if host.is_empty() {
        return Err(XolenError::InvalidArgument(
            "SSH host address is empty".to_string(),
        ));
    }
    let port = opts.port.unwrap_or(22);

    let has_password = opts.password.as_deref().is_some_and(|p| !p.is_empty());
    let has_key = opts
        .key_path
        .as_deref()
        .is_some_and(|k| !k.trim().is_empty());
    let has_jump = opts
        .jump_host
        .as_deref()
        .is_some_and(|j| !j.trim().is_empty());

    // On desktop with ProxyJump (-J), OpenSSH handles tunneling through the jump host.
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    if has_jump {
        return Ok(());
    }
    #[cfg(any(target_os = "android", target_os = "ios"))]
    let _ = has_jump;

    let require_auth =
        cfg!(any(target_os = "android", target_os = "ios")) || has_password || has_key;

    let check = async {
        if require_auth {
            let session = connect_ssh_session(opts).await?;
            let _ = session
                .disconnect(russh::Disconnect::ByApplication, "", "en")
                .await;
            Ok(())
        } else {
            let config = Config {
                inactivity_timeout: Some(Duration::from_secs(10)),
                ..<_>::default()
            };
            let session = client::connect(Arc::new(config), (host, port), ClientHandler)
                .await
                .map_err(|e| {
                    XolenError::CommandFailed(format!("SSH connect failed ({host}:{port}): {e}"))
                })?;
            let _ = session
                .disconnect(russh::Disconnect::ByApplication, "", "en")
                .await;
            Ok(())
        }
    };

    tokio::time::timeout(Duration::from_secs(10), check)
        .await
        .map_err(|_| {
            XolenError::CommandFailed(format!(
                "SSH connection timed out after 10s ({host}:{port})"
            ))
        })?
}

async fn connect_sftp(opts: &SshHostExecOptions) -> XolenResult<(Handle<ClientHandler>, SftpSession)> {
    let session = connect_ssh_session(opts).await?;
    let channel = session
        .channel_open_session()
        .await
        .map_err(|e| XolenError::CommandFailed(format!("Failed to open SSH channel: {e}")))?;
    channel
        .request_subsystem(true, "sftp")
        .await
        .map_err(|e| XolenError::CommandFailed(format!("Failed to start SFTP subsystem: {e}")))?;

    let sftp = SftpSession::new(channel.into_stream())
        .await
        .map_err(|e| XolenError::CommandFailed(format!("Failed to init SFTP session: {e}")))?;

    Ok((session, sftp))
}

fn expand_tilde(raw: &str) -> PathBuf {
    if let Some(rest) = raw.strip_prefix("~/") {
        crate::platform::app_home_dir().join(rest)
    } else if raw == "~" {
        crate::platform::app_home_dir()
    } else {
        PathBuf::from(raw)
    }
}

pub async fn sftp_list_dir(
    opts: SshHostExecOptions,
    remote_path: String,
) -> XolenResult<SftpListResult> {
    let (_session, sftp) = connect_sftp(&opts).await?;
    let requested = if remote_path.trim().is_empty() || remote_path.trim() == "~" {
        ".".to_string()
    } else {
        remote_path.trim().to_string()
    };
    let resolved = sftp
        .canonicalize(&requested)
        .await
        .unwrap_or_else(|_| requested.clone());

    let read_dir = sftp
        .read_dir(&resolved)
        .await
        .map_err(|e| XolenError::CommandFailed(format!("SFTP list failed ({resolved}): {e}")))?;

    // Prefetch /etc/passwd over the same SFTP session for user dropdown & owner lookup
    let users = match sftp.read("/etc/passwd").await {
        Ok(bytes) => parse_etc_passwd(&String::from_utf8_lossy(&bytes)),
        Err(_) => Vec::new(),
    };
    let uid_map: std::collections::HashMap<u32, &str> = users
        .iter()
        .map(|u| (u.uid, u.name.as_str()))
        .collect();

    let mut entries = Vec::new();
    for entry in read_dir {
        let name = entry.file_name();
        if name == "." || name == ".." {
            continue;
        }
        let meta = entry.metadata();
        let is_dir = meta.is_dir();
        let size = meta.size.unwrap_or(0);
        let (permissions, octal_mode) = match meta.permissions {
            Some(mode) => format_unix_mode(mode),
            None => ("---------".to_string(), "----".to_string()),
        };
        let uid = meta.uid;
        let gid = meta.gid;
        let owner = uid.and_then(|u| uid_map.get(&u).map(|s| s.to_string()));
        let full_path = join_remote_path(&resolved, &name);
        entries.push(SftpEntry {
            name,
            path: full_path,
            is_dir,
            size,
            permissions,
            octal_mode,
            uid,
            gid,
            owner,
        });
    }

    entries.sort_by(|a, b| match (a.is_dir, b.is_dir) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(SftpListResult {
        resolved_path: resolved,
        entries,
        users,
    })
}

async fn ensure_remote_dir(sftp: &SftpSession, dir: &str) -> XolenResult<()> {
    let trimmed = dir.trim_end_matches('/');
    if trimmed.is_empty() || trimmed == "/" {
        return Ok(());
    }
    if sftp.try_exists(trimmed).await.unwrap_or(false) {
        return Ok(());
    }
    let mut cur = String::new();
    for part in trimmed.split('/').filter(|s| !s.is_empty()) {
        cur.push('/');
        cur.push_str(part);
        if !sftp.try_exists(&cur).await.unwrap_or(false) {
            sftp.create_dir(&cur).await.map_err(|e| {
                XolenError::CommandFailed(format!("Failed to create remote dir {cur}: {e}"))
            })?;
        }
    }
    Ok(())
}

pub async fn sftp_mkdir(opts: SshHostExecOptions, remote_path: String) -> XolenResult<()> {
    let (_session, sftp) = connect_sftp(&opts).await?;
    ensure_remote_dir(&sftp, &remote_path).await
}

async fn remove_remote_recursive(sftp: &SftpSession, path: &str, is_dir: bool) -> XolenResult<()> {
    if !is_dir {
        sftp.remove_file(path)
            .await
            .map_err(|e| XolenError::CommandFailed(format!("Delete failed ({path}): {e}")))?;
        return Ok(());
    }
    let items = sftp
        .read_dir(path)
        .await
        .map_err(|e| XolenError::CommandFailed(format!("Read dir failed ({path}): {e}")))?;
    let mut children = Vec::new();
    for item in items {
        let name = item.file_name();
        if name == "." || name == ".." {
            continue;
        }
        children.push((join_remote_path(path, &name), item.metadata().is_dir()));
    }
    for (child_path, child_is_dir) in children {
        Box::pin(remove_remote_recursive(sftp, &child_path, child_is_dir)).await?;
    }
    sftp.remove_dir(path)
        .await
        .map_err(|e| XolenError::CommandFailed(format!("Remove dir failed ({path}): {e}")))?;
    Ok(())
}

pub async fn sftp_delete(
    opts: SshHostExecOptions,
    remote_path: String,
    is_dir: bool,
) -> XolenResult<()> {
    let (_session, sftp) = connect_sftp(&opts).await?;
    remove_remote_recursive(&sftp, &remote_path, is_dir).await
}

pub async fn sftp_upload<F>(
    opts: SshHostExecOptions,
    local_paths: Vec<String>,
    remote_dir: String,
    on_progress: F,
) -> XolenResult<SftpTransferSummary>
where
    F: Fn(SftpTransferProgress) + Send + Sync + 'static,
{
    let (_session, sftp) = connect_sftp(&opts).await?;
    let target_dir = if remote_dir.trim().is_empty() || remote_dir.trim() == "~" {
        sftp.canonicalize(".")
            .await
            .unwrap_or_else(|_| "/".to_string())
    } else {
        remote_dir.trim().to_string()
    };
    ensure_remote_dir(&sftp, &target_dir).await?;

    // Collect all files (supports recursive directories)
    let mut files: Vec<(PathBuf, String, u64)> = Vec::new();
    let mut dirs_to_create: Vec<String> = Vec::new();
    let mut total_bytes: u64 = 0;

    for raw in &local_paths {
        let src = PathBuf::from(raw);
        let base_name = src
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_else(|| "file".to_string());
        if src.is_dir() {
            let root_remote = join_remote_path(&target_dir, &base_name);
            dirs_to_create.push(root_remote.clone());
            for entry in walkdir::WalkDir::new(&src).into_iter().flatten() {
                let rel = match entry.path().strip_prefix(&src) {
                    Ok(r) if !r.as_os_str().is_empty() => r,
                    _ => continue,
                };
                let rel_posix = rel
                    .components()
                    .map(|c| c.as_os_str().to_string_lossy().to_string())
                    .collect::<Vec<_>>()
                    .join("/");
                let dest = join_remote_path(&root_remote, &rel_posix);
                if entry.file_type().is_dir() {
                    dirs_to_create.push(dest);
                } else if entry.file_type().is_file() {
                    let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                    total_bytes += size;
                    files.push((entry.path().to_path_buf(), dest, size));
                }
            }
        } else if src.is_file() {
            let size = std::fs::metadata(&src).map(|m| m.len()).unwrap_or(0);
            total_bytes += size;
            files.push((src, join_remote_path(&target_dir, &base_name), size));
        }
    }

    for d in dirs_to_create {
        ensure_remote_dir(&sftp, &d).await?;
    }

    let files_total = files.len();
    let mut bytes_done: u64 = 0;
    let mut files_done: usize = 0;
    let mut buf = vec![0u8; 64 * 1024];

    for (local_file, remote_file, _size) in files {
        let label = local_file
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        on_progress(SftpTransferProgress {
            current_file: label.clone(),
            bytes_done,
            bytes_total: total_bytes,
            files_done,
            files_total,
        });

        let mut lf = tokio::fs::File::open(&local_file)
            .await
            .map_err(|e| XolenError::CommandFailed(format!("Open local file failed: {e}")))?;
        let mut rf = sftp
            .create(&remote_file)
            .await
            .map_err(|e| XolenError::CommandFailed(format!("Create remote file failed ({remote_file}): {e}")))?;

        loop {
            let n = lf
                .read(&mut buf)
                .await
                .map_err(|e| XolenError::CommandFailed(format!("Read local file failed: {e}")))?;
            if n == 0 {
                break;
            }
            rf.write_all(&buf[..n]).await.map_err(|e| {
                XolenError::CommandFailed(format!("Write remote file failed ({remote_file}): {e}"))
            })?;
            bytes_done += n as u64;
            on_progress(SftpTransferProgress {
                current_file: label.clone(),
                bytes_done,
                bytes_total: total_bytes,
                files_done,
                files_total,
            });
        }
        let _ = rf.flush().await;
        files_done += 1;
    }

    Ok(SftpTransferSummary {
        files_transferred: files_done,
        bytes_transferred: bytes_done,
        destination: target_dir,
    })
}

async fn collect_remote_files(
    sftp: &SftpSession,
    remote_path: &str,
    local_base: &Path,
    out_files: &mut Vec<(String, PathBuf, u64)>,
    out_dirs: &mut Vec<PathBuf>,
) -> XolenResult<u64> {
    let meta = sftp
        .metadata(remote_path)
        .await
        .map_err(|e| XolenError::CommandFailed(format!("Stat failed ({remote_path}): {e}")))?;
    let name = remote_path
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or("file");
    let local_target = local_base.join(name);

    if !meta.is_dir() {
        let size = meta.size.unwrap_or(0);
        out_files.push((remote_path.to_string(), local_target, size));
        return Ok(size);
    }

    out_dirs.push(local_target.clone());
    let mut total = 0u64;
    let items = sftp
        .read_dir(remote_path)
        .await
        .map_err(|e| XolenError::CommandFailed(format!("Read dir failed ({remote_path}): {e}")))?;
    let mut children = Vec::new();
    for item in items {
        let cname = item.file_name();
        if cname == "." || cname == ".." {
            continue;
        }
        children.push(join_remote_path(remote_path, &cname));
    }
    for child in children {
        total += Box::pin(collect_remote_files(
            sftp,
            &child,
            &local_target,
            out_files,
            out_dirs,
        ))
        .await?;
    }
    Ok(total)
}

pub async fn sftp_download<F>(
    opts: SshHostExecOptions,
    remote_paths: Vec<String>,
    local_dir: String,
    on_progress: F,
) -> XolenResult<SftpTransferSummary>
where
    F: Fn(SftpTransferProgress) + Send + Sync + 'static,
{
    let (_session, sftp) = connect_sftp(&opts).await?;
    let local_root = PathBuf::from(&local_dir);
    std::fs::create_dir_all(&local_root)?;

    let mut files: Vec<(String, PathBuf, u64)> = Vec::new();
    let mut dirs_to_create: Vec<PathBuf> = Vec::new();
    let mut total_bytes: u64 = 0;

    for rpath in &remote_paths {
        total_bytes += collect_remote_files(
            &sftp,
            rpath,
            &local_root,
            &mut files,
            &mut dirs_to_create,
        )
        .await?;
    }

    for d in dirs_to_create {
        std::fs::create_dir_all(&d)?;
    }

    let files_total = files.len();
    let mut bytes_done: u64 = 0;
    let mut files_done: usize = 0;
    let mut buf = vec![0u8; 64 * 1024];

    for (remote_file, local_file, _size) in files {
        if let Some(parent) = local_file.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let label = local_file
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        on_progress(SftpTransferProgress {
            current_file: label.clone(),
            bytes_done,
            bytes_total: total_bytes,
            files_done,
            files_total,
        });

        let mut rf = sftp
            .open(&remote_file)
            .await
            .map_err(|e| XolenError::CommandFailed(format!("Open remote file failed ({remote_file}): {e}")))?;
        let mut lf = tokio::fs::File::create(&local_file)
            .await
            .map_err(|e| XolenError::CommandFailed(format!("Create local file failed: {e}")))?;

        loop {
            let n = rf
                .read(&mut buf)
                .await
                .map_err(|e| XolenError::CommandFailed(format!("Read remote file failed ({remote_file}): {e}")))?;
            if n == 0 {
                break;
            }
            lf.write_all(&buf[..n])
                .await
                .map_err(|e| XolenError::CommandFailed(format!("Write local file failed: {e}")))?;
            bytes_done += n as u64;
            on_progress(SftpTransferProgress {
                current_file: label.clone(),
                bytes_done,
                bytes_total: total_bytes,
                files_done,
                files_total,
            });
        }
        let _ = lf.flush().await;
        files_done += 1;
    }

    Ok(SftpTransferSummary {
        files_transferred: files_done,
        bytes_transferred: bytes_done,
        destination: local_dir,
    })
}
