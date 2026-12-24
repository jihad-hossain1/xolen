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
    pub is_removable: bool,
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
                out.push(DriveInfo {
                    name: dev.name.clone(),
                    label,
                    device_path: format!("/dev/{}", dev.name),
                    mount_point: mp,
                    fs_type: dev.fstype.clone(),
                    total_bytes: dev.size.unwrap_or(0),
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
        let mut drives = vec![DriveInfo {
            name: "internal".to_string(),
            label: "Internal Storage".to_string(),
            device_path: "/storage/emulated/0".to_string(),
            mount_point: "/storage/emulated/0".to_string(),
            fs_type: Some("fuse".to_string()),
            total_bytes: 0,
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
                    drives.push(DriveInfo {
                        name: name.clone(),
                        label: format!("SD / USB ({name})"),
                        device_path: mp.clone(),
                        mount_point: mp,
                        fs_type: None,
                        total_bytes: 0,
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
        Ok(vec![DriveInfo {
            name: "documents".to_string(),
            label: "XOLEN Files".to_string(),
            device_path: mp.clone(),
            mount_point: mp,
            fs_type: Some("apfs".to_string()),
            total_bytes: 0,
            is_removable: false,
        }])
    }

    #[cfg(target_os = "windows")]
    {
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
        Ok(vec![DriveInfo {
            name: "root".to_string(),
            label: "Root Filesystem".to_string(),
            device_path: "/".to_string(),
            mount_point: "/".to_string(),
            fs_type: None,
            total_bytes: 0,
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
