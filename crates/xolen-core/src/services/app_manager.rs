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
    Deb,
    Rpm,
    WindowsExe,
    WindowsMsi,
    AndroidApk,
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
    #[serde(default)]
    pub origin: Option<String>,
    #[serde(default)]
    pub uninstall_command: Option<String>,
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
        origin: None,
        uninstall_command: None,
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
        .args([
            "list",
            "--app",
            "--columns=application,name,version,origin,description",
        ])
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
            let id = cols[0].trim().to_string();
            let origin = cols
                .get(3)
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            Some(LinuxAppInfo {
                id: id.clone(),
                name: cols[1].trim().to_string(),
                version: cols
                    .get(2)
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty()),
                comment: cols
                    .get(4)
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty()),
                source: AppSource::Flatpak,
                exec: Some(format!("flatpak run {id}")),
                path: None,
                categories: vec!["Flatpak".to_string()],
                is_system: false,
                origin,
                uninstall_command: Some(format!("flatpak uninstall -y {id}")),
            })
        })
        .collect()
}

pub fn is_low_level_system_package(name: &str, section: &str) -> bool {
    let n = name.to_ascii_lowercase();
    let s = section.to_ascii_lowercase();
    if n.starts_with("lib")
        || n.starts_with("kernel")
        || n.starts_with("linux-")
        || n.starts_with("python3-")
        || n.starts_with("python-")
        || n.starts_with("perl-")
        || n.starts_with("ruby-")
        || n.starts_with("fonts-")
        || n.starts_with("xorg-")
        || n.starts_with("glibc")
        || n.starts_with("gcc-")
        || n.starts_with("gstreamer")
        || n.ends_with("-libs")
        || n.ends_with("-devel")
        || n.ends_with("-dev")
        || n.ends_with("-common")
        || n.ends_with("-data")
        || n.ends_with("-doc")
        || n.ends_with("-docs")
        || n.ends_with("-lang")
        || n.ends_with("-langpack")
        || n.ends_with("-filesystem")
    {
        return true;
    }
    s.contains("libs")
        || s.contains("system environment/libraries")
        || s.contains("development/libraries")
        || s.contains("localization")
        || s.contains("kernel")
}

#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
fn scan_deb_packages(include_system: bool) -> Vec<LinuxAppInfo> {
    let Ok(out) = Command::new("dpkg-query")
        .args(["-W", "-f=${Package}\t${Version}\t${Section}\t${binary:Summary}\n"])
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
            let pkg = cols.first()?.trim();
            if pkg.is_empty() {
                return None;
            }
            let version = cols.get(1).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            let section = cols.get(2).map(|s| s.trim()).unwrap_or("");
            let summary = cols.get(3).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            let is_sys = is_low_level_system_package(pkg, section);
            if !include_system && is_sys {
                return None;
            }
            Some(LinuxAppInfo {
                id: pkg.to_string(),
                name: pkg.to_string(),
                comment: summary,
                source: AppSource::Deb,
                exec: None,
                path: None,
                version,
                categories: if section.is_empty() {
                    vec!["DEB".to_string()]
                } else {
                    vec![section.to_string()]
                },
                is_system: is_sys,
                origin: Some("dpkg".to_string()),
                uninstall_command: Some(format!("pkexec apt-get remove -y {pkg}")),
            })
        })
        .collect()
}

#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
fn scan_rpm_packages(include_system: bool) -> Vec<LinuxAppInfo> {
    let Ok(out) = Command::new("rpm")
        .args(["-qa", "--qf", "%{NAME}\t%{VERSION}-%{RELEASE}\t%{GROUP}\t%{SUMMARY}\n"])
        .output()
    else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    let mut seen = std::collections::HashSet::new();
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| {
            let cols: Vec<&str> = line.split('\t').collect();
            let pkg = cols.first()?.trim();
            if pkg.is_empty() || !seen.insert(pkg.to_string()) {
                return None;
            }
            let version = cols.get(1).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            let group = cols.get(2).map(|s| s.trim()).unwrap_or("");
            let summary = cols.get(3).map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
            let is_sys = is_low_level_system_package(pkg, group);
            if !include_system && is_sys {
                return None;
            }
            Some(LinuxAppInfo {
                id: pkg.to_string(),
                name: pkg.to_string(),
                comment: summary,
                source: AppSource::Rpm,
                exec: None,
                path: None,
                version,
                categories: if group.is_empty() || group == "Unspecified" {
                    vec!["RPM".to_string()]
                } else {
                    vec![group.to_string()]
                },
                is_system: is_sys,
                origin: Some("rpm".to_string()),
                uninstall_command: Some(format!("pkexec dnf remove -y {pkg}")),
            })
        })
        .collect()
}

