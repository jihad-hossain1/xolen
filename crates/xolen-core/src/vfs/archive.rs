use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File};
use std::io::{self, Read};
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
use std::process::Command;

use async_trait::async_trait;
use flate2::read::GzDecoder;
use serde::{Deserialize, Serialize};
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{AesMode, CompressionMethod, ZipArchive, ZipWriter};

use crate::error::{XolenError, XolenResult};
use crate::vfs::local::sort_entries;
use crate::vfs::{EntryKind, ListOptions, VfsCapabilities, VfsEntry, VfsProvider, VfsUri};

pub struct ArchiveVfsProvider;

impl ArchiveVfsProvider {
    pub fn new() -> Self {
        Self
    }
}

impl Default for ArchiveVfsProvider {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ArchiveFormat {
    Zip,
    Tar,
    TarGz,
    SevenZ,
    Rar,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ArchiveToolStatus {
    pub rar_available: bool,
    pub unrar_available: bool,
    pub sevenz_available: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct ArchiveCreateOptions {
    pub format: String,
    pub compression_level: String,
    pub password: Option<String>,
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
fn cli_exists(program: &str) -> bool {
    new_cli_command(program)
        .arg("--help")
        .output()
        .is_ok()
}

pub fn detect_archive_tools() -> ArchiveToolStatus {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        ArchiveToolStatus {
            rar_available: false,
            unrar_available: false,
            sevenz_available: false,
        }
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        ArchiveToolStatus {
            rar_available: cli_exists("rar"),
            unrar_available: cli_exists("unrar"),
            sevenz_available: cli_exists("7z") || cli_exists("7zz"),
        }
    }
}

pub fn detect_archive_format(path: &Path) -> Option<ArchiveFormat> {
    let lower = path.to_string_lossy().to_lowercase();
    if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
        Some(ArchiveFormat::TarGz)
    } else if lower.ends_with(".tar") {
        Some(ArchiveFormat::Tar)
    } else if lower.ends_with(".7z") {
        Some(ArchiveFormat::SevenZ)
    } else if lower.ends_with(".rar") {
        Some(ArchiveFormat::Rar)
    } else if lower.ends_with(".zip")
        || lower.ends_with(".apk")
        || lower.ends_with(".jar")
        || lower.ends_with(".epub")
    {
        Some(ArchiveFormat::Zip)
    } else {
        None
    }
}

/// Splits `archive:///path/to/file.zip!inner/dir` into (`PathBuf("/path/to/file.zip")`, `"inner/dir"`).
pub fn parse_archive_uri_path(raw_path: &str) -> XolenResult<(PathBuf, String)> {
    if let Some((archive_part, inner)) = raw_path.split_once('!') {
        let normalized_inner = inner.trim_matches('/').to_string();
        Ok((PathBuf::from(archive_part), normalized_inner))
    } else {
        Ok((PathBuf::from(raw_path), String::new()))
    }
}

#[derive(Debug, Clone)]
struct RawArchiveItem {
    full_path: String,
    size: u64,
    is_dir: bool,
}

fn read_archive_index(archive_path: &Path) -> XolenResult<Vec<RawArchiveItem>> {
    let fmt = detect_archive_format(archive_path)
        .ok_or_else(|| XolenError::InvalidArgument(format!("Unsupported archive: {}", archive_path.display())))?;

    match fmt {
        ArchiveFormat::Zip => {
            let file = File::open(archive_path)?;
            let mut archive = ZipArchive::new(file)
                .map_err(|e| XolenError::CommandFailed(format!("Invalid ZIP: {e}")))?;
            let mut items = Vec::with_capacity(archive.len());
            for i in 0..archive.len() {
                if let Ok(entry) = archive.by_index_raw(i) {
                    let clean = entry.name().trim_matches('/').to_string();
                    if clean.is_empty() {
                        continue;
                    }
                    items.push(RawArchiveItem {
                        full_path: clean,
                        size: entry.size(),
                        is_dir: entry.is_dir(),
                    });
                }
            }
            Ok(items)
        }
        ArchiveFormat::Tar => {
            let file = File::open(archive_path)?;
            let mut archive = tar::Archive::new(file);
            collect_tar_items(&mut archive)
        }
        ArchiveFormat::TarGz => {
            let file = File::open(archive_path)?;
            let dec = GzDecoder::new(file);
            let mut archive = tar::Archive::new(dec);
            collect_tar_items(&mut archive)
        }
        ArchiveFormat::SevenZ => {
            let file = File::open(archive_path)?;
            let len = file.metadata()?.len();
            let reader = sevenz_rust::SevenZReader::new(file, len, sevenz_rust::Password::empty())
                .map_err(|e| XolenError::CommandFailed(format!("Invalid 7z: {e}")))?;
            let items = reader
                .archive()
                .files
                .iter()
                .filter_map(|f| {
                    let clean = f.name().trim_matches('/').to_string();
                    if clean.is_empty() {
                        None
                    } else {
                        Some(RawArchiveItem {
                            full_path: clean,
                            size: f.size(),
                            is_dir: f.is_directory(),
                        })
                    }
                })
                .collect();
            Ok(items)
        }
        ArchiveFormat::Rar => {
            #[cfg(any(target_os = "android", target_os = "ios"))]
            {
                let _ = archive_path;
                Err(XolenError::InvalidArgument(
                    "RAR browsing requires unrar/7z CLI (unavailable on Android)".to_string(),
                ))
            }
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                let out = new_cli_command("unrar")
                    .args(["vb", "-p-"])
                    .arg(archive_path)
                    .output();
                if let Ok(res) = out {
                    if res.status.success() {
                        let items = String::from_utf8_lossy(&res.stdout)
                            .lines()
                            .map(|l| l.trim().replace('\\', "/").trim_matches('/').to_string())
                            .filter(|l| !l.is_empty())
                            .map(|full_path| RawArchiveItem {
                                is_dir: false,
                                size: 0,
                                full_path,
                            })
                            .collect();
                        return Ok(items);
                    }
                }
                Err(XolenError::CommandFailed(
                    "Cannot list RAR archive. Install 'unrar' to browse RAR files.".to_string(),
                ))
            }
        }
    }
}

fn collect_tar_items<R: Read>(archive: &mut tar::Archive<R>) -> XolenResult<Vec<RawArchiveItem>> {
    let mut items = Vec::new();
    for entry_res in archive.entries()? {
        let Ok(entry) = entry_res else { continue };
        let Ok(path) = entry.path() else { continue };
        let clean = path.to_string_lossy().trim_matches('/').to_string();
        if clean.is_empty() {
            continue;
        }
        items.push(RawArchiveItem {
            full_path: clean,
            size: entry.size(),
            is_dir: entry.header().entry_type().is_dir(),
        });
    }
    Ok(items)
}

fn build_dir_entries(
    archive_path: &Path,
    inner_prefix: &str,
    items: &[RawArchiveItem],
    opts: &ListOptions,
) -> Vec<VfsEntry> {
    let prefix_with_slash = if inner_prefix.is_empty() {
        String::new()
    } else {
        format!("{inner_prefix}/")
    };

    let mut children: BTreeMap<String, (bool, u64)> = BTreeMap::new();

    for item in items {
        let rel = if prefix_with_slash.is_empty() {
            item.full_path.as_str()
        } else if let Some(stripped) = item.full_path.strip_prefix(&prefix_with_slash) {
            stripped
        } else {
            continue;
        };

        if rel.is_empty() {
            continue;
        }

        if let Some((first_seg, _rest)) = rel.split_once('/') {
            children.entry(first_seg.to_string()).or_insert((true, 0));
        } else {
            children
                .entry(rel.to_string())
                .and_modify(|e| {
                    if item.is_dir {
                        e.0 = true;
                    } else {
                        e.1 = item.size;
                    }
                })
                .or_insert((item.is_dir, item.size));
        }
    }

    let archive_str = archive_path.to_string_lossy();
    let mut result: Vec<VfsEntry> = children
        .into_iter()
        .filter(|(name, _)| opts.show_hidden || !name.starts_with('.'))
        .map(|(name, (is_dir, size))| {
            let full_inner = if inner_prefix.is_empty() {
                name.clone()
            } else {
                format!("{inner_prefix}/{name}")
            };
            let virtual_path = format!("{archive_str}!{full_inner}");
            let ext = if is_dir {
                None
            } else {
                Path::new(&name)
                    .extension()
                    .map(|e| e.to_string_lossy().to_lowercase())
            };
            VfsEntry {
                uri: format!("archive://{virtual_path}"),
                path: virtual_path,
                name: name.clone(),
                kind: if is_dir {
                    EntryKind::Directory
                } else {
                    EntryKind::File
                },
                size: if is_dir { 0 } else { size },
                modified_ms: None,
                is_hidden: name.starts_with('.'),
                is_readonly: detect_archive_format(archive_path) != Some(ArchiveFormat::Zip),
                is_symlink: false,
                symlink_target: None,
                permissions_octal: None,
                extension: ext,
                has_children_hint: is_dir,
            }
        })
        .collect();

    sort_entries(&mut result, opts);
    result
}

pub fn read_archive_entry_bytes(archive_path: &Path, inner_path: &str) -> XolenResult<Vec<u8>> {
    let fmt = detect_archive_format(archive_path)
        .ok_or_else(|| XolenError::InvalidArgument("Unsupported archive format".to_string()))?;

    match fmt {
        ArchiveFormat::Zip => {
            let file = File::open(archive_path)?;
            let mut archive = ZipArchive::new(file)
                .map_err(|e| XolenError::CommandFailed(format!("Invalid ZIP: {e}")))?;
            let mut entry = archive
                .by_name(inner_path)
                .map_err(|_| XolenError::NotFound(inner_path.to_string()))?;
            let mut buf = Vec::with_capacity(entry.size() as usize);
            entry.read_to_end(&mut buf)?;
            Ok(buf)
        }
        ArchiveFormat::Tar => {
            let file = File::open(archive_path)?;
            let mut archive = tar::Archive::new(file);
            read_tar_entry(&mut archive, inner_path)
        }
        ArchiveFormat::TarGz => {
            let file = File::open(archive_path)?;
            let dec = GzDecoder::new(file);
            let mut archive = tar::Archive::new(dec);
            read_tar_entry(&mut archive, inner_path)
        }
        ArchiveFormat::SevenZ => {
            let mut found: Option<Vec<u8>> = None;
            sevenz_rust::decompress_file_with_extract_fn(
                archive_path,
                std::env::temp_dir(),
                |entry, reader, _dest| {
                    let clean = entry.name().trim_matches('/');
                    if clean == inner_path {
                        let mut buf = Vec::new();
                        reader.read_to_end(&mut buf)?;
                        found = Some(buf);
                    }
                    Ok(true)
                },
            )
            .map_err(|e| XolenError::CommandFailed(format!("7z read failed: {e}")))?;
            found.ok_or_else(|| XolenError::NotFound(inner_path.to_string()))
        }
        ArchiveFormat::Rar => Err(XolenError::InvalidArgument(
            "Direct preview inside RAR is not supported. Extract the archive first.".to_string(),
        )),
    }
}

fn read_tar_entry<R: Read>(archive: &mut tar::Archive<R>, target: &str) -> XolenResult<Vec<u8>> {
    for entry_res in archive.entries()? {
        let mut entry = entry_res?;
        let path = entry.path()?.to_string_lossy().trim_matches('/').to_string();
        if path == target {
            let mut buf = Vec::new();
            entry.read_to_end(&mut buf)?;
            return Ok(buf);
        }
    }
    Err(XolenError::NotFound(target.to_string()))
}

pub fn create_zip_archive(sources: &[String], output_zip: &Path) -> XolenResult<usize> {
    create_zip_archive_with_options(
        sources,
        output_zip,
        &ArchiveCreateOptions {
            format: "zip".to_string(),
            compression_level: "normal".to_string(),
            password: None,
        },
    )
}

pub fn create_archive(
    sources: &[String],
    output_path: &Path,
    opts: &ArchiveCreateOptions,
) -> XolenResult<usize> {
    if opts.format.eq_ignore_ascii_case("rar") {
        create_rar_archive(sources, output_path, opts)
    } else {
        create_zip_archive_with_options(sources, output_path, opts)
    }
}

pub fn create_zip_archive_with_options(
    sources: &[String],
    output_zip: &Path,
    opts: &ArchiveCreateOptions,
) -> XolenResult<usize> {
    if let Some(parent) = output_zip.parent() {
        fs::create_dir_all(parent)?;
    }
    let out_file = File::create(output_zip)?;
    let mut writer = ZipWriter::new(out_file);
    let mut options = match opts.compression_level.to_lowercase().as_str() {
        "store" => SimpleFileOptions::default().compression_method(CompressionMethod::Stored),
        "fast" => SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .compression_level(Some(1)),
        "best" => SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .compression_level(Some(9)),
        _ => SimpleFileOptions::default()
            .compression_method(CompressionMethod::Deflated)
            .compression_level(Some(6)),
    };
    if let Some(pw) = opts.password.as_deref().filter(|p| !p.is_empty()) {
        options = options.with_aes_encryption(AesMode::Aes256, pw);
    }
    let mut count = 0usize;

    for raw in sources {
        let src = Path::new(raw);
        let base_parent = src.parent().unwrap_or_else(|| Path::new("/"));

        if src.is_dir() {
            for dent in WalkDir::new(src).into_iter().flatten() {
                let p = dent.path();
                let rel = p
                    .strip_prefix(base_parent)
                    .unwrap_or(p)
                    .to_string_lossy()
                    .replace('\\', "/");
                if rel.is_empty() {
                    continue;
                }
                if dent.file_type().is_dir() {
                    writer
                        .add_directory(format!("{rel}/"), options)
                        .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                } else if dent.file_type().is_file() {
                    writer
                        .start_file(&rel, options)
                        .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                    let mut f = File::open(p)?;
                    io::copy(&mut f, &mut writer)?;
                    count += 1;
                }
            }
        } else if src.is_file() {
            let name = src
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "file".to_string());
            writer
                .start_file(&name, options)
                .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
            let mut f = File::open(src)?;
            io::copy(&mut f, &mut writer)?;
            count += 1;
        }
    }

