use serde::{Deserialize, Serialize};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::fs;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::Path;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::path::PathBuf;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::process::Command;

#[cfg(not(any(target_os = "android", target_os = "ios")))]
use rayon::prelude::*;

use crate::error::{XolenError, XolenResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CleanupCategory {
    Node,
    Rust,
    Android,
    Python,
    OtherDev,
    Cache,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CleanupItem {
    pub path: String,
    pub name: String,
    pub category: CleanupCategory,
    pub size: u64,
    pub safety: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContainerImageInfo {
    pub runtime: String,
    pub id: String,
    pub repository: String,
    pub tag: String,
    pub size_display: String,
    pub size_bytes: u64,
    pub created_since: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ContainerScanResult {
    pub docker_available: bool,
    pub podman_available: bool,
    pub images: Vec<ContainerImageInfo>,
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn new_cli_command(program: &str) -> Command {
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let mut cmd = Command::new(program);
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd
    }
    #[cfg(not(windows))]
    {
        Command::new(program)
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn dir_size_bytes(path: &Path) -> u64 {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return 0;
    };
    if meta.file_type().is_symlink() {
        return 0;
    }
    if !meta.is_dir() {
        return meta.len();
    }
    let Ok(rd) = fs::read_dir(path) else {
        return 0;
    };
    rd.flatten()
        .map(|entry| dir_size_bytes(&entry.path()))
        .sum()
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn has_sibling_with_ext(parent: &Path, exts: &[&str]) -> bool {
    let Ok(rd) = fs::read_dir(parent) else {
        return false;
    };
    for entry in rd.flatten() {
        if let Some(ext) = entry.path().extension().and_then(|e| e.to_str()) {
            let lower = ext.to_lowercase();
            if exts.iter().any(|x| *x == lower) {
                return true;
            }
        }
    }
    false
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn classify_dev_dir(path: &Path) -> Option<(CleanupCategory, &'static str, &'static str)> {
    let name = path.file_name()?.to_str()?;
    let parent = path.parent()?;

    match name {
        "node_modules" => Some((
            CleanupCategory::Node,
            "reinstallable",
            "Reinstallable via npm / pnpm / yarn install",
        )),
        ".next" | ".nuxt" | ".turbo" | ".parcel-cache" | ".vite" | ".astro" => Some((
            CleanupCategory::Node,
            "safe",
            "Frontend build cache — regenerated on next build",
        )),
        "target" => {
            if parent.join("Cargo.toml").exists() || path.join("CACHEDIR.TAG").exists() {
                Some((
                    CleanupCategory::Rust,
                    "safe",
                    "Rust build artifacts — rebuilt via cargo build",
                ))
            } else {
                None
            }
        }
        "build" => {
            if parent.join("build.gradle").exists()
                || parent.join("build.gradle.kts").exists()
                || parent.join("settings.gradle").exists()
                || parent.join("settings.gradle.kts").exists()
                || parent.join("AndroidManifest.xml").exists()
            {
                Some((
                    CleanupCategory::Android,
                    "safe",
                    "Android / Gradle build output — regenerated on build",
                ))
            } else {
                None
            }
        }
        ".gradle" => {
            if path.join("caches").is_dir() {
                Some((
                    CleanupCategory::Android,
                    "safe",
                    "Gradle cache — re-downloaded on next build",
                ))
            } else {
                None
            }
        }
        "__pycache__" | ".pytest_cache" | ".mypy_cache" | ".ruff_cache" => Some((
            CleanupCategory::Python,
            "safe",
            "Python bytecode/tool cache — regenerated automatically",
        )),
        ".venv" | "venv" => {
            if path.join("pyvenv.cfg").exists() {
                Some((
                    CleanupCategory::Python,
                    "reinstallable",
                    "Python virtualenv — recreate via python -m venv & pip install",
                ))
            } else {
                None
            }
        }
        "bin" | "obj" => {
            if has_sibling_with_ext(parent, &["csproj", "fsproj", "vbproj"]) {
                Some((
                    CleanupCategory::OtherDev,
                    "safe",
                    ".NET build output — rebuilt via dotnet build",
                ))
            } else {
                None
            }
        }
        ".dart_tool" => Some((
            CleanupCategory::Android,
            "safe",
            "Dart / Flutter tool cache — regenerated via flutter pub get",
        )),
        _ => None,
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn collect_dev_candidates(dir: &Path, depth: usize, max_depth: usize, out: &mut Vec<(PathBuf, CleanupCategory, &'static str, &'static str)>) {
    if depth > max_depth {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else {
        return;
    };
    for entry in rd.flatten() {
        let p = entry.path();
        let Ok(meta) = fs::symlink_metadata(&p) else {
            continue;
        };
        if meta.file_type().is_symlink() || !meta.is_dir() {
            continue;
        }
        if let Some((cat, safety, reason)) = classify_dev_dir(&p) {
            out.push((p, cat, safety, reason));
            // Do not recurse inside a matched cache/build folder (prevents double-counting)
            continue;
        }
        let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if matches!(name, ".git" | "proc" | "sys" | "dev" | "run" | "Windows" | "System32") {
            continue;
        }
        collect_dev_candidates(&p, depth + 1, max_depth, out);
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn known_cache_candidates() -> Vec<(PathBuf, CleanupCategory, &'static str, &'static str)> {
    let mut items = Vec::new();
    let home = crate::platform::app_home_dir();
    let cache = crate::platform::app_cache_dir();
    let data = crate::platform::app_data_dir();
    let cache_root = cache.parent().unwrap_or(&cache);
    let data_root = data.parent().unwrap_or(&data);

    let candidates: Vec<(PathBuf, CleanupCategory, &'static str, &'static str)> = vec![
        // JS / TS package manager caches (npm, bun, yarn, pnpm, deno)
        (home.join(".npm").join("_cacache"), CleanupCategory::Node, "safe", "npm download cache"),
        (home.join(".npm").join("_npx"), CleanupCategory::Node, "safe", "npm npx temporary package cache"),
        (cache_root.join("npm"), CleanupCategory::Node, "safe", "npm cache"),
        (cache_root.join("npm-cache"), CleanupCategory::Node, "safe", "npm cache"),
        (home.join(".bun").join("install").join("cache"), CleanupCategory::Node, "safe", "Bun package install cache"),
        (cache_root.join("bun"), CleanupCategory::Node, "safe", "Bun cache"),
        (home.join(".pnpm-store"), CleanupCategory::Node, "safe", "pnpm content-addressable store"),
        (cache_root.join("pnpm"), CleanupCategory::Node, "safe", "pnpm metadata cache"),
        (data_root.join("pnpm").join("store"), CleanupCategory::Node, "safe", "pnpm content-addressable store"),
        (home.join(".yarn").join("cache"), CleanupCategory::Node, "safe", "Yarn package cache"),
        (home.join(".yarn").join("berry").join("cache"), CleanupCategory::Node, "safe", "Yarn Berry package cache"),
        (cache_root.join("yarn"), CleanupCategory::Node, "safe", "Yarn cache"),
        (cache_root.join("deno"), CleanupCategory::Node, "safe", "Deno module cache"),
        (cache_root.join("ms-playwright"), CleanupCategory::Node, "reinstallable", "Playwright browser cache"),
        // Rust caches
        (home.join(".cargo").join("registry").join("cache"), CleanupCategory::Rust, "safe", "Cargo crate download cache"),
        (home.join(".cargo").join("registry").join("src"), CleanupCategory::Rust, "safe", "Cargo extracted crate sources"),
        (home.join(".cargo").join("git").join("db"), CleanupCategory::Rust, "safe", "Cargo git dependency cache"),
        // Android / Gradle / JVM caches
        (home.join(".gradle").join("caches"), CleanupCategory::Android, "safe", "Gradle dependency & build cache"),
        (home.join(".gradle").join("wrapper"), CleanupCategory::Android, "safe", "Gradle wrapper distributions cache"),
        (home.join(".android").join("build-cache"), CleanupCategory::Android, "safe", "Android build cache"),
        (home.join(".m2").join("repository"), CleanupCategory::OtherDev, "reinstallable", "Maven local repository cache"),
        (home.join("go").join("pkg").join("mod").join("cache"), CleanupCategory::OtherDev, "safe", "Go module download cache"),
        (cache_root.join("go-build"), CleanupCategory::OtherDev, "safe", "Go compiler build cache"),
        (cache_root.join("NuGet").join("v3-cache"), CleanupCategory::OtherDev, "safe", "NuGet HTTP cache"),
        // Python caches
        (cache_root.join("pip"), CleanupCategory::Python, "safe", "pip wheel & HTTP cache"),
        (cache_root.join("uv"), CleanupCategory::Python, "safe", "uv package & wheel cache"),
        // OS / Browser caches
        (cache_root.join("thumbnails"), CleanupCategory::Cache, "safe", "Desktop thumbnail cache"),
        (cache_root.join("fontconfig"), CleanupCategory::Cache, "safe", "Font cache"),
        (cache_root.join("mozilla"), CleanupCategory::Cache, "safe", "Firefox browser cache"),
        (cache_root.join("google-chrome"), CleanupCategory::Cache, "safe", "Chrome browser cache"),
        (cache_root.join("Chromium"), CleanupCategory::Cache, "safe", "Chromium browser cache"),
        (cache_root.join("CrashDumps"), CleanupCategory::Cache, "safe", "Application crash dumps"),
        (cache_root.join("Temp"), CleanupCategory::Cache, "safe", "User temporary files"),
    ];

    for (p, cat, safety, reason) in candidates {
        if p.exists() && p.is_dir() {
            items.push((p, cat, safety, reason));
        }
    }
    items
}

pub fn scan_dev_cleanup(root_path: &Path) -> XolenResult<Vec<CleanupItem>> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = root_path;
        Err(XolenError::InvalidArgument(
            "Dev & cache cleanup is only available on Linux and Windows desktop.".to_string(),
        ))
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let mut candidates = known_cache_candidates();
        if root_path.exists() && root_path.is_dir() {
            collect_dev_candidates(root_path, 0, 5, &mut candidates);
        }

        // Deduplicate by path string
        candidates.sort_by(|a, b| a.0.cmp(&b.0));
        candidates.dedup_by(|a, b| a.0 == b.0);

        let mut results: Vec<CleanupItem> = candidates
            .into_par_iter()
            .filter_map(|(path, category, safety, reason)| {
                let size = dir_size_bytes(&path);
                if size == 0 {
                    return None;
                }
                let name = path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_else(|| path.to_string_lossy().to_string());
                Some(CleanupItem {
                    path: path.to_string_lossy().to_string(),
                    name,
                    category,
                    size,
                    safety: safety.to_string(),
                    reason: reason.to_string(),
                })
            })
            .collect();

        results.sort_by(|a, b| b.size.cmp(&a.size));
        Ok(results)
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn parse_human_size_to_bytes(raw: &str) -> u64 {
    let s = raw.trim();
    if s.is_empty() {
        return 0;
    }
    let idx = s
        .find(|c: char| !c.is_ascii_digit() && c != '.')
        .unwrap_or(s.len());
    let num: f64 = s[..idx].trim().parse().unwrap_or(0.0);
    let unit = s[idx..].trim().to_uppercase();
    let mult = match unit.as_str() {
        "B" | "" => 1.0,
        "KB" | "K" => 1000.0,
        "KIB" => 1024.0,
        "MB" | "M" => 1000.0 * 1000.0,
        "MIB" => 1024.0 * 1024.0,
        "GB" | "G" => 1000.0 * 1000.0 * 1000.0,
        "GIB" => 1024.0 * 1024.0 * 1024.0,
        "TB" | "T" => 1000.0 * 1000.0 * 1000.0 * 1000.0,
        "TIB" => 1024.0 * 1024.0 * 1024.0 * 1024.0,
        _ => 1.0,
    };
    (num * mult) as u64
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
fn query_runtime_images(runtime: &str) -> (bool, Vec<ContainerImageInfo>) {
    let out = new_cli_command(runtime)
        .args([
            "images",
            "--format",
            "{{.ID}}\t{{.Repository}}\t{{.Tag}}\t{{.Size}}\t{{.CreatedSince}}",
        ])
        .output();

    let Ok(res) = out else {
        return (false, Vec::new());
    };
    if !res.status.success() {
        // CLI exists even if daemon isn't running or permission denied
        return (true, Vec::new());
    }

    let images = String::from_utf8_lossy(&res.stdout)
        .lines()
        .filter_map(|line| {
            let cols: Vec<&str> = line.split('\t').collect();
            if cols.len() < 4 {
                return None;
            }
            let size_display = cols[3].trim().to_string();
            Some(ContainerImageInfo {
                runtime: runtime.to_string(),
                id: cols[0].trim().to_string(),
                repository: cols[1].trim().to_string(),
                tag: cols[2].trim().to_string(),
                size_bytes: parse_human_size_to_bytes(&size_display),
                size_display,
                created_since: cols.get(4).map(|s| s.trim().to_string()).unwrap_or_default(),
            })
        })
        .collect();

    (true, images)
}

pub fn list_container_images() -> XolenResult<ContainerScanResult> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        Err(XolenError::InvalidArgument(
            "Docker and Podman inspection is only available on Linux and Windows desktop."
                .to_string(),
        ))
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        let (docker_available, mut images) = query_runtime_images("docker");
        let (podman_available, podman_images) = query_runtime_images("podman");
        images.extend(podman_images);
        images.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
        Ok(ContainerScanResult {
            docker_available,
            podman_available,
            images,
        })
    }
}

pub fn remove_container_image(runtime: &str, image_id: &str) -> XolenResult<String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (runtime, image_id);
        Err(XolenError::InvalidArgument(
            "Docker/Podman is not available on Android.".to_string(),
        ))
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if runtime != "docker" && runtime != "podman" {
            return Err(XolenError::InvalidArgument(format!(
                "Unsupported container runtime: {runtime}"
            )));
        }
        if image_id.trim().is_empty() || image_id.starts_with('-') {
            return Err(XolenError::InvalidArgument("Invalid image ID".to_string()));
        }
        let out = new_cli_command(runtime)
            .args(["rmi", image_id.trim()])
            .output()
            .map_err(|e| XolenError::CommandFailed(format!("Failed to invoke {runtime}: {e}")))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(XolenError::CommandFailed(if err.is_empty() {
                format!("{runtime} rmi failed")
            } else {
                err
            }));
        }
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }
}

pub fn prune_container_images(runtime: &str) -> XolenResult<String> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = runtime;
        Err(XolenError::InvalidArgument(
            "Docker/Podman is not available on Android.".to_string(),
        ))
    }

    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if runtime != "docker" && runtime != "podman" {
            return Err(XolenError::InvalidArgument(format!(
                "Unsupported container runtime: {runtime}"
            )));
        }
        let out = new_cli_command(runtime)
            .args(["image", "prune", "-f"])
            .output()
            .map_err(|e| XolenError::CommandFailed(format!("Failed to invoke {runtime}: {e}")))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(XolenError::CommandFailed(if err.is_empty() {
                format!("{runtime} image prune failed")
            } else {
                err
            }));
        }
        Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
    }
}
