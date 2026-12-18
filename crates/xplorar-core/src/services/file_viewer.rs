use std::fs;
use std::path::Path;

use base64::Engine;
use serde::{Deserialize, Serialize};

use crate::error::{XplorarError, XplorarResult};
use crate::vfs::VfsRouter;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TextFileContent {
    pub content: String,
    pub total_size: u64,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HexChunk {
    pub offset: u64,
    pub total_size: u64,
    pub bytes: Vec<u8>,
}

pub async fn read_text_file(
    vfs: &VfsRouter,
    uri: &str,
    max_bytes: usize,
) -> XplorarResult<TextFileContent> {
    let stat = vfs.stat(uri).await?;
    let limit = max_bytes.min(5 * 1024 * 1024);
    let bytes = vfs.read_range(uri, 0, limit).await?;
    let truncated = stat.size > bytes.len() as u64;
    let content = String::from_utf8_lossy(&bytes).to_string();
    Ok(TextFileContent {
        content,
        total_size: stat.size,
        truncated,
    })
}

pub fn write_text_file(path: &Path, content: &str) -> XplorarResult<()> {
    fs::write(path, content)?;
    Ok(())
}

pub async fn read_hex_chunk(
    vfs: &VfsRouter,
    uri: &str,
    offset: u64,
    length: usize,
) -> XplorarResult<HexChunk> {
    let stat = vfs.stat(uri).await?;
    let safe_len = length.min(256 * 1024);
    let bytes = vfs.read_range(uri, offset, safe_len).await?;
    Ok(HexChunk {
        offset,
        total_size: stat.size,
        bytes,
    })
}

pub async fn read_file_base64(
    vfs: &VfsRouter,
    uri: &str,
    max_bytes: usize,
) -> XplorarResult<String> {
    let stat = vfs.stat(uri).await?;
    if stat.size as usize > max_bytes {
        return Err(XplorarError::InvalidArgument(format!(
            "File too large for inline viewer ({} bytes > limit {} bytes)",
            stat.size, max_bytes
        )));
    }
    let bytes = vfs.read_range(uri, 0, stat.size as usize).await?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// Converts an `.srt` subtitle file to WebVTT format (or returns `.vtt` directly)
pub fn load_subtitle_as_vtt(path: &Path) -> XplorarResult<String> {
    let raw = fs::read_to_string(path)?;
    let trimmed = raw.trim_start_matches('\u{feff}');
    if trimmed.starts_with("WEBVTT") {
        return Ok(trimmed.to_string());
    }
    Ok(srt_to_vtt(trimmed))
}

pub fn srt_to_vtt(srt: &str) -> String {
    let mut out = String::from("WEBVTT\n\n");
    for line in srt.replace("\r\n", "\n").lines() {
        if line.contains("-->") {
            out.push_str(&line.replace(',', "."));
            out.push('\n');
        } else {
            out.push_str(line);
            out.push('\n');
        }
    }
    out
}
