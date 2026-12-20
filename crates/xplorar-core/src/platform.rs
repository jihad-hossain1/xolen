use std::path::PathBuf;
use std::sync::OnceLock;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppPaths {
    pub home_dir: PathBuf,
    pub config_dir: PathBuf,
    pub data_dir: PathBuf,
    pub cache_dir: PathBuf,
}

static APP_PATHS: OnceLock<AppPaths> = OnceLock::new();

pub fn init_app_paths(paths: AppPaths) {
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
    #[cfg(not(target_os = "android"))]
    {
        dirs::home_dir().unwrap_or_else(std::env::temp_dir)
    }
}

pub fn app_config_dir() -> PathBuf {
    if let Some(p) = APP_PATHS.get() {
        return p.config_dir.clone();
    }
    dirs::config_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("linux-xplorar")
}

pub fn app_data_dir() -> PathBuf {
    if let Some(p) = APP_PATHS.get() {
        return p.data_dir.clone();
    }
    dirs::data_local_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("linux-xplorar")
}

pub fn app_cache_dir() -> PathBuf {
    if let Some(p) = APP_PATHS.get() {
        return p.cache_dir.clone();
    }
    dirs::cache_dir()
        .unwrap_or_else(std::env::temp_dir)
        .join("linux-xplorar")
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
                supports_ssh: false,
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
        #[cfg(all(not(target_os = "android"), not(target_os = "windows")))]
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
