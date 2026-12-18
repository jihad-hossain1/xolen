use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use base64::Engine;
use image::ImageFormat;

use crate::error::{XplorarError, XplorarResult};

fn cache_dir() -> PathBuf {
    dirs::cache_dir()
        .unwrap_or_else(|| PathBuf::from("/tmp"))
        .join("linux-xplorar")
        .join("thumbnails")
}

pub fn get_image_thumbnail_data_uri(path: &Path, max_dim: u32) -> XplorarResult<String> {
    let meta = fs::metadata(path)?;
    let mtime = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let mut hasher = DefaultHasher::new();
    path.to_string_lossy().hash(&mut hasher);
    mtime.hash(&mut hasher);
    max_dim.hash(&mut hasher);
    let key = format!("{:016x}.jpg", hasher.finish());

    let dir = cache_dir();
    let cached = dir.join(&key);

    let bytes = if cached.exists() {
        fs::read(&cached)?
    } else {
        let img = image::open(path)
            .map_err(|e| XplorarError::CommandFailed(format!("Image decode failed: {e}")))?;
        let thumb = img.thumbnail(max_dim.clamp(32, 512), max_dim.clamp(32, 512));
        let mut buf = Cursor::new(Vec::new());
        thumb
            .to_rgb8()
            .write_to(&mut buf, ImageFormat::Jpeg)
            .map_err(|e| XplorarError::CommandFailed(format!("Thumbnail encode failed: {e}")))?;
        let data = buf.into_inner();
        let _ = fs::create_dir_all(&dir);
        let _ = fs::write(&cached, &data);
        data
    };

    let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(format!("data:image/jpeg;base64,{b64}"))
}
