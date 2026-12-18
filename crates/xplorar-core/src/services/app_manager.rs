use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::error::{XplorarError, XplorarResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AppSource {
    Desktop,
    Flatpak,
    AppImage,
    SystemPackage,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LinuxAppInfo {
    pub id: String,
    pub name: String,
    pub comment: Option<String>,
    pub source: AppSource,
    pub exec: Option<String>,
    pub path: Option<String>,
    pub version: Option<String>,
    pub categories: Vec<String>,
    pub is_system: bool,
}

pub fn parse_desktop_file(path: &Path, is_system: bool) -> Option<LinuxAppInfo> {
    let content = fs::read_to_string(path).ok()?;
    let mut in_entry = false;
    let mut name = None;
    let mut comment = None;
    let mut exec = None;
    let mut categories = Vec::new();
    let mut no_display = false;

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') {
            in_entry = trimmed == "[Desktop Entry]";
            continue;
        }
        if !in_entry || trimmed.starts_with('#') || trimmed.is_empty() {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            match k.trim() {
                "Name" if name.is_none() => name = Some(v.trim().to_string()),
                "Comment" if comment.is_none() => comment = Some(v.trim().to_string()),
                "Exec" if exec.is_none() => exec = Some(v.trim().to_string()),
                "Categories" => {
                    categories = v
                        .split(';')
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty())
                        .collect();
                }
                "NoDisplay" if v.trim().eq_ignore_ascii_case("true") => no_display = true,
                _ => {}
            }
        }
    }

    if no_display {
        return None;
    }

    let app_name = name?;
    let id = path
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| app_name.clone());

    Some(LinuxAppInfo {
        id,
        name: app_name,
        comment,
        source: AppSource::Desktop,
        exec,
        path: Some(path.to_string_lossy().to_string()),
        version: None,
        categories,
        is_system,
    })
}

fn scan_desktop_dirs() -> Vec<LinuxAppInfo> {
    let mut dirs_to_scan: Vec<(PathBuf, bool)> = vec![
        (PathBuf::from("/usr/share/applications"), true),
        (PathBuf::from("/usr/local/share/applications"), true),
    ];
    if let Some(data) = dirs::data_local_dir() {
        dirs_to_scan.push((data.join("applications"), false));
    }

    let mut apps = Vec::new();
    for (dir, is_sys) in dirs_to_scan {
        let Ok(rd) = fs::read_dir(&dir) else { continue };
        for entry in rd.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) == Some("desktop") {
                if let Some(info) = parse_desktop_file(&p, is_sys) {
                    apps.push(info);
                }
            }
        }
    }
    apps
}

fn scan_flatpaks() -> Vec<LinuxAppInfo> {
    let Ok(out) = Command::new("flatpak")
        .args(["list", "--app", "--columns=application,name,version,description"])
        .output()
    else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let cols: Vec<&str> = line.split('\t').collect();
            if cols.len() < 2 {
                return None;
            }
            Some(LinuxAppInfo {
                id: cols[0].trim().to_string(),
                name: cols[1].trim().to_string(),
                version: cols.get(2).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
                comment: cols.get(3).map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
                source: AppSource::Flatpak,
                exec: Some(format!("flatpak run {}", cols[0].trim())),
                path: None,
                categories: vec!["Flatpak".to_string()],
                is_system: false,
            })
        })
        .collect()
}

fn scan_appimages() -> Vec<LinuxAppInfo> {
    let mut results = Vec::new();
    let Some(home) = dirs::home_dir() else {
        return results;
    };
    for sub in ["Applications", "Downloads"] {
        let dir = home.join(sub);
        let Ok(rd) = fs::read_dir(dir) else { continue };
        for entry in rd.flatten() {
            let p = entry.path();
            let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            if name.to_lowercase().ends_with(".appimage") {
                results.push(LinuxAppInfo {
                    id: p.to_string_lossy().to_string(),
                    name: name.trim_end_matches(".AppImage").to_string(),
                    comment: Some("Portable AppImage".to_string()),
                    source: AppSource::AppImage,
                    exec: Some(p.to_string_lossy().to_string()),
                    path: Some(p.to_string_lossy().to_string()),
                    version: None,
                    categories: vec!["AppImage".to_string()],
                    is_system: false,
                });
            }
        }
    }
    results
}

pub fn list_linux_apps(include_system: bool) -> Vec<LinuxAppInfo> {
    let mut apps = Vec::new();
    apps.extend(scan_flatpaks());
    apps.extend(scan_appimages());
    apps.extend(
        scan_desktop_dirs()
            .into_iter()
            .filter(|a| include_system || !a.is_system),
    );
    apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    apps
}

pub fn launch_linux_app(app: &LinuxAppInfo) -> XplorarResult<()> {
    match app.source {
        AppSource::Flatpak => {
            Command::new("flatpak")
                .args(["run", &app.id])
                .spawn()
                .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;
            Ok(())
        }
        AppSource::AppImage => {
            let p = app
                .path
                .as_deref()
                .ok_or_else(|| XplorarError::InvalidArgument("Missing AppImage path".to_string()))?;
            Command::new(p)
                .spawn()
                .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;
            Ok(())
        }
        AppSource::Desktop => {
            if let Some(exec_raw) = &app.exec {
                // Strip freedesktop field codes (%u, %U, %f, %F, etc.)
                let tokens: Vec<&str> = exec_raw
                    .split_whitespace()
                    .filter(|t| !t.starts_with('%'))
                    .collect();
                if let Some((prog, args)) = tokens.split_first() {
                    Command::new(prog)
                        .args(args)
                        .spawn()
                        .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;
                    return Ok(());
                }
            }
            Err(XplorarError::InvalidArgument("No executable command found".to_string()))
        }
        AppSource::SystemPackage => Err(XplorarError::InvalidArgument(
            "System packages cannot be launched directly".to_string(),
        )),
    }
}

pub fn uninstall_flatpak(app_id: &str) -> XplorarResult<()> {
    let out = Command::new("flatpak")
        .args(["uninstall", "-y", app_id])
        .output()
        .map_err(|e| XplorarError::CommandFailed(e.to_string()))?;
    if !out.status.success() {
        return Err(XplorarError::CommandFailed(
            String::from_utf8_lossy(&out.stderr).trim().to_string(),
        ));
    }
    Ok(())
}