    writer
        .finish()
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
    Ok(count)
}

pub fn create_rar_archive(
    sources: &[String],
    output_rar: &Path,
    opts: &ArchiveCreateOptions,
) -> XolenResult<usize> {
    #[cfg(any(target_os = "android", target_os = "ios"))]
    {
        let _ = (sources, output_rar, opts);
        Err(XolenError::InvalidArgument(
            "Creating RAR archives requires the 'rar' CLI (not available on Android).".to_string(),
        ))
    }
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if let Some(parent) = output_rar.parent() {
            fs::create_dir_all(parent)?;
        }
        let level_flag = match opts.compression_level.to_lowercase().as_str() {
            "store" => "-m0",
            "fast" => "-m1",
            "best" => "-m5",
            _ => "-m3",
        };
        let mut cmd = new_cli_command("rar");
        cmd.arg("a").arg("-r").arg("-ep1").arg(level_flag);
        if let Some(pw) = opts.password.as_deref().filter(|p| !p.is_empty()) {
            cmd.arg(format!("-hp{pw}"));
        }
        cmd.arg(output_rar);
        for s in sources {
            cmd.arg(s);
        }
        let out = cmd.output().map_err(|e| {
            XolenError::CommandFailed(format!(
                "Failed to launch 'rar' CLI ({e}). Install RAR or switch format to ZIP."
            ))
        })?;
        if !out.status.success() {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            return Err(XolenError::CommandFailed(if stderr.is_empty() {
                "rar command failed".to_string()
            } else {
                stderr
            }));
        }
        Ok(sources.len())
    }
}

