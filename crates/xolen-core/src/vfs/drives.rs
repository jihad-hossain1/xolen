#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::error::{XolenError, XolenResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DriveInfo {
    pub name: String,
    pub label: String,
    pub device_path: String,
    pub mount_point: String,
    pub fs_type: Option<String>,
    pub total_bytes: u64,
    #[serde(default)]
    pub used_bytes: u64,
    #[serde(default)]
    pub free_bytes: u64,
    pub is_removable: bool,
}

/// Parses POSIX `df -Pk` output (1024-byte blocks) and returns `(total_bytes, used_bytes, free_bytes)`
/// for the last data line.
pub fn parse_df_pk_bytes(output: &str) -> Option<(u64, u64, u64)> {
    let line = output
        .lines()
        .skip(1)
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .last()?;
    let parts: Vec<&str> = line.split_whitespace().collect();
    if parts.len() < 4 {
        return None;
    }
    // `df -Pk` format: Filesystem 1024-blocks Used Available Capacity Mounted
    // Handle edge case where filesystem name has spaces by indexing from the right when len >= 6.
    let (total_k, used_k, avail_k) = if parts.len() >= 6 {
        let len = parts.len();
        (
            parts[len - 5].parse::<u64>().ok()?,
            parts[len - 4].parse::<u64>().ok()?,
            parts[len - 3].parse::<u64>().ok()?,
        )
    } else {
        (
            parts[1].parse::<u64>().ok()?,
            parts[2].parse::<u64>().ok()?,
            parts[3].parse::<u64>().ok()?,
        )
    };
    Some((
        total_k.saturating_mul(1024),
        used_k.saturating_mul(1024),
        avail_k.saturating_mul(1024),
    ))
}

#[cfg(not(target_os = "windows"))]
fn query_mount_space(mount_point: &str) -> Option<(u64, u64, u64)> {
    let out = std::process::Command::new("df")
        .args(["-Pk", mount_point])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    parse_df_pk_bytes(&text)
}

#[cfg(any(target_os = "windows", test))]
#[derive(Debug, Deserialize)]
struct WinLogicalDisk {
    #[serde(rename = "DeviceID")]
    device_id: String,
    #[serde(rename = "VolumeName")]
    volume_name: Option<String>,
    #[serde(rename = "FileSystem")]
    file_system: Option<String>,
    #[serde(rename = "Size")]
    size: Option<u64>,
    #[serde(rename = "FreeSpace")]
    free_space: Option<u64>,
    #[serde(rename = "DriveType")]
    drive_type: Option<u32>,
}

/// Parses JSON emitted by `Get-CimInstance Win32_LogicalDisk | ConvertTo-Json -Compress`.
/// Handles both a single JSON object and a JSON array.
#[cfg(any(target_os = "windows", test))]
pub fn parse_windows_logical_disks(json: &str) -> Vec<DriveInfo> {
    let trimmed = json.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let disks: Vec<WinLogicalDisk> = if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).unwrap_or_default()
    } else {
        serde_json::from_str::<WinLogicalDisk>(trimmed)
            .into_iter()
            .collect()
    };
    disks
        .into_iter()
        .map(|d| {
            let total = d.size.unwrap_or(0);
            let free = d.free_space.unwrap_or(0);
            let used = total.saturating_sub(free);
            let dev = d.device_id.trim().to_string();
            let root = if dev.ends_with('\\') {
                dev.clone()
            } else {
                format!("{dev}\\")
            };
            let label = d
                .volume_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|v| format!("{v} ({dev})"))
                .unwrap_or_else(|| format!("Local Disk ({dev})"));
            DriveInfo {
                name: dev.clone(),
                label,
                device_path: dev,
                mount_point: root,
                fs_type: d.file_system.filter(|s| !s.trim().is_empty()),
                total_bytes: total,
                used_bytes: used,
                free_bytes: free,
                // DriveType 2 == Removable Disk
                is_removable: d.drive_type == Some(2),
            }
        })
        .collect()
}

#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
#[derive(Debug, Deserialize)]
struct LsblkOutput {
    blockdevices: Vec<LsblkDevice>,
}

#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
#[derive(Debug, Deserialize)]
struct LsblkDevice {
    name: String,
    label: Option<String>,
    mountpoint: Option<String>,
    mountpoints: Option<Vec<Option<String>>>,
    size: Option<u64>,
    rm: Option<bool>,
    fstype: Option<String>,
    children: Option<Vec<LsblkDevice>>,
}

#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
fn collect_devices(devs: &[LsblkDevice], parent_rm: bool, out: &mut Vec<DriveInfo>) {
    for dev in devs {
        let is_rm = dev.rm.unwrap_or(false) || parent_rm;
        let mount_point = dev.mountpoint.clone().or_else(|| {
            dev.mountpoints
                .as_ref()
                .and_then(|mps| mps.iter().flatten().next().cloned())
        });

        if let Some(mp) = mount_point {
            if !mp.is_empty() && mp != "[SWAP]" && !mp.starts_with("/boot") {
                let label = dev
                    .label
                    .clone()
                    .filter(|l| !l.trim().is_empty())
                    .unwrap_or_else(|| {
                        if mp == "/" {
                            "Root Filesystem".to_string()
                        } else {
                            mp.rsplit('/').next().unwrap_or(&dev.name).to_string()
                        }
                    });
                let (df_total, used_bytes, free_bytes) =
                    query_mount_space(&mp).unwrap_or((dev.size.unwrap_or(0), 0, 0));
                let total_bytes = if df_total > 0 {
                    df_total
                } else {
                    dev.size.unwrap_or(0)
                };
                out.push(DriveInfo {
                    name: dev.name.clone(),
                    label,
                    device_path: format!("/dev/{}", dev.name),
                    mount_point: mp,
                    fs_type: dev.fstype.clone(),
                    total_bytes,
                    used_bytes,
                    free_bytes,
                    is_removable: is_rm,
                });
            }
        }

        if let Some(children) = &dev.children {
            collect_devices(children, is_rm, out);
        }
    }
}

