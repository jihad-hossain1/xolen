use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::error::XolenResult;
use crate::vfs::{SortField, SortOrder};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FavoriteItem {
    pub label: String,
    pub path: String,
}

fn default_theme() -> String {
    "system".to_string()
}

fn default_icon_style() -> String {
    "outline".to_string()
}

fn default_terminal_mode() -> String {
    "system".to_string()
}

fn default_true() -> bool {
    true
}

fn default_view_mode() -> String {
    "details".to_string()
}

fn default_group_by() -> String {
    "none".to_string()
}

fn default_checkbox_mode() -> String {
    "on_select".to_string()
}

fn default_archive_format() -> String {
    "zip".to_string()
}

fn default_archive_compression() -> String {
    "normal".to_string()
}

fn default_archive_encryption() -> String {
    "none".to_string()
}

fn default_ui_zoom() -> u16 {
    100
}

fn default_bind_ip() -> String {
    "0.0.0.0".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LanIpHistoryEntry {
    pub value: String,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub last_used_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct LanServerProfile {
    pub id: String,
    pub name: String,
    pub root_dir: String,
    pub port: u16,
    #[serde(default = "default_bind_ip")]
    pub bind_ip: String,
    #[serde(default = "default_true")]
    pub exclude_hidden: bool,
    #[serde(default)]
    pub allowed_ips: Vec<String>,
    #[serde(default = "default_true")]
    pub allow_localhost: bool,
    #[serde(default)]
    pub mdns_override: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SearchHistoryEntry {
    pub id: String,
    pub label: String,
    pub name_pattern: String,
    #[serde(default)]
    pub content_query: String,
    #[serde(default)]
    pub use_regex: bool,
    #[serde(default)]
    pub content_regex: bool,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub mode: String,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default)]
    pub exclude_patterns: Vec<String>,
    #[serde(default)]
    pub last_used_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct SearchFilterPreset {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub mode: String,
    #[serde(default)]
    pub entry_type: String,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default)]
    pub exclude_patterns: Vec<String>,
    #[serde(default)]
    pub min_size: Option<u64>,
    #[serde(default)]
    pub max_size: Option<u64>,
    #[serde(default)]
    pub max_depth: Option<usize>,
    #[serde(default)]
    pub include_hidden: bool,
    #[serde(default)]
    pub search_in_archives: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    pub favorites: Vec<FavoriteItem>,
    pub hidden_paths: Vec<String>,
    pub show_hidden: bool,
    pub folders_first: bool,
    pub sort_field: SortField,
    pub sort_order: SortOrder,
    pub root_mode: bool,
    pub toolbar_buttons: Vec<String>,
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_icon_style")]
    pub icon_style: String,
    #[serde(default = "default_terminal_mode")]
    pub terminal_mode: String,
    #[serde(default)]
    pub custom_terminal_command: String,
    #[serde(default = "default_true")]
    pub dual_pane: bool,
    #[serde(default = "default_view_mode")]
    pub view_mode: String,
    #[serde(default = "default_group_by")]
    pub group_by: String,
    #[serde(default)]
    pub compact_view: bool,
    #[serde(default = "default_true")]
    pub show_checkboxes: bool,
    #[serde(default = "default_true")]
    pub show_extensions: bool,
    #[serde(default = "default_checkbox_mode")]
    pub checkbox_mode: String,
    #[serde(default = "default_archive_format")]
    pub archive_default_format: String,
    #[serde(default = "default_archive_compression")]
    pub archive_compression_level: String,
    #[serde(default = "default_archive_encryption")]
    pub archive_default_encryption: String,
    #[serde(default)]
    pub archive_extract_subfolder: bool,
    #[serde(default = "default_ui_zoom")]
    pub ui_zoom: u16,
    #[serde(default)]
    pub lan_bind_ip_history: Vec<LanIpHistoryEntry>,
    #[serde(default)]
    pub lan_allowed_ip_history: Vec<LanIpHistoryEntry>,
    #[serde(default)]
    pub lan_server_profiles: Vec<LanServerProfile>,
    #[serde(default)]
    pub search_history: Vec<SearchHistoryEntry>,
    #[serde(default)]
    pub search_presets: Vec<SearchFilterPreset>,
    #[serde(default = "default_true")]
    pub update_auto_check: bool,
    #[serde(default)]
    pub update_auto_download: bool,
    #[serde(default = "default_true")]
    pub update_telemetry_enabled: bool,
    #[serde(default)]
    pub update_install_id: String,
    #[serde(default)]
    pub update_last_checked_secs: u64,
    #[serde(default)]
    pub update_skipped_version: String,
    #[serde(default)]
    pub update_snoozed_until_secs: u64,
}