#[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
fn scan_appimages() -> Vec<LinuxAppInfo> {
    let mut results = Vec::new();
    let home = crate::platform::app_home_dir();
    for sub in ["Applications", "Downloads"] {
        let dir = home.join(sub);
        let Ok(rd) = fs::read_dir(dir) else { continue };
        for entry in rd.flatten() {
            let p = entry.path();
            let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            if name.to_lowercase().ends_with(".appimage") {
                let path_str = p.to_string_lossy().to_string();
                results.push(LinuxAppInfo {
                    id: path_str.clone(),
                    name: name
                        .strip_suffix(".AppImage")
                        .or_else(|| name.strip_suffix(".appimage"))
                        .unwrap_or(&name)
                        .to_string(),
                    comment: Some("Portable AppImage".to_string()),
                    source: AppSource::AppImage,
                    exec: Some(path_str.clone()),
                    path: Some(path_str),
                    version: None,
                    categories: vec!["AppImage".to_string()],
                    is_system: false,
                    origin: Some("local".to_string()),
                    uninstall_command: None,
                });
            }
        }
    }
    results
}

#[cfg(target_os = "windows")]
fn scan_windows_apps(include_system: bool) -> Vec<LinuxAppInfo> {
    let script = r#"
$ErrorActionPreference = 'SilentlyContinue'
$paths = @(
  'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
)
$items = Get-ItemProperty $paths | Where-Object { $_.DisplayName -and $_.DisplayName.Trim() -ne '' } | ForEach-Object {
  [PSCustomObject]@{
    id = $_.PSChildName
    name = $_.DisplayName.Trim()
    version = if ($_.DisplayVersion) { [string]$_.DisplayVersion } else { $null }
    publisher = if ($_.Publisher) { [string]$_.Publisher } else { $null }
    installLocation = if ($_.InstallLocation) { [string]$_.InstallLocation } else { $null }
    displayIcon = if ($_.DisplayIcon) { [string]$_.DisplayIcon } else { $null }
    uninstallString = if ($_.UninstallString) { [string]$_.UninstallString } else { $null }
    systemComponent = ($_.SystemComponent -eq 1)
  }
}
$items | ConvertTo-Json -Compress
"#;
    let Ok(out) = Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .output()
    else {
        return Vec::new();
    };
    if !out.status.success() {
        return Vec::new();
    }
    let raw = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if raw.is_empty() {
        return Vec::new();
    }
    let parsed: Vec<serde_json::Value> = match serde_json::from_str::<serde_json::Value>(&raw) {
        Ok(serde_json::Value::Array(arr)) => arr,
        Ok(obj @ serde_json::Value::Object(_)) => vec![obj],
        _ => return Vec::new(),
    };

    let mut seen = std::collections::HashSet::new();
    let mut results = Vec::new();
    for item in parsed {
        let name = item
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if name.is_empty() || !seen.insert(name.to_lowercase()) {
            continue;
        }
        let is_system = item
            .get("systemComponent")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if !include_system && is_system {
            continue;
        }
        let id = item
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or(&name)
            .to_string();
        let version = item
            .get("version")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);
        let publisher = item
            .get("publisher")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);
        let install_loc = item
            .get("installLocation")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);
        let display_icon_exe = item
            .get("displayIcon")
            .and_then(|v| v.as_str())
            .map(|s| s.split(',').next().unwrap_or("").trim().trim_matches('"'))
            .filter(|s| s.to_lowercase().ends_with(".exe"))
            .map(ToString::to_string);
        let uninstall_command = item
            .get("uninstallString")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string);

        let is_msi = uninstall_command
            .as_deref()
            .map(|u| u.to_ascii_lowercase().contains("msiexec"))
            .unwrap_or(false);

        results.push(LinuxAppInfo {
            id,
            name,
            comment: publisher.clone(),
            source: if is_msi {
                AppSource::WindowsMsi
            } else {
                AppSource::WindowsExe
            },
            exec: display_icon_exe.clone(),
            path: install_loc.or(display_icon_exe),
            version,
            categories: vec![if is_msi { "MSI" } else { "EXE" }.to_string()],
            is_system,
            origin: publisher,
            uninstall_command,
        });
    }
    results
}