pub fn extract_archive(
    archive_path: &Path,
    internal_prefix: Option<&str>,
    dest_dir: &Path,
) -> XolenResult<usize> {
    extract_archive_with_password(archive_path, internal_prefix, dest_dir, None)
}

pub fn extract_archive_with_password(
    archive_path: &Path,
    internal_prefix: Option<&str>,
    dest_dir: &Path,
    password: Option<&str>,
) -> XolenResult<usize> {
    fs::create_dir_all(dest_dir)?;
    let fmt = detect_archive_format(archive_path)
        .ok_or_else(|| XolenError::InvalidArgument("Unsupported archive format".to_string()))?;

    let prefix = internal_prefix
        .map(|s| s.trim_matches('/').to_string())
        .filter(|s| !s.is_empty());

    match fmt {
        ArchiveFormat::Zip => {
            let file = File::open(archive_path)?;
            let mut archive = ZipArchive::new(file)
                .map_err(|e| XolenError::CommandFailed(format!("Invalid ZIP: {e}")))?;
            let pw = password.filter(|p| !p.is_empty());
            let mut extracted = 0usize;
            for i in 0..archive.len() {
                let mut entry = if let Some(secret) = pw {
                    archive
                        .by_index_decrypt(i, secret.as_bytes())
                        .map_err(|e| {
                            let msg = e.to_string();
                            let lower = msg.to_lowercase();
                            if lower.contains("password")
                                || lower.contains("decrypt")
                                || lower.contains("encrypted")
                            {
                                XolenError::CommandFailed(format!("PASSWORD_REQUIRED: {msg}"))
                            } else {
                                XolenError::CommandFailed(msg)
                            }
                        })?
                } else {
                    archive.by_index(i).map_err(|e| {
                        let msg = e.to_string();
                        let lower = msg.to_lowercase();
                        if lower.contains("password")
                            || lower.contains("decrypt")
                            || lower.contains("encrypted")
                        {
                            XolenError::CommandFailed(format!(
                                "PASSWORD_REQUIRED: This archive is password protected ({msg})"
                            ))
                        } else {
                            XolenError::CommandFailed(msg)
                        }
                    })?
                };
                let Some(enclosed) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
                    continue;
                };
                let rel_str = enclosed.to_string_lossy().trim_matches('/').to_string();
                let target_rel = if let Some(pref) = &prefix {
                    if rel_str == *pref {
                        PathBuf::from(enclosed.file_name().unwrap_or_default())
                    } else if let Some(rest) = rel_str.strip_prefix(&format!("{pref}/")) {
                        PathBuf::from(rest)
                    } else {
                        continue;
                    }
                } else {
                    enclosed
                };

                let out_path = dest_dir.join(target_rel);
                if entry.is_dir() {
                    fs::create_dir_all(&out_path)?;
                } else {
                    if let Some(p) = out_path.parent() {
                        fs::create_dir_all(p)?;
                    }
                    let mut out_file = File::create(&out_path)?;
                    io::copy(&mut entry, &mut out_file)?;
                    extracted += 1;
                }
            }
            Ok(extracted)
        }
        ArchiveFormat::Tar => {
            let file = File::open(archive_path)?;
            let mut archive = tar::Archive::new(file);
            archive.unpack(dest_dir)?;
            Ok(1)
        }
        ArchiveFormat::TarGz => {
            let file = File::open(archive_path)?;
            let dec = GzDecoder::new(file);
            let mut archive = tar::Archive::new(dec);
            archive.unpack(dest_dir)?;
            Ok(1)
        }
        ArchiveFormat::SevenZ => {
            if password.filter(|p| !p.is_empty()).is_some() {
                return Err(XolenError::CommandFailed(
                    "Password-protected 7z extraction requires the '7z' CLI or enabling sevenz-rust aes256 feature."
                        .to_string(),
                ));
            }
            sevenz_rust::decompress_file(archive_path, dest_dir)
                .map_err(|e| XolenError::CommandFailed(format!("7z extract failed: {e}")))?;
            Ok(1)
        }
        ArchiveFormat::Rar => {
            #[cfg(any(target_os = "android", target_os = "ios"))]
            {
                let _ = password;
                Err(XolenError::InvalidArgument(
                    "RAR extraction requires 'unrar' or '7z' CLI (not available on Android)."
                        .to_string(),
                ))
            }
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            {
                let pw_arg = match password.filter(|p| !p.is_empty()) {
                    Some(pw) => format!("-p{pw}"),
                    None => "-p-".to_string(),
                };
                let mut dest_arg = dest_dir.to_string_lossy().to_string();
                if !dest_arg.ends_with('/') && !dest_arg.ends_with('\\') {
                    dest_arg.push(std::path::MAIN_SEPARATOR);
                }

                let unrar_out = new_cli_command("unrar")
                    .arg("x")
                    .arg("-y")
                    .arg("-o+")
                    .arg(&pw_arg)
                    .arg(archive_path)
                    .arg(&dest_arg)
                    .output();

                if let Ok(res) = unrar_out {
                    if res.status.success() {
                        return Ok(1);
                    }
                    let combined = format!(
                        "{}\n{}",
                        String::from_utf8_lossy(&res.stderr).trim(),
                        String::from_utf8_lossy(&res.stdout).trim()
                    )
                    .trim()
                    .to_string();
                    let lower = combined.to_lowercase();
                    if res.status.code() == Some(11)
                        || lower.contains("password")
                        || lower.contains("encrypted")
                    {
                        return Err(XolenError::CommandFailed(format!(
                            "PASSWORD_REQUIRED: {combined}"
                        )));
                    }
                    return Err(XolenError::CommandFailed(if combined.is_empty() {
                        "unrar extraction failed".to_string()
                    } else {
                        combined
                    }));
                }

                // Fallback to 7z/7zz
                let sevenz_bin = if cli_exists("7z") { "7z" } else { "7zz" };
                let mut cmd = new_cli_command(sevenz_bin);
                cmd.arg("x").arg("-y");
                if let Some(pw) = password.filter(|p| !p.is_empty()) {
                    cmd.arg(format!("-p{pw}"));
                } else {
                    cmd.arg("-p");
                }
                cmd.arg(archive_path)
                    .arg(format!("-o{}", dest_dir.to_string_lossy()));
                let res = cmd.output().map_err(|_| {
                    XolenError::CommandFailed(
                        "Cannot extract RAR: neither 'unrar' nor '7z' CLI is installed. Install 'unrar' or 'p7zip-plugins' (Fedora) / 'p7zip-full' (Ubuntu)."
                            .to_string(),
                    )
                })?;
                if !res.status.success() {
                    let combined = format!(
                        "{}\n{}",
                        String::from_utf8_lossy(&res.stderr).trim(),
                        String::from_utf8_lossy(&res.stdout).trim()
                    )
                    .trim()
                    .to_string();
                    let lower = combined.to_lowercase();
                    if lower.contains("password")
                        || lower.contains("wrong")
                        || lower.contains("encrypted")
                    {
                        return Err(XolenError::CommandFailed(format!(
                            "PASSWORD_REQUIRED: {combined}"
                        )));
                    }
                    return Err(XolenError::CommandFailed(combined));
                }
                Ok(1)
            }
        }
    }
}

