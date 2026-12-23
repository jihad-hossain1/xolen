use std::fs;
use std::net::SocketAddr;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex};

use axum::body::Body;
use axum::extract::{Multipart, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use qrcode::render::svg;
use qrcode::QrCode;
use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;
use tokio_util::io::ReaderStream;

use crate::error::{XolenError, XolenResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanServerStatus {
    pub running: bool,
    pub url: Option<String>,
    pub port: u16,
    pub root_dir: Option<String>,
    pub pin_protected: bool,
    pub qr_svg: Option<String>,
}

#[derive(Clone)]
struct ServerInnerState {
    root_dir: PathBuf,
    pin: Option<String>,
}

struct RunningHandle {
    shutdown_tx: oneshot::Sender<()>,
    status: LanServerStatus,
}

#[derive(Default)]
pub struct LanServerManager {
    active: Mutex<Option<RunningHandle>>,
}

#[derive(Deserialize)]
struct PathQuery {
    path: Option<String>,
    pin: Option<String>,
}

#[derive(Serialize)]
struct WebEntry {
    name: String,
    rel_path: String,
    is_dir: bool,
    size: u64,
}

fn check_pin(state: &ServerInnerState, query_pin: Option<&str>, headers: &HeaderMap) -> bool {
    let Some(expected) = &state.pin else {
        return true;
    };
    if expected.is_empty() {
        return true;
    }
    if query_pin == Some(expected.as_str()) {
        return true;
    }
    if let Some(h) = headers
        .get("x-xolen-pin")
        .or_else(|| headers.get("x-xplorar-pin"))
        .and_then(|v| v.to_str().ok())
    {
        if h == expected {
            return true;
        }
    }
    false
}

fn safe_resolve(root: &Path, rel: &str) -> Result<PathBuf, StatusCode> {
    let mut cleaned = PathBuf::new();
    for comp in Path::new(rel.trim_start_matches('/')).components() {
        match comp {
            Component::Normal(c) => cleaned.push(c),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(StatusCode::FORBIDDEN);
            }
        }
    }
    Ok(root.join(cleaned))
}

async fn index_html() -> Html<&'static str> {
    Html(WEB_UI_HTML)
}