impl Default for AppConfig {
    fn default() -> Self {
        let mut favorites = Vec::new();
        let home = crate::platform::app_home_dir();
        if home.exists() {
            favorites.push(FavoriteItem {
                label: if cfg!(target_os = "android") {
                    "Internal".to_string()
                } else if cfg!(target_os = "ios") {
                    "XOLEN Files".to_string()
                } else {
                    "Home".to_string()
                },
                path: home.to_string_lossy().to_string(),
            });
            for (label, sub) in [
                ("Desktop", "Desktop"),
                ("Documents", "Documents"),
                ("Downloads", "Downloads"),
                ("Pictures", "Pictures"),
                ("DCIM", "DCIM"),
            ] {
                let p = home.join(sub);
                if p.exists() {
                    favorites.push(FavoriteItem {
                        label: label.to_string(),
                        path: p.to_string_lossy().to_string(),
                    });
                }
            }
        }
        Self {
            favorites,
            hidden_paths: Vec::new(),
            show_hidden: false,
            folders_first: true,
            sort_field: SortField::Name,
            sort_order: SortOrder::Asc,
            root_mode: false,
            toolbar_buttons: vec![
                "copy".to_string(),
                "move".to_string(),
                "new_folder".to_string(),
                "rename".to_string(),
                "batch_rename".to_string(),
                "delete".to_string(),
                "search".to_string(),
                "swap".to_string(),
                "refresh".to_string(),
            ],
            theme: default_theme(),
            icon_style: default_icon_style(),
            terminal_mode: default_terminal_mode(),
            custom_terminal_command: String::new(),
            dual_pane: true,
            view_mode: default_view_mode(),
            group_by: default_group_by(),
            compact_view: false,
            show_checkboxes: true,
            show_extensions: true,
            checkbox_mode: default_checkbox_mode(),
            archive_default_format: default_archive_format(),
            archive_compression_level: default_archive_compression(),
            archive_default_encryption: default_archive_encryption(),
            archive_extract_subfolder: false,
            ui_zoom: default_ui_zoom(),
            lan_bind_ip_history: Vec::new(),
            lan_allowed_ip_history: Vec::new(),
            lan_server_profiles: Vec::new(),
            search_history: Vec::new(),
            search_presets: Vec::new(),
            update_auto_check: true,
            update_auto_download: false,
            update_telemetry_enabled: true,
            update_install_id: String::new(),
            update_last_checked_secs: 0,
            update_skipped_version: String::new(),
            update_snoozed_until_secs: 0,
        }
    }
}

pub fn config_file_path() -> PathBuf {
    crate::platform::app_config_dir().join("config.json")
}

pub fn load_config() -> AppConfig {
    let path = config_file_path();
    if let Ok(raw) = fs::read_to_string(path) {
        if let Ok(cfg) = serde_json::from_str::<AppConfig>(&raw) {
            return cfg;
        }
    }
    AppConfig::default()
}

pub fn save_config(cfg: &AppConfig) -> XolenResult<()> {
    let path = config_file_path();
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let json = serde_json::to_string_pretty(cfg)?;
    fs::write(path, json)?;
    Ok(())
}