pub fn change_archive_password(
    archive_path: &Path,
    old_password: Option<&str>,
    new_password: Option<&str>,
) -> XolenResult<usize> {
    let fmt = detect_archive_format(archive_path)
        .ok_or_else(|| XolenError::InvalidArgument("Unsupported archive format".to_string()))?;

    let old_pw = old_password.filter(|p| !p.is_empty());
    let new_pw = new_password.filter(|p| !p.is_empty());

    match fmt {
        ArchiveFormat::Zip => {
            let tmp_path =
                archive_path.with_extension(format!("zip.pw.tmp.{}", uuid::Uuid::new_v4()));
            let result = (|| -> XolenResult<usize> {
                let in_file = File::open(archive_path)?;
                let mut archive = ZipArchive::new(in_file)
                    .map_err(|e| XolenError::CommandFailed(format!("Invalid ZIP: {e}")))?;

                let out_file = File::create(&tmp_path)?;
                let mut writer = ZipWriter::new(out_file);
                let mut base_opts = SimpleFileOptions::default()
                    .compression_method(CompressionMethod::Deflated);
                if let Some(secret) = new_pw {
                    base_opts = base_opts.with_aes_encryption(AesMode::Aes256, secret);
                }

                let mut count = 0usize;
                for i in 0..archive.len() {
                    let mut entry = if let Some(secret) = old_pw {
                        archive
                            .by_index_decrypt(i, secret.as_bytes())
                            .map_err(|e| {
                                let msg = e.to_string();
                                if msg.to_lowercase().contains("password") {
                                    XolenError::CommandFailed(format!(
                                        "PASSWORD_REQUIRED: {msg}"
                                    ))
                                } else {
                                    XolenError::CommandFailed(msg)
                                }
                            })?
                    } else {
                        archive.by_index(i).map_err(|e| {
                            let msg = e.to_string();
                            if msg.to_lowercase().contains("password") {
                                XolenError::CommandFailed(format!(
                                    "PASSWORD_REQUIRED: {msg}"
                                ))
                            } else {
                                XolenError::CommandFailed(msg)
                            }
                        })?
                    };

                    let name = entry.name().to_string();
                    if entry.is_dir() {
                        writer
                            .add_directory(&name, base_opts)
                            .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                    } else {
                        writer
                            .start_file(&name, base_opts)
                            .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                        io::copy(&mut entry, &mut writer)?;
                        count += 1;
                    }
                }

                writer
                    .finish()
                    .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
                Ok(count)
            })();

            match result {
                Ok(count) => {
                    fs::rename(&tmp_path, archive_path)?;
                    Ok(count)
                }
                Err(err) => {
                    let _ = fs::remove_file(&tmp_path);
                    Err(err)
                }
            }
        }
        ArchiveFormat::Rar => {
            let tmp_dir = std::env::temp_dir().join(format!("xolen-rar-pw-{}", uuid::Uuid::new_v4()));
            let tmp_rar = archive_path.with_extension(format!("rar.pw.tmp.{}", uuid::Uuid::new_v4()));
            let res = (|| -> XolenResult<usize> {
                fs::create_dir_all(&tmp_dir)?;
                extract_archive_with_password(archive_path, None, &tmp_dir, old_pw)?;
                let mut sources = Vec::new();
                for ent in fs::read_dir(&tmp_dir)?.flatten() {
                    sources.push(ent.path().to_string_lossy().to_string());
                }
                let opts = ArchiveCreateOptions {
                    format: "rar".to_string(),
                    compression_level: "normal".to_string(),
                    password: new_pw.map(|s| s.to_string()),
                };
                let count = create_rar_archive(&sources, &tmp_rar, &opts)?;
                Ok(count)
            })();
            let _ = fs::remove_dir_all(&tmp_dir);
            match res {
                Ok(count) => {
                    fs::rename(&tmp_rar, archive_path)?;
                    Ok(count)
                }
                Err(err) => {
                    let _ = fs::remove_file(&tmp_rar);
                    Err(err)
                }
            }
        }
        _ => Err(XolenError::InvalidArgument(
            "Changing password is supported for ZIP and RAR archives only.".to_string(),
        )),
    }
}

