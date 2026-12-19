use std::fs;
use std::io::Read;
use std::net::UdpSocket;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use suppaftp::FtpStream;

use crate::error::{XplorarError, XplorarResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RemoteProtocol {
    Ftp,
    Sftp,
    Webdav,
    Smb,
    CloudRclone,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteProfile {
    pub id: String,
    pub name: String,
    pub protocol: RemoteProtocol,
    pub host: String,
    pub port: Option<u16>,
    pub username: Option<String>,
    pub password: Option<String>,
    pub base_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DlnaDevice {
    pub location: String,
    pub server: String,
    pub usn: String,
}

fn profiles_file() -> PathBuf {
    dirs::config_dir()
        .unwrap_or_else(|| PathBuf::from("/tmp"))
        .join("linux-xplorar")
        .join("remotes.json")
}

pub fn load_remote_profiles() -> Vec<RemoteProfile> {
    let p = profiles_file();
    if let Ok(raw) = fs::read_to_string(p) {
        if let Ok(list) = serde_json::from_str::<Vec<RemoteProfile>>(&raw) {
            return list;
        }
    }
    Vec::new()
}

pub fn save_remote_profiles(profiles: &[RemoteProfile]) -> XplorarResult<()> {
    let p = profiles_file();
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(p, serde_json::to_string_pretty(profiles)?)?;
    Ok(())
}

pub fn discover_dlna_devices(timeout_ms: u64) -> Vec<DlnaDevice> {
    let Ok(socket) = UdpSocket::bind("0.0.0.0:0") else {
        return Vec::new();
    };
    let _ = socket.set_read_timeout(Some(Duration::from_millis(timeout_ms.clamp(300, 3000))));
    let req = concat!(
        "M-SEARCH * HTTP/1.1\r\n",
        "HOST: 239.255.255.250:1900\r\n",
        "MAN: \"ssdp:discover\"\r\n",
        "MX: 2\r\n",
        "ST: urn:schemas-upnp-org:device:MediaServer:1\r\n\r\n"
    );
    let _ = socket.send_to(req.as_bytes(), "239.255.255.250:1900");

    let mut devices = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut buf = [0u8; 4096];

    while let Ok((len, _addr)) = socket.recv_from(&mut buf) {
        let text = String::from_utf8_lossy(&buf[..len]);
        let mut location = String::new();
        let mut server = String::new();
        let mut usn = String::new();
        for line in text.lines() {
            if let Some((k, v)) = line.split_once(':') {
                match k.trim().to_ascii_lowercase().as_str() {
                    "location" => location = v.trim().to_string(),
                    "server" => server = v.trim().to_string(),
                    "usn" => usn = v.trim().to_string(),
                    _ => {}
                }
            }
        }
        if !location.is_empty() && seen.insert(location.clone()) {
            devices.push(DlnaDevice {
                location,
                server,
                usn,
            });
        }
    }
    devices
}

pub fn list_rclone_remotes() -> Vec<String> {
    let Ok(out) = Command::new("rclone").arg("listremotes").output() else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(|l| l.trim().trim_end_matches(':').to_string())
        .filter(|l| !l.is_empty())
        .collect()
}

pub async fn remote_list_dir(
    profile: &RemoteProfile,
    sub_path: &str,
) -> XplorarResult<Vec<RemoteEntry>> {
    match profile.protocol {
        RemoteProtocol::Webdav => webdav_list(profile, sub_path).await,
        RemoteProtocol::Ftp => {
            let p = profile.clone();
            let sp = sub_path.to_string();
            tokio::task::spawn_blocking(move || ftp_list(&p, &sp))
                .await
                .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
        }
        RemoteProtocol::Sftp => {
            let p = profile.clone();
            let sp = sub_path.to_string();
            tokio::task::spawn_blocking(move || sftp_list(&p, &sp))
                .await
                .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
        }
        RemoteProtocol::Smb => {
            let p = profile.clone();
            let sp = sub_path.to_string();
            tokio::task::spawn_blocking(move || smb_list(&p, &sp))
                .await
                .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
        }
        RemoteProtocol::CloudRclone => {
            let p = profile.clone();
            let sp = sub_path.to_string();
            tokio::task::spawn_blocking(move || rclone_list(&p, &sp))
                .await
                .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
        }
    }
}

pub async fn remote_download(
    profile: &RemoteProfile,
    remote_path: &str,
    local_dest_dir: &Path,
) -> XplorarResult<String> {
    fs::create_dir_all(local_dest_dir)?;
    let filename = remote_path
        .trim_end_matches('/')
        .rsplit('/')
        .next()
        .unwrap_or("downloaded_file");
    let out_file = local_dest_dir.join(filename);

    match profile.protocol {
        RemoteProtocol::Webdav => {
            let url = build_webdav_url(profile, remote_path);
            let client = reqwest::Client::new();
            let mut req = client.get(&url);
            if let Some(user) = &profile.username {
                req = req.basic_auth(user, profile.password.as_deref());
            }
            let bytes = req
                .send()
                .await
                .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
                .error_for_status()
                .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
                .bytes()
                .await
                .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;
            fs::write(&out_file, &bytes)?;
            Ok(out_file.to_string_lossy().to_string())
        }
        RemoteProtocol::Ftp => {
            let p = profile.clone();
            let rpath = remote_path.to_string();
            let dst = out_file.clone();
            tokio::task::spawn_blocking(move || {
                let mut ftp = ftp_connect(&p)?;
                let mut cursor = ftp
                    .retr_as_buffer(&rpath)
                    .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;
                let mut buf = Vec::new();
                cursor.read_to_end(&mut buf)?;
                fs::write(&dst, buf)?;
                let _ = ftp.quit();
                Ok(dst.to_string_lossy().to_string())
            })
            .await
            .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
        }
        RemoteProtocol::Sftp => {
            let target = match &profile.username {
                Some(u) if !u.is_empty() => format!("{u}@{}:{remote_path}", profile.host),
                _ => format!("{}:{remote_path}", profile.host),
            };
            let mut cmd = Command::new("scp");
            if let Some(port) = profile.port {
                cmd.args(["-P", &port.to_string()]);
            }
            let out = cmd
                .arg(&target)
                .arg(&out_file)
                .output()
                .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;
            if !out.status.success() {
                return Err(XplorarError::CommandFailed(
                    String::from_utf8_lossy(&out.stderr).trim().to_string(),
                ));
            }
            Ok(out_file.to_string_lossy().to_string())
        }
        RemoteProtocol::CloudRclone => {
            let remote_spec = format!("{}:{}", profile.host.trim_end_matches(':'), remote_path.trim_start_matches('/'));
            let out = Command::new("rclone")
                .args(["copyto", &remote_spec])
                .arg(&out_file)
                .output()
                .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;
            if !out.status.success() {
                return Err(XplorarError::CommandFailed(
                    String::from_utf8_lossy(&out.stderr).trim().to_string(),
                ));
            }
            Ok(out_file.to_string_lossy().to_string())
        }
        RemoteProtocol::Smb => Err(XplorarError::InvalidArgument(
            "Use smbclient or mount share in Files for SMB transfers".to_string(),
        )),
    }
}

fn build_webdav_url(profile: &RemoteProfile, sub_path: &str) -> String {
    let base = profile.host.trim_end_matches('/');
    let rel = sub_path.trim_start_matches('/');
    if rel.is_empty() {
        format!("{base}/")
    } else {
        format!("{base}/{rel}")
    }
}

async fn webdav_list(profile: &RemoteProfile, sub_path: &str) -> XplorarResult<Vec<RemoteEntry>> {
    let url = build_webdav_url(profile, sub_path);
    let client = reqwest::Client::new();
    let method = reqwest::Method::from_bytes(b"PROPFIND").unwrap();
    let mut req = client.request(method, &url).header("Depth", "1");
    if let Some(user) = &profile.username {
        req = req.basic_auth(user, profile.password.as_deref());
    }
    let text = req
        .send()
        .await
        .map_err(|e| XplorarError::CommandFailed(format!("WebDAV request failed: {e}")))?
        .error_for_status()
        .map_err(|e| XplorarError::CommandFailed(format!("WebDAV error: {e}")))?
        .text()
        .await
        .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;

    let re = regex::Regex::new(r"(?is)<(?:[a-z0-9]+:)?href>([^<]+)</(?:[a-z0-9]+:)?href>")?;
    let mut entries = Vec::new();
    for (idx, cap) in re.captures_iter(&text).enumerate() {
        if idx == 0 {
            continue; // skip self directory href
        }
        let href = cap[1].trim();
        let is_dir = href.ends_with('/');
        let clean = href.trim_end_matches('/');
        let name = clean.rsplit('/').next().unwrap_or(clean).to_string();
        if name.is_empty() {
            continue;
        }
        entries.push(RemoteEntry {
            name,
            path: clean.to_string(),
            is_dir,
            size: 0,
        });
    }
    Ok(entries)
}

fn normalize_ftp_host_port(raw_host: &str, explicit_port: Option<u16>) -> (String, u16) {
    let trimmed = raw_host
        .trim()
        .trim_start_matches("ftp://")
        .trim_start_matches("ftps://")
        .trim_end_matches('/');

    // Strip any path suffix if user pasted ftp://192.168.0.101:2222/sdcard
    let authority = trimmed.split('/').next().unwrap_or(trimmed);

    if let Some((h, p_str)) = authority.rsplit_once(':') {
        if let Ok(parsed_port) = p_str.parse::<u16>() {
            return (h.to_string(), explicit_port.unwrap_or(parsed_port));
        }
    }

    (authority.to_string(), explicit_port.unwrap_or(21))
}

fn ftp_connect(profile: &RemoteProfile) -> XplorarResult<FtpStream> {
    use std::net::{TcpStream, ToSocketAddrs};

    let (host, port) = normalize_ftp_host_port(&profile.host, profile.port);
    let addr_str = format!("{host}:{port}");
    let addrs: Vec<_> = addr_str
        .to_socket_addrs()
        .map_err(|e| XplorarError::CommandFailed(format!("DNS/address lookup failed for '{addr_str}': {e}")))?
        .collect();
    let sock_addr = addrs
        .first()
        .copied()
        .ok_or_else(|| XplorarError::CommandFailed(format!("No address resolved for '{addr_str}'")))?;

    let stream = TcpStream::connect_timeout(&sock_addr, Duration::from_secs(6))
        .map_err(|e| XplorarError::CommandFailed(format!("FTP connect to {addr_str} failed: {e}")))?;
    let _ = stream.set_read_timeout(Some(Duration::from_secs(15)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(15)));

    let mut ftp = FtpStream::connect_with_stream(stream)
        .map_err(|e| XplorarError::CommandFailed(format!("FTP handshake with {addr_str} failed: {e}")))?;

    let user = profile
        .username
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("anonymous");
    let pass = profile
        .password
        .as_deref()
        .filter(|s| !s.is_empty())
        .unwrap_or("anonymous@");
    ftp.login(user, pass)
        .map_err(|e| XplorarError::PermissionDenied(format!("FTP login failed for user '{user}': {e}")))?;
    Ok(ftp)
}

pub async fn remote_test_connection(profile: &RemoteProfile) -> XplorarResult<String> {
    match profile.protocol {
        RemoteProtocol::Ftp => {
            let p = profile.clone();
            tokio::task::spawn_blocking(move || {
                let (host, port) = normalize_ftp_host_port(&p.host, p.port);
                let mut ftp = ftp_connect(&p)?;
                let pwd = ftp.pwd().unwrap_or_else(|_| "/".to_string());
                let _ = ftp.quit();
                Ok(format!("Connected to FTP {host}:{port} (pwd: {pwd})"))
            })
            .await
            .map_err(|e| XplorarError::CommandFailed(e.to_string()))?
        }
        _ => {
            let items = remote_list_dir(profile, &profile.base_path).await?;
            Ok(format!("Connected! Found {} item(s) in root.", items.len()))
        }
    }
}

fn ftp_list(profile: &RemoteProfile, sub_path: &str) -> XplorarResult<Vec<RemoteEntry>> {
    let mut ftp = ftp_connect(profile)?;
    let target = if sub_path.trim().is_empty() {
        if profile.base_path.trim().is_empty() {
            "/"
        } else {
            &profile.base_path
        }
    } else {
        sub_path
    };

    if target != "/" {
        let _ = ftp.cwd(target);
    } else {
        let _ = ftp.cwd("/");
    }

    let lines = ftp
        .list(None)
        .or_else(|_| ftp.list(Some(target)))
        .map_err(|e| XplorarError::CommandFailed(format!("FTP list failed: {e}")))?;
    let _ = ftp.quit();

    let entries = lines
        .into_iter()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with("total ") {
                return None;
            }
            let is_dir = trimmed.starts_with('d');
            let cols: Vec<&str> = trimmed.split_whitespace().collect();
            let (name, size) = if cols.len() >= 9 {
                (cols[8..].join(" "), cols[4].parse::<u64>().unwrap_or(0))
            } else {
                (cols.last()?.to_string(), 0)
            };
            if name == "." || name == ".." {
                return None;
            }
            let prefix = target.trim_end_matches('/');
            let full = if prefix.is_empty() {
                format!("/{name}")
            } else {
                format!("{prefix}/{name}")
            };
            Some(RemoteEntry {
                name,
                path: full,
                is_dir,
                size: if is_dir { 0 } else { size },
            })
        })
        .collect();
    Ok(entries)
}

fn sftp_list(profile: &RemoteProfile, sub_path: &str) -> XplorarResult<Vec<RemoteEntry>> {
    let dir = if sub_path.is_empty() {
        &profile.base_path
    } else {
        sub_path
    };
    let target = match &profile.username {
        Some(u) if !u.is_empty() => format!("{u}@{}", profile.host),
        _ => profile.host.clone(),
    };
    let mut cmd = Command::new("ssh");
    cmd.args(["-o", "BatchMode=yes", "-o", "ConnectTimeout=8"]);
    if let Some(port) = profile.port {
        cmd.args(["-p", &port.to_string()]);
    }
    let out = cmd
        .arg(&target)
        .arg(format!("ls -la -- '{}'", dir.replace('\'', "'\\''")))
        .output()
        .map_err(|e| XplorarError::CommandFailed(format!("ssh failed: {e}")))?;

    if !out.status.success() {
        return Err(XplorarError::CommandFailed(
            String::from_utf8_lossy(&out.stderr).trim().to_string(),
        ));
    }

    let entries = String::from_utf8_lossy(&out.stdout)
        .lines()
        .skip(1)
        .filter_map(|line| {
            let cols: Vec<&str> = line.split_whitespace().collect();
            if cols.len() < 9 {
                return None;
            }
            let is_dir = cols[0].starts_with('d');
            let size = cols[4].parse::<u64>().unwrap_or(0);
            let name = cols[8..].join(" ");
            if name == "." || name == ".." {
                return None;
            }
            let full = format!("{}/{}", dir.trim_end_matches('/'), name);
            Some(RemoteEntry {
                name,
                path: full,
                is_dir,
                size,
            })
        })
        .collect();
    Ok(entries)
}

fn smb_list(profile: &RemoteProfile, sub_path: &str) -> XplorarResult<Vec<RemoteEntry>> {
    let share = format!("//{}/{}", profile.host.trim_matches('/'), profile.base_path.trim_matches('/'));
    let mut cmd = Command::new("smbclient");
    cmd.arg(&share);
    if let Some(user) = &profile.username {
        let auth = match &profile.password {
            Some(pw) if !pw.is_empty() => format!("{user}%{pw}"),
            _ => user.clone(),
        };
        cmd.args(["-U", &auth]);
    } else {
        cmd.arg("-N");
    }
    let ls_cmd = if sub_path.is_empty() {
        "ls".to_string()
    } else {
        format!("cd \"{}\"; ls", sub_path.replace('"', ""))
    };
    let out = cmd
        .args(["-c", &ls_cmd])
        .output()
        .map_err(|e| XplorarError::CommandFailed(format!("smbclient unavailable: {e}")))?;

    if !out.status.success() {
        return Err(XplorarError::CommandFailed(
            String::from_utf8_lossy(&out.stderr).trim().to_string(),
        ));
    }

    let entries = String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let trimmed = line.trim();
            if trimmed.is_empty() || trimmed.starts_with('.') || trimmed.contains("blocks of size") {
                return None;
            }
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() < 3 {
                return None;
            }
            let name = parts[0].to_string();
            let is_dir = parts[1].contains('D');
            Some(RemoteEntry {
                name: name.clone(),
                path: if sub_path.is_empty() {
                    name
                } else {
                    format!("{}/{}", sub_path.trim_end_matches('/'), name)
                },
                is_dir,
                size: parts[2].parse().unwrap_or(0),
            })
        })
        .collect();
    Ok(entries)
}

fn rclone_list(profile: &RemoteProfile, sub_path: &str) -> XplorarResult<Vec<RemoteEntry>> {
    let remote = profile.host.trim_end_matches(':');
    let rel = sub_path.trim_start_matches('/');
    let target = format!("{remote}:{rel}");
    let out = Command::new("rclone")
        .args(["lsjson", &target])
        .output()
        .map_err(|e| XplorarError::CommandFailed(format!("rclone not installed: {e}")))?;

    if !out.status.success() {
        return Err(XplorarError::CommandFailed(
            String::from_utf8_lossy(&out.stderr).trim().to_string(),
        ));
    }

    #[derive(Deserialize)]
    struct RcloneItem {
        #[serde(rename = "Name")]
        name: String,
        #[serde(rename = "Path")]
        path: String,
        #[serde(rename = "IsDir")]
        is_dir: bool,
        #[serde(rename = "Size")]
        size: i64,
    }

    let items: Vec<RcloneItem> = serde_json::from_slice(&out.stdout)?;
    Ok(items
        .into_iter()
        .map(|i| RemoteEntry {
            name: i.name,
            path: i.path,
            is_dir: i.is_dir,
            size: i.size.max(0) as u64,
        })
        .collect())
}
