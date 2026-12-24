use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

const LEGACY_DIR_NAMES: &[&str] = &["com.linuxxplorar.app", "linux-xplorar"];

/// Best-effort one-time migration from legacy `linux-xplorar` / `com.linuxxplorar.app`
/// directories to the new `xolen` / `com.xolen.app` path when the target does not exist yet.
pub fn migrate_legacy_dir_if_needed(target: &Path) {
    if target.exists() {
        return;
    }
    let Some(parent) = target.parent() else {
        return;
    };
    for legacy_name in LEGACY_DIR_NAMES {
        let legacy = parent.join(legacy_name);
        if legacy != target && legacy.exists() {
            if std::fs::rename(&legacy, target).is_ok() {
                return;
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppPaths {
    pub home_dir: PathBuf,
    pub config_dir: PathBuf,
    pub data_dir: PathBuf,
    pub cache_dir: PathBuf,
}

static APP_PATHS: OnceLock<AppPaths> = OnceLock::new();

pub fn init_app_paths(paths: AppPaths) {
    migrate_legacy_dir_if_needed(&paths.config_dir);
    migrate_legacy_dir_if_needed(&paths.data_dir);
    migrate_legacy_dir_if_needed(&paths.cache_dir);
    let _ = APP_PATHS.set(paths);
}

pub fn app_home_dir() -> PathBuf {
    if let Some(p) = APP_PATHS.get() {
        return p.home_dir.clone();
    }
    #[cfg(target_os = "android")]
    {
        PathBuf::from("/storage/emulated/0")
    }
    #[cfg(target_os = "ios")]
    {
        dirs::document_dir()
            .or_else(dirs::home_dir)
            .unwrap_or_else(std::env::temp_dir)
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        dirs::home_dir().unwrap_or_else(std::env::temp_dir)
    }
}

pub fn app_config_dir() -> PathBuf {
    if let Some(p) = APP_PATHS.get() {
        return p.config_dir.clone();
    }
    let dir = dirs::config_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("xolen");
    migrate_legacy_dir_if_needed(&dir);
    dir
}

pub fn app_data_dir() -> PathBuf {
    if let Some(p) = APP_PATHS.get() {
        return p.data_dir.clone();
    }
    let dir = dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("xolen");
    migrate_legacy_dir_if_needed(&dir);
    dir
}

pub fn app_cache_dir() -> PathBuf {
    if let Some(p) = APP_PATHS.get() {
        return p.cache_dir.clone();
    }
    let dir = dirs::cache_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("xolen");
    migrate_legacy_dir_if_needed(&dir);
    dir
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlatformCapabilities {
    pub platform: String,
    pub supports_trash: bool,
    pub supports_root: bool,
    pub supports_drives: bool,
    pub supports_app_manager: bool,
    pub supports_git: bool,
    pub supports_ssh: bool,
    pub supports_system_open: bool,
    pub supports_smb: bool,
    pub supports_rclone: bool,
    pub supports_dev_cleanup: bool,
}

impl PlatformCapabilities {
    pub fn current() -> Self {
        #[cfg(target_os = "android")]
        {
            Self {
                platform: "android".to_string(),
                supports_trash: false,
                supports_root: false,
                supports_drives: true,
                supports_app_manager: false,
                supports_git: false,
                supports_ssh: true,
                supports_system_open: false,
                supports_smb: false,
                supports_rclone: false,
                supports_dev_cleanup: false,
            }
        }
        #[cfg(target_os = "windows")]
        {
            Self {
                platform: "windows".to_string(),
                supports_trash: true,
                supports_root: false,
                supports_drives: true,
                supports_app_manager: false,
                supports_git: true,
                supports_ssh: true,
                supports_system_open: true,
                supports_smb: false,
                supports_rclone: true,
                supports_dev_cleanup: true,
            }
        }
        #[cfg(target_os = "ios")]
        {
            Self {
                platform: "ios".to_string(),
                supports_trash: false,
                supports_root: false,
                supports_drives: true,
                supports_app_manager: false,
                supports_git: false,
                supports_ssh: true,
                supports_system_open: false,
                supports_smb: false,
                supports_rclone: false,
                supports_dev_cleanup: false,
            }
        }
        #[cfg(all(
            not(target_os = "android"),
            not(target_os = "ios"),
            not(target_os = "windows")
        ))]
        {
            Self {
                platform: "linux".to_string(),
                supports_trash: true,
                supports_root: true,
                supports_drives: true,
                supports_app_manager: true,
                supports_git: true,
                supports_ssh: true,
                supports_system_open: true,
                supports_smb: true,
                supports_rclone: true,
                supports_dev_cleanup: true,
            }
        }
    }
}