pub fn delete_from_zip(archive_path: &Path, internal_paths: &[String]) -> XolenResult<usize> {
    let remove_set: HashSet<String> = internal_paths
        .iter()
        .map(|s| s.trim_matches('/').to_string())
        .collect();

    let tmp_path = archive_path.with_extension(format!("zip.tmp.{}", uuid::Uuid::new_v4()));
    let mut removed = 0usize;

    {
        let src_file = File::open(archive_path)?;
        let mut src = ZipArchive::new(src_file)
            .map_err(|e| XolenError::CommandFailed(format!("Invalid ZIP: {e}")))?;

        let dst_file = File::create(&tmp_path)?;
        let mut dst = ZipWriter::new(dst_file);

        for i in 0..src.len() {
            let entry = src
                .by_index(i)
                .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
            let clean = entry.name().trim_matches('/').to_string();
            let should_remove = remove_set
                .iter()
                .any(|rem| clean == *rem || clean.starts_with(&format!("{rem}/")));
            if should_remove {
                removed += 1;
                continue;
            }
            dst.raw_copy_file(entry)
                .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
        }

        dst.finish()
            .map_err(|e| XolenError::CommandFailed(e.to_string()))?;
    }

    fs::rename(&tmp_path, archive_path)?;
    Ok(removed)
}