pub fn list_drives() -> XolenResult<Vec<DriveInfo>> {
    #[cfg(target_os = "android")]
    {
        let (total_bytes, used_bytes, free_bytes) =
            query_mount_space("/storage/emulated/0").unwrap_or((0, 0, 0));
        let mut drives = vec![DriveInfo {
            name: "internal".to_string(),
            label: "Internal Storage".to_string(),
            device_path: "/storage/emulated/0".to_string(),
            mount_point: "/storage/emulated/0".to_string(),
            fs_type: Some("fuse".to_string()),
            total_bytes,
            used_bytes,
            free_bytes,
            is_removable: false,
        }];
        if let Ok(rd) = std::fs::read_dir("/storage") {
            for entry in rd.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name == "emulated" || name == "self" {
                    continue;
                }
                let p = entry.path();
                if p.is_dir() {
                    let mp = p.to_string_lossy().to_string();
                    let (t, u, f) = query_mount_space(&mp).unwrap_or((0, 0, 0));
                    drives.push(DriveInfo {
                        name: name.clone(),
                        label: format!("SD / USB ({name})"),
                        device_path: mp.clone(),
                        mount_point: mp,
                        fs_type: None,
                        total_bytes: t,
                        used_bytes: u,
                        free_bytes: f,
                        is_removable: true,
                    });
                }
            }
        }
        Ok(drives)
    }

    #[cfg(target_os = "ios")]
    {
        let docs = crate::platform::app_home_dir();
        let mp = docs.to_string_lossy().to_string();
        let (total_bytes, used_bytes, free_bytes) =
            query_mount_space(&mp).unwrap_or((0, 0, 0));
        Ok(vec![DriveInfo {
            name: "documents".to_string(),
            label: "XOLEN Files".to_string(),
            device_path: mp.clone(),
            mount_point: mp,
            fs_type: Some("apfs".to_string()),
            total_bytes,
            used_bytes,
            free_bytes,
            is_removable: false,
        }])
    }

    #[cfg(target_os = "windows")]
    {
        let out = std::process::Command::new("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                "Get-CimInstance Win32_LogicalDisk | Select-Object DeviceID,VolumeName,FileSystem,Size,FreeSpace,DriveType | ConvertTo-Json -Compress",
            ])
            .output();
        if let Ok(o) = out {
            if o.status.success() {
                let parsed = parse_windows_logical_disks(&String::from_utf8_lossy(&o.stdout));
                if !parsed.is_empty() {
                    return Ok(parsed);
                }
            }
        }

        let mut drives = Vec::new();
        for letter in b'A'..=b'Z' {
            let ch = letter as char;
            let root = format!("{ch}:\\");
            if std::path::Path::new(&root).exists() {
                drives.push(DriveInfo {
                    name: format!("{ch}:"),
                    label: format!("Local Disk ({ch}:)"),
                    device_path: format!("{ch}:"),
                    mount_point: root,
                    fs_type: None,
                    total_bytes: 0,
                    used_bytes: 0,
                    free_bytes: 0,
                    is_removable: false,
                });
            }
        }
        if drives.is_empty() {
            drives.push(DriveInfo {
                name: "C:".to_string(),
                label: "Local Disk (C:)".to_string(),
                device_path: "C:".to_string(),
                mount_point: "C:\\".to_string(),
                fs_type: None,
                total_bytes: 0,
                used_bytes: 0,
                free_bytes: 0,
                is_removable: false,
            });
        }
        Ok(drives)
    }

    #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
    {
        let output = Command::new("lsblk")
            .args(["-J", "-b", "-o", "NAME,LABEL,MOUNTPOINT,MOUNTPOINTS,SIZE,RM,FSTYPE"])
            .output();

        if let Ok(out) = output {
            if out.status.success() {
                if let Ok(parsed) = serde_json::from_slice::<LsblkOutput>(&out.stdout) {
                    let mut drives = Vec::new();
                    collect_devices(&parsed.blockdevices, false, &mut drives);
                    return Ok(drives);
                }
            }
        }

        // Fallback: minimal root entry
        let (total_bytes, used_bytes, free_bytes) =
            query_mount_space("/").unwrap_or((0, 0, 0));
        Ok(vec![DriveInfo {
            name: "root".to_string(),
            label: "Root Filesystem".to_string(),
            device_path: "/".to_string(),
            mount_point: "/".to_string(),
            fs_type: None,
            total_bytes,
            used_bytes,
            free_bytes,
            is_removable: false,
        }])
    }
}

pub fn unmount_drive(device_path: &str) -> XolenResult<()> {
    #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
    {
        let out = Command::new("udisksctl")
            .args(["unmount", "-b", device_path])
            .output()
            .map_err(|e| XolenError::CommandFailed(format!("udisksctl failed: {e}")))?;

        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(XolenError::CommandFailed(stderr));
        }
        Ok(())
    }
    #[cfg(target_os = "windows")]
    {
        let _ = device_path;
        Err(XolenError::InvalidArgument(
            "Safely eject removable drives from the Windows taskbar notification area".to_string(),
        ))
    }
    #[cfg(target_os = "android")]
    {
        let _ = device_path;
        Err(XolenError::InvalidArgument(
            "Unmounting drives must be done from Android Settings → Storage".to_string(),
        ))
    }
    #[cfg(target_os = "ios")]
    {
        let _ = device_path;
        Err(XolenError::InvalidArgument(
            "External storage volumes are managed by the iOS Files app".to_string(),
        ))
    }
}
