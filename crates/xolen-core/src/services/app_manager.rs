use std::fs;
use std::path::Path;
#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
use std::path::PathBuf;
use std::process::Command;

use serde::{Deserialize, Serialize};

use crate::error::{XolenError, XolenResult};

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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopAppMatch {
    pub id: String,
    pub name: String,
    pub exec: String,
    pub desktop_path: String,
}

#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
fn parse_desktop_mime_types(path: &Path) -> Option<(String, String, Vec<String>)> {
    let content = fs::read_to_string(path).ok()?;
    let mut in_entry = false;
    let mut name = None;
    let mut exec = None;
    let mut mimes = Vec::new();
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
                "Exec" if exec.is_none() => exec = Some(v.trim().to_string()),
                "MimeType" => {
                    mimes = v
                        .split(';')
                        .map(|s| s.trim().to_lowercase())
                        .filter(|s| !s.is_empty())
                        .collect();
                }
                "NoDisplay" if v.trim().eq_ignore_ascii_case("true") => no_display = true,
                _ => {}
            }
        }
    }

    if no_display || mimes.is_empty() {
        return None;
    }
    Some((name?, exec?, mimes))
}

#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
fn mime_matches(pattern: &str, target: &str) -> bool {
    if pattern == target {
        return true;
    }
    if let Some((pat_type, pat_sub)) = pattern.split_once('/') {
        if let Some((tgt_type, _)) = target.split_once('/') {
            return pat_sub == "*" && pat_type == tgt_type;
        }
    }
    false
}

pub fn list_apps_for_file(file_path: &Path) -> XolenResult<Vec<DesktopAppMatch>> {
    #[cfg(any(target_os = "android", target_os = "ios", target_os = "windows"))]
    {
        let _ = file_path;
        return Ok(Vec::new());
    }
    #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
    {
        let mime_info = crate::vfs::local::query_default_app(file_path)?;
    let mime_lower = mime_info.mime_type.to_lowercase();
    let (super_type, _) = mime_lower.split_once('/').unwrap_or((&mime_lower, ""));

    let mut dirs_to_scan: Vec<PathBuf> = vec![
        PathBuf::from("/usr/share/applications"),
        PathBuf::from("/usr/local/share/applications"),
    ];
    if let Some(data) = dirs::data_local_dir() {
        dirs_to_scan.push(data.join("applications"));
    }

    let mut matches = Vec::new();
    let mut seen_names = std::collections::HashSet::new();

    for dir in dirs_to_scan {
        let Ok(rd) = fs::read_dir(&dir) else { continue };
        for entry in rd.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()) != Some("desktop") {
                continue;
            }
            let Some((name, exec, mimes)) = parse_desktop_mime_types(&p) else {
                continue;
            };
            let matched = mimes
                .iter()
                .any(|m| mime_matches(m, &mime_lower) || (super_type == "text" && m == "text/plain"));
            if !matched {
                continue;
            }
            if !seen_names.insert(name.to_lowercase()) {
                continue;
            }
            let id = p
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| name.clone());
            matches.push(DesktopAppMatch {
                id,
                name,
                exec,
                desktop_path: p.to_string_lossy().to_string(),
            });
        }
    }

        matches.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        matches.truncate(20);
        Ok(matches)
    }
}

pub fn open_file_with_exec(exec_raw: &str, file_path: &Path) -> XolenResult<()> {
    let tokens: Vec<&str> = exec_raw.split_whitespace().collect();
    let Some((prog, raw_args)) = tokens.split_first() else {
        return Err(XolenError::InvalidArgument("Empty Exec command".to_string()));
    };

    let file_str = file_path.to_string_lossy().to_string();
    let file_uri = format!("file://{file_str}");
    let mut args: Vec<String> = Vec::new();
    let mut substituted = false;

    for tok in raw_args {
        match *tok {
            "%f" | "%F" => {
                args.push(file_str.clone());
                substituted = true;
            }
            "%u" | "%U" => {
                args.push(file_uri.clone());
                substituted = true;
            }
            t if t.starts_with('%') => {}
            other => args.push(other.to_string()),
        }
    }
    if !substituted {
        args.push(file_str);
    }

    let clean_prog = prog.trim_matches('"');
    Command::new(clean_prog)
        .args(&args)
        .spawn()
        .map_err(|e| XolenError::CommandFailed(format!("Failed to launch {clean_prog}: {e}")))?;
    Ok(())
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

#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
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

#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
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

#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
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
    #[cfg(any(target_os = "android", target_os = "ios", target_os = "windows"))]
    {
        let _ = include_system;
        Vec::new()
    }
    #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
    {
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
}

pub fn launch_linux_app(app: &LinuxAppInfo) -> XolenResult<()> {
    match app.source {
        AppSource::Flatpak => {
            Command::new("flatpak")
                .args(["run", &app.id])
                .spawn()
                .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
            Ok(())
        }
        AppSource::AppImage => {
            let p = app
                .path
                .as_deref()
                .ok_or_else(|| XolenError::InvalidArgument("Missing AppImage path".to_string()))?;
            Command::new(p)
                .spawn()
                .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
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
                        .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                    return Ok(());
                }
            }
            Err(XolenError::InvalidArgument("No executable command found".to_string()))
        }
        AppSource::SystemPackage => Err(XolenError::InvalidArgument(
            "System packages cannot be launched directly".to_string(),
        )),
    }
}

pub fn uninstall_flatpak(app_id: &str) -> XolenResult<()> {
    let out = Command::new("flatpak")
        .args(["uninstall", "-y", app_id])
        .output()
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
    if !out.status.success() {
        return Err(XolenError::CommandFailed(
            String::from_utf8_lossy(&out.stderr).trim().to_string(),
        ));
    }
    Ok(())
}