pub fn search_inside_archive(
    archive_path: &Path,
    needle_lower: &str,
) -> XolenResult<Vec<VfsEntry>> {
    let items = read_archive_index(archive_path)?;
    let archive_str = archive_path.to_string_lossy();
    let mut hits = Vec::new();
    for item in items {
        let name = item
            .full_path
            .rsplit('/')
            .next()
            .unwrap_or(&item.full_path)
            .to_string();
        if name.to_lowercase().contains(needle_lower) {
            let vpath = format!("{archive_str}!{}", item.full_path);
            hits.push(VfsEntry {
                uri: format!("archive://{vpath}"),
                path: vpath,
                name: name.clone(),
                kind: if item.is_dir {
                    EntryKind::Directory
                } else {
                    EntryKind::File
                },
                size: item.size,
                modified_ms: None,
                is_hidden: name.starts_with('.'),
                is_readonly: true,
                is_symlink: false,
                symlink_target: None,
                permissions_octal: None,
                extension: Path::new(&name)
                    .extension()
                    .map(|e| e.to_string_lossy().to_lowercase()),
                has_children_hint: item.is_dir,
            });
        }
    }
    Ok(hits)
}

#[async_trait]
impl VfsProvider for ArchiveVfsProvider {
    fn scheme(&self) -> &'static str {
        "archive"
    }

    fn capabilities(&self) -> VfsCapabilities {
        VfsCapabilities {
            read: true,
            write: true,
            rename: false,
            delete: true,
            trash: false,
            chmod: false,
        }
    }

    async fn list_dir(&self, uri: &VfsUri, opts: &ListOptions) -> XolenResult<Vec<VfsEntry>> {
        let (archive_path, inner_prefix) = parse_archive_uri_path(&uri.path)?;
        let opts = opts.clone();
        tokio::task::spawn_blocking(move || {
            let items = read_archive_index(&archive_path)?;
            Ok(build_dir_entries(&archive_path, &inner_prefix, &items, &opts))
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }

    async fn stat(&self, uri: &VfsUri) -> XolenResult<VfsEntry> {
        let (archive_path, inner_path) = parse_archive_uri_path(&uri.path)?;
        tokio::task::spawn_blocking(move || {
            let items = read_archive_index(&archive_path)?;
            let found = items
                .into_iter()
                .find(|i| i.full_path == inner_path)
                .ok_or_else(|| XolenError::NotFound(inner_path.clone()))?;
            let name = found
                .full_path
                .rsplit('/')
                .next()
                .unwrap_or(&found.full_path)
                .to_string();
            let vpath = format!("{}!{}", archive_path.to_string_lossy(), found.full_path);
            Ok(VfsEntry {
                uri: format!("archive://{vpath}"),
                path: vpath,
                name: name.clone(),
                kind: if found.is_dir {
                    EntryKind::Directory
                } else {
                    EntryKind::File
                },
                size: found.size,
                modified_ms: None,
                is_hidden: name.starts_with('.'),
                is_readonly: true,
                is_symlink: false,
                symlink_target: None,
                permissions_octal: None,
                extension: Path::new(&name)
                    .extension()
                    .map(|e| e.to_string_lossy().to_lowercase()),
                has_children_hint: found.is_dir,
            })
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }

    async fn read_range(&self, uri: &VfsUri, offset: u64, len: usize) -> XolenResult<Vec<u8>> {
        let (archive_path, inner_path) = parse_archive_uri_path(&uri.path)?;
        tokio::task::spawn_blocking(move || {
            let data = read_archive_entry_bytes(&archive_path, &inner_path)?;
            let start = (offset as usize).min(data.len());
            let end = start.saturating_add(len).min(data.len());
            Ok(data[start..end].to_vec())
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }

    async fn create_dir(&self, _uri: &VfsUri) -> XolenResult<()> {
        Err(XolenError::InvalidArgument(
            "Creating directories directly inside archives is not supported yet".to_string(),
        ))
    }

    async fn create_file(&self, _uri: &VfsUri) -> XolenResult<()> {
        Err(XolenError::InvalidArgument(
            "Creating files directly inside archives is not supported yet".to_string(),
        ))
    }

    async fn rename(&self, _from: &VfsUri, _to: &VfsUri) -> XolenResult<()> {
        Err(XolenError::InvalidArgument(
            "Renaming inside archives is not supported yet".to_string(),
        ))
    }

    async fn delete(&self, uri: &VfsUri, _permanent: bool) -> XolenResult<()> {
        let (archive_path, inner_path) = parse_archive_uri_path(&uri.path)?;
        tokio::task::spawn_blocking(move || {
            if detect_archive_format(&archive_path) != Some(ArchiveFormat::Zip) {
                return Err(XolenError::InvalidArgument(
                    "Deleting entries is only supported for ZIP archives".to_string(),
                ));
            }
            delete_from_zip(&archive_path, &[inner_path])?;
            Ok(())
        })
        .await
        .map_err(|e| XolenError::CommandFailed(e.to_string()))?
    }
}