pub fn list_linux_apps(include_system: bool) -> Vec<LinuxAppInfo> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = include_system;
        Vec::new()
    }
    #[cfg(target_os = "windows")]
    {
        let mut apps = scan_windows_apps(include_system);
        apps.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        apps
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
        apps.extend(scan_deb_packages(include_system));
        apps.extend(scan_rpm_packages(include_system));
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
        AppSource::WindowsExe | AppSource::WindowsMsi => {
            #[cfg(target_os = "windows")]
            {
                if let Some(exe) = app.exec.as_deref().filter(|s| !s.is_empty()) {
                    Command::new(exe)
                        .spawn()
                        .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                    return Ok(());
                }
                if let Some(loc) = app.path.as_deref().filter(|s| !s.is_empty()) {
                    Command::new("cmd")
                        .args(["/C", "start", "", loc])
                        .spawn()
                        .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                    return Ok(());
                }
            }
            Err(XolenError::InvalidArgument(
                "No launchable executable found for this Windows app".to_string(),
            ))
        }
        AppSource::Deb | AppSource::Rpm | AppSource::SystemPackage => Err(
            XolenError::InvalidArgument("Package entries cannot be launched directly".to_string()),
        ),
        AppSource::AndroidApk => Err(XolenError::InvalidArgument(
            "Android apps are launched through the native Android bridge".to_string(),
        )),
    }
}

fn validate_pkg_id(id: &str) -> XolenResult<&str> {
    let trimmed = id.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('-')
        || trimmed.chars().any(|c| c.is_whitespace() || c == ';' || c == '&' || c == '|' || c == '`')
    {
        return Err(XolenError::InvalidArgument(format!(
            "Invalid package identifier: {id}"
        )));
    }
    Ok(trimmed)
}

pub fn uninstall_app(app: &LinuxAppInfo) -> XolenResult<()> {
    match app.source {
        AppSource::Flatpak => {
            let pkg = validate_pkg_id(&app.id)?;
            let out = Command::new("flatpak")
                .args(["uninstall", "-y", pkg])
                .output()
                .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
            if !out.status.success() {
                return Err(XolenError::CommandFailed(
                    String::from_utf8_lossy(&out.stderr).trim().to_string(),
                ));
            }
            Ok(())
        }
        AppSource::AppImage => {
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                let p = app
                    .path
                    .as_deref()
                    .ok_or_else(|| XolenError::InvalidArgument("Missing AppImage path".to_string()))?;
                trash::delete(p).map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                Ok(())
            }
            #[cfg(any(target_os = "android", target_os = "ios"))]
            {
                Err(XolenError::InvalidArgument(
                    "AppImage is not supported on mobile".to_string(),
                ))
            }
        }
        AppSource::Deb => {
            #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
            {
                let pkg = validate_pkg_id(&app.id)?;
                let out = Command::new("pkexec")
                    .args(["apt-get", "remove", "-y", pkg])
                    .output()
                    .or_else(|_| Command::new("pkexec").args(["dpkg", "-r", pkg]).output())
                    .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                if !out.status.success() {
                    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    return Err(XolenError::CommandFailed(if err.is_empty() {
                        format!("Failed to remove .deb package {pkg}")
                    } else {
                        err
                    }));
                }
                Ok(())
            }
            #[cfg(any(target_os = "android", target_os = "ios", target_os = "windows"))]
            {
                Err(XolenError::InvalidArgument(
                    ".deb packages are only supported on Linux".to_string(),
                ))
            }
        }
        AppSource::Rpm => {
            #[cfg(all(not(target_os = "android"), not(target_os = "ios"), not(target_os = "windows")))]
            {
                let pkg = validate_pkg_id(&app.id)?;
                let out = Command::new("pkexec")
                    .args(["dnf", "remove", "-y", pkg])
                    .output()
                    .or_else(|_| Command::new("pkexec").args(["rpm", "-e", pkg]).output())
                    .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                if !out.status.success() {
                    let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
                    return Err(XolenError::CommandFailed(if err.is_empty() {
                        format!("Failed to remove .rpm package {pkg}")
                    } else {
                        err
                    }));
                }
                Ok(())
            }
            #[cfg(any(target_os = "android", target_os = "ios", target_os = "windows"))]
            {
                Err(XolenError::InvalidArgument(
                    ".rpm packages are only supported on Linux".to_string(),
                ))
            }
        }
        AppSource::WindowsExe | AppSource::WindowsMsi => {
            #[cfg(target_os = "windows")]
            {
                let cmd_str = app.uninstall_command.as_deref().ok_or_else(|| {
                    XolenError::InvalidArgument(
                        "No uninstall command registered for this Windows app".to_string(),
                    )
                })?;
                Command::new("cmd")
                    .args(["/C", cmd_str])
                    .spawn()
                    .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                Ok(())
            }
            #[cfg(not(target_os = "windows"))]
            {
                Err(XolenError::InvalidArgument(
                    "Windows uninstaller is only supported on Windows".to_string(),
                ))
            }
        }
        AppSource::Desktop | AppSource::SystemPackage | AppSource::AndroidApk => Err(
            XolenError::InvalidArgument(
                "This app entry cannot be uninstalled via the desktop backend".to_string(),
            ),
        ),
    }
}