async fn api_list(
    State(state): State<Arc<ServerInnerState>>,
    headers: HeaderMap,
    Query(q): Query<PathQuery>,
) -> Result<Json<Vec<WebEntry>>, StatusCode> {
    if !check_pin(&state, q.pin.as_deref(), &headers) {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let rel = q.path.unwrap_or_default();
    let target = safe_resolve(&state.root_dir, &rel)?;
    let rd = fs::read_dir(&target).map_err(|_| StatusCode::NOT_FOUND)?;

    let mut items = Vec::new();
    for entry in rd.flatten() {
        let Ok(meta) = entry.metadata() else { continue };
        let name = entry.file_name().to_string_lossy().to_string();
        let child_rel = if rel.trim_matches('/').is_empty() {
            name.clone()
        } else {
            format!("{}/{}", rel.trim_matches('/'), name)
        };
        items.push(WebEntry {
            name,
            rel_path: child_rel,
            is_dir: meta.is_dir(),
            size: if meta.is_dir() { 0 } else { meta.len() },
        });
    }
    items.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(Json(items))
}

async fn api_download(
    State(state): State<Arc<ServerInnerState>>,
    headers: HeaderMap,
    Query(q): Query<PathQuery>,
) -> Result<Response, StatusCode> {
    if !check_pin(&state, q.pin.as_deref(), &headers) {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let rel = q.path.ok_or(StatusCode::BAD_REQUEST)?;
    let target = safe_resolve(&state.root_dir, &rel)?;
    if !target.is_file() {
        return Err(StatusCode::NOT_FOUND);
    }

    let file = tokio::fs::File::open(&target)
        .await
        .map_err(|_| StatusCode::NOT_FOUND)?;
    let stream = ReaderStream::new(file);
    let body = Body::from_stream(stream);
    let file_name = target
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "download".to_string());

    let resp = Response::builder()
        .status(StatusCode::OK)
        .header(
            header::CONTENT_DISPOSITION,
            format!("inline; filename=\"{}\"", file_name.replace('"', "")),
        )
        .body(body)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok(resp)
}

async fn api_upload(
    State(state): State<Arc<ServerInnerState>>,
    headers: HeaderMap,
    Query(q): Query<PathQuery>,
    mut multipart: Multipart,
) -> Result<impl IntoResponse, StatusCode> {
    if !check_pin(&state, q.pin.as_deref(), &headers) {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let rel = q.path.unwrap_or_default();
    let dest_dir = safe_resolve(&state.root_dir, &rel)?;
    if !dest_dir.is_dir() {
        return Err(StatusCode::BAD_REQUEST);
    }

    let mut uploaded = 0usize;
    while let Some(field) = multipart.next_field().await.map_err(|_| StatusCode::BAD_REQUEST)? {
        let Some(fname) = field.file_name().map(|s| s.to_string()) else {
            continue;
        };
        let safe_name = Path::new(&fname)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .ok_or(StatusCode::BAD_REQUEST)?;
        let data = field.bytes().await.map_err(|_| StatusCode::BAD_REQUEST)?;
        tokio::fs::write(dest_dir.join(safe_name), &data)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        uploaded += 1;
    }

    Ok(Json(serde_json::json!({ "uploaded": uploaded })))
}

fn generate_qr_svg(url: &str) -> Option<String> {
    let code = QrCode::new(url.as_bytes()).ok()?;
    Some(
        code.render::<svg::Color>()
            .min_dimensions(180, 180)
            .dark_color(svg::Color("#f4f4f5"))
            .light_color(svg::Color("#09090b"))
            .build(),
    )
}

impl LanServerManager {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn status(&self) -> LanServerStatus {
        let guard = self.active.lock().unwrap();
        if let Some(h) = guard.as_ref() {
            h.status.clone()
        } else {
            LanServerStatus {
                running: false,
                url: None,
                port: 8080,
                root_dir: None,
                pin_protected: false,
                qr_svg: None,
            }
        }
    }

    pub async fn start(
        &self,
        root_dir: PathBuf,
        port: u16,
        pin: Option<String>,
    ) -> XolenResult<LanServerStatus> {
        if !root_dir.is_dir() {
            return Err(XolenError::NotFound(root_dir.to_string_lossy().to_string()));
        }
        self.stop();

        let clean_pin = pin.filter(|s| !s.trim().is_empty());
        let state = Arc::new(ServerInnerState {
            root_dir: root_dir.clone(),
            pin: clean_pin.clone(),
        });

        let app = Router::new()
            .route("/", get(index_html))
            .route("/api/list", get(api_list))
            .route("/api/download", get(api_download))
            .route("/api/upload", post(api_upload))
            .with_state(state);

        let bind_addr = SocketAddr::from(([0, 0, 0, 0], port));
        let listener = tokio::net::TcpListener::bind(bind_addr).await?;
        let actual_port = listener.local_addr()?.port();

        let lan_ip = local_ip_address::local_ip()
            .map(|ip| ip.to_string())
            .unwrap_or_else(|_| "127.0.0.1".to_string());
        let url = format!("http://{lan_ip}:{actual_port}");
        let qr_svg = generate_qr_svg(&url);

        let (tx, rx) = oneshot::channel::<()>();
        tokio::spawn(async move {
            let _ = axum::serve(listener, app)
                .with_graceful_shutdown(async {
                    let _ = rx.await;
                })
                .await;
        });

        let status = LanServerStatus {
            running: true,
            url: Some(url),
            port: actual_port,
            root_dir: Some(root_dir.to_string_lossy().to_string()),
            pin_protected: clean_pin.is_some(),
            qr_svg,
        };

        *self.active.lock().unwrap() = Some(RunningHandle {
            shutdown_tx: tx,
            status: status.clone(),
        });

        Ok(status)
    }

    pub fn stop(&self) -> LanServerStatus {
        if let Some(handle) = self.active.lock().unwrap().take() {
            let _ = handle.shutdown_tx.send(());
        }
        self.status()
    }
}

const WEB_UI_HTML: &str = r##"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>XOLEN — LAN Web Access</title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 120 100' fill='none'%3E%3Cpath d='M16 14 H36 L66 50 L36 86 H16 L46 50 Z' fill='%2300D4FF'/%3E%3Cpath d='M24.5 21 H32.5 L57 50 L32.5 79 H24.5 L49 50 Z' fill='%23101820' opacity='0.18'/%3E%3Cpath d='M104 14 H84 L54 50 L84 86 H104 L74 50 Z' fill='%23101820'/%3E%3Cpath d='M95.5 21 H87.5 L63 50 L87.5 79 H95.5 L71 50 Z' fill='%23FFFFFF'/%3E%3C/svg%3E"/>
<style>
  body { font-family: system-ui, sans-serif; background:#09090b; color:#f4f4f5; margin:0; padding:16px; }
  header { display:flex; flex-wrap:wrap; gap:8px; align-items:center; justify-content:space-between; border-bottom:1px solid #27272a; padding-bottom:12px; margin-bottom:12px; }
  h1 { font-size:16px; margin:0; color:#fbbf24; display:flex; align-items:center; gap:8px; }
  input, button { background:#18181b; color:#f4f4f5; border:1px solid #3f3f46; border-radius:6px; padding:6px 10px; font-size:13px; }
  button { cursor:pointer; }
  button.primary { background:#f59e0b; color:#09090b; font-weight:600; border:none; }
  .row { display:flex; justify-content:space-between; align-items:center; padding:8px 10px; border-bottom:1px solid #18181b; text-decoration:none; color:#e4e4e7; }
  .row:hover { background:#18181b; }
  .muted { color:#71717a; font-size:12px; }
</style>
</head>
<body>
<header>
  <h1><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100" width="24" height="20" fill="none"><path d="M16 14 H36 L66 50 L36 86 H16 L46 50 Z" fill="#00D4FF"/><path d="M24.5 21 H32.5 L57 50 L32.5 79 H24.5 L49 50 Z" fill="#101820" opacity="0.18"/><path d="M104 14 H84 L54 50 L84 86 H104 L74 50 Z" fill="#101820"/><path d="M95.5 21 H87.5 L63 50 L87.5 79 H95.5 L71 50 Z" fill="#FFFFFF"/></svg><span>XOLEN — WiFi / LAN Browser</span></h1>
  <div style="display:flex;gap:8px;align-items:center;">
    <input id="pin" type="password" placeholder="PIN (if required)" style="width:120px"/>
    <input id="uploadFile" type="file" multiple/>
    <button class="primary" onclick="uploadFiles()">Upload</button>
  </div>
</header>
<div style="margin-bottom:10px;display:flex;gap:8px;align-items:center;">
  <button onclick="goUp()">⬆ Up</button>
  <code id="cwd" style="color:#fbbf24">/</code>
</div>
<div id="list"></div>
<script>
let cwd = "";
function getPin() { return document.getElementById("pin").value.trim(); }
async function load(path) {
  cwd = path;
  document.getElementById("cwd").textContent = "/" + cwd;
  const res = await fetch(`/api/list?path=${encodeURIComponent(cwd)}&pin=${encodeURIComponent(getPin())}`);
  const list = document.getElementById("list");
  if (!res.ok) { list.innerHTML = `<p style="color:#fb7185">Access denied or error (${res.status}). Enter PIN if required.</p>`; return; }
  const items = await res.json();
  list.innerHTML = items.map(i => i.is_dir
    ? `<a class="row" href="#" onclick="load('${i.rel_path.replace(/'/g,"\\'")}');return false;"><span>📁 ${i.name}</span><span class="muted">Folder</span></a>`
    : `<a class="row" href="/api/download?path=${encodeURIComponent(i.rel_path)}&pin=${encodeURIComponent(getPin())}" target="_blank"><span>📄 ${i.name}</span><span class="muted">${i.size} B</span></a>`
  ).join("");
}
function goUp() {
  if (!cwd) return;
  const parts = cwd.split("/").filter(Boolean); parts.pop();
  load(parts.join("/"));
}
async function uploadFiles() {
  const input = document.getElementById("uploadFile");
  if (!input.files.length) return;
  const fd = new FormData();
  for (const f of input.files) fd.append("file", f);
  const res = await fetch(`/api/upload?path=${encodeURIComponent(cwd)}&pin=${encodeURIComponent(getPin())}`, { method:"POST", body: fd });
  if (res.ok) { input.value = ""; load(cwd); } else { alert("Upload failed: " + res.status); }
}
load("");
</script>
</body>
</html>"##;
