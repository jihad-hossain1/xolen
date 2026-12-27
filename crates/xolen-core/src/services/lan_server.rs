use std::fs;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, RwLock};

use std::time::{SystemTime, UNIX_EPOCH};

use axum::body::Body;
use axum::extract::{ConnectInfo, Multipart, Query, Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use qrcode::render::svg;
use qrcode::QrCode;
use serde::{Deserialize, Serialize};
use tokio::sync::oneshot;
use tokio_util::io::ReaderStream;

use crate::error::{XolenError, XolenResult};
use crate::services::lan_network::{
    canonicalize_ip, compile_allowlist, format_host_for_url, is_ip_allowed, parse_bind_ip, IpRule,
};

fn default_true() -> bool {
    true
}

fn default_bind_ip() -> String {
    "0.0.0.0".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanServerStatus {
    pub running: bool,
    pub url: Option<String>,
    #[serde(default)]
    pub local_url: Option<String>,
    pub port: u16,
    #[serde(default = "default_bind_ip")]
    pub bind_ip: String,
    #[serde(default)]
    pub allowed_ips: Vec<String>,
    #[serde(default = "default_true")]
    pub allow_localhost: bool,
    #[serde(default)]
    pub mdns_enabled: bool,
    pub root_dir: Option<String>,
    pub pin_protected: bool,
    #[serde(default = "default_true")]
    pub exclude_hidden: bool,
    pub qr_svg: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanClientEvent {
    pub client_ip: String,
    pub allowed: bool,
    pub device_label: String,
    pub last_path: String,
    pub timestamp_secs: u64,
    pub hits: u64,
}

#[derive(Debug, Clone)]
pub struct LanServerStartOptions {
    pub root_dir: PathBuf,
    pub port: u16,
    pub bind_ip: Option<String>,
    pub pin: Option<String>,
    pub exclude_hidden: bool,
    pub allowed_ips: Vec<String>,
    pub allow_localhost: bool,
    pub mdns_enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortCheckResult {
    pub port: u16,
    pub available: bool,
    pub suggested_port: Option<u16>,
    pub message: Option<String>,
}

/// Checks whether `port` can be bound on `bind_ip` (defaults to `0.0.0.0`).
/// If unavailable, suggests the next free port nearby on the same bind IP.
pub fn check_port_available(port: u16, bind_ip: Option<&str>) -> PortCheckResult {
    let parsed_ip = match parse_bind_ip(bind_ip) {
        Ok(ip) => ip,
        Err(msg) => {
            return PortCheckResult {
                port,
                available: false,
                suggested_port: None,
                message: Some(msg),
            };
        }
    };

    if port == 0 {
        return PortCheckResult {
            port,
            available: false,
            suggested_port: find_available_port(parsed_ip, 8080),
            message: Some("Port must be between 1 and 65535".to_string()),
        };
    }

    match std::net::TcpListener::bind(SocketAddr::new(parsed_ip, port)) {
        Ok(listener) => {
            drop(listener);
            PortCheckResult {
                port,
                available: true,
                suggested_port: None,
                message: None,
            }
        }
        Err(e) => {
            let start = port.saturating_add(1).max(1024);
            PortCheckResult {
                port,
                available: false,
                suggested_port: find_available_port(parsed_ip, start),
                message: Some(format!("Port {port} is already in use on {parsed_ip} ({e})")),
            }
        }
    }
}

fn find_available_port(bind_ip: IpAddr, start: u16) -> Option<u16> {
    let end = start.saturating_add(20);
    for candidate in start..=end {
        if candidate == 0 {
            continue;
        }
        if std::net::TcpListener::bind(SocketAddr::new(bind_ip, candidate)).is_ok() {
            return Some(candidate);
        }
    }
    std::net::TcpListener::bind(SocketAddr::new(bind_ip, 0))
        .ok()
        .and_then(|l| l.local_addr().ok())
        .map(|a| a.port())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanUploadedFile {
    pub name: String,
    pub size: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LanUploadEvent {
    pub id: String,
    pub sender_name: Option<String>,
    pub client_ip: String,
    pub device_label: String,
    pub target_dir: String,
    pub files: Vec<LanUploadedFile>,
    pub timestamp_secs: u64,
}

/// Parses a human-friendly device label from a browser `User-Agent` header.
pub fn parse_device_label(user_agent: Option<&str>) -> String {
    let ua = user_agent.unwrap_or("").to_lowercase();
    if ua.contains("android") {
        "Android".to_string()
    } else if ua.contains("iphone") {
        "iPhone".to_string()
    } else if ua.contains("ipad") {
        "iPad".to_string()
    } else if ua.contains("windows") {
        "Windows".to_string()
    } else if ua.contains("macintosh") || ua.contains("mac os x") {
        "Mac".to_string()
    } else if ua.contains("linux") {
        "Linux".to_string()
    } else {
        "Device".to_string()
    }
}

struct AllowlistState {
    compiled: Vec<IpRule>,
    allow_localhost: bool,
}

#[derive(Clone)]
struct ServerInnerState {
    root_dir: PathBuf,
    pin: Option<String>,
    exclude_hidden: bool,
    allowlist: Arc<RwLock<AllowlistState>>,
    uploads: Arc<Mutex<Vec<LanUploadEvent>>>,
    clients: Arc<Mutex<Vec<LanClientEvent>>>,
    on_upload: Option<Arc<dyn Fn(LanUploadEvent) + Send + Sync>>,
    on_client: Option<Arc<dyn Fn(LanClientEvent) + Send + Sync>>,
}

struct MdnsHandle {
    daemon: mdns_sd::ServiceDaemon,
    fullname: String,
}

fn start_mdns_responder(lan_ip: std::net::IpAddr, port: u16) -> Option<MdnsHandle> {
    if lan_ip.is_loopback() || lan_ip.is_unspecified() {
        return None;
    }
    let daemon = mdns_sd::ServiceDaemon::new().ok()?;
    let service_type = "_http._tcp.local.";
    let instance_name = "XOLEN LAN Server";
    let host_name = "xolen.local.";
    let service_info = mdns_sd::ServiceInfo::new(
        service_type,
        instance_name,
        host_name,
        lan_ip,
        port,
        None,
    )
    .ok()?;
    let fullname = service_info.get_fullname().to_string();
    if daemon.register(service_info).is_err() {
        let _ = daemon.shutdown();
        return None;
    }
    Some(MdnsHandle { daemon, fullname })
}

struct RunningHandle {
    shutdown_tx: oneshot::Sender<()>,
    mdns: Option<MdnsHandle>,
    advertised_ip: IpAddr,
    allowlist: Arc<RwLock<AllowlistState>>,
    status: LanServerStatus,
}

#[derive(Default)]
pub struct LanServerManager {
    active: Mutex<Option<RunningHandle>>,
    uploads: Arc<Mutex<Vec<LanUploadEvent>>>,
    clients: Arc<Mutex<Vec<LanClientEvent>>>,
}

#[derive(Deserialize)]
struct PathQuery {
    path: Option<String>,
    pin: Option<String>,
    sender: Option<String>,
}

#[derive(Serialize)]
struct WebEntry {
    name: String,
    rel_path: String,
    is_dir: bool,
    size: u64,
}

#[derive(Serialize)]
struct MetaInfo {
    pin_protected: bool,
}

async fn api_meta(State(state): State<Arc<ServerInnerState>>) -> Json<MetaInfo> {
    Json(MetaInfo {
        pin_protected: state.pin.is_some(),
    })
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

fn has_hidden_segment(rel: &str) -> bool {
    Path::new(rel.trim_start_matches('/')).components().any(|comp| {
        if let Component::Normal(c) = comp {
            c.to_string_lossy().starts_with('.')
        } else {
            false
        }
    })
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

async fn ip_access_middleware(
    State(state): State<Arc<ServerInnerState>>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    req: Request,
    next: Next,
) -> Response {
    // Strictly trust the TCP socket peer address — never X-Forwarded-For / X-Real-IP.
    let peer_ip = canonicalize_ip(addr.ip());
    let peer_str = peer_ip.to_string();
    let allowed = {
        let guard = state.allowlist.read().unwrap();
        is_ip_allowed(peer_ip, &guard.compiled, guard.allow_localhost)
    };
    let device_label = parse_device_label(
        req.headers()
            .get(header::USER_AGENT)
            .and_then(|v| v.to_str().ok()),
    );
    let last_path = req.uri().path().to_string();
    let timestamp_secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let event = {
        let mut log = state.clients.lock().unwrap();
        let prev_hits = log
            .iter()
            .find(|c| c.client_ip == peer_str)
            .map(|c| c.hits)
            .unwrap_or(0);
        log.retain(|c| c.client_ip != peer_str);
        let evt = LanClientEvent {
            client_ip: peer_str,
            allowed,
            device_label,
            last_path,
            timestamp_secs,
            hits: prev_hits.saturating_add(1),
        };
        log.insert(0, evt.clone());
        log.truncate(50);
        evt
    };

    if let Some(cb) = &state.on_client {
        cb(event);
    }

    if !allowed {
        return Response::builder()
            .status(StatusCode::FORBIDDEN)
            .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
            .header(header::CACHE_CONTROL, "no-store")
            .body(Body::from("403 Forbidden\n"))
            .unwrap_or_else(|_| StatusCode::FORBIDDEN.into_response());
    }

    next.run(req).await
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
    if state.exclude_hidden && has_hidden_segment(&rel) {
        return Err(StatusCode::FORBIDDEN);
    }
    let target = safe_resolve(&state.root_dir, &rel)?;
    let rd = fs::read_dir(&target).map_err(|_| StatusCode::NOT_FOUND)?;

    let mut items = Vec::new();
    for entry in rd.flatten() {
        let Ok(meta) = entry.metadata() else { continue };
        let name = entry.file_name().to_string_lossy().to_string();
        if state.exclude_hidden && name.starts_with('.') {
            continue;
        }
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
    if state.exclude_hidden && has_hidden_segment(&rel) {
        return Err(StatusCode::FORBIDDEN);
    }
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
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Query(q): Query<PathQuery>,
    mut multipart: Multipart,
) -> Result<impl IntoResponse, StatusCode> {
    if !check_pin(&state, q.pin.as_deref(), &headers) {
        return Err(StatusCode::UNAUTHORIZED);
    }
    let rel = q.path.unwrap_or_default();
    if state.exclude_hidden && has_hidden_segment(&rel) {
        return Err(StatusCode::FORBIDDEN);
    }
    let dest_dir = safe_resolve(&state.root_dir, &rel)?;
    if !dest_dir.is_dir() {
        return Err(StatusCode::BAD_REQUEST);
    }

    let mut uploaded_files = Vec::new();
    while let Some(field) = multipart.next_field().await.map_err(|_| StatusCode::BAD_REQUEST)? {
        let Some(fname) = field.file_name().map(|s| s.to_string()) else {
            continue;
        };
        let safe_name = Path::new(&fname)
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .ok_or(StatusCode::BAD_REQUEST)?;
        if state.exclude_hidden && safe_name.starts_with('.') {
            return Err(StatusCode::FORBIDDEN);
        }
        let data = field.bytes().await.map_err(|_| StatusCode::BAD_REQUEST)?;
        tokio::fs::write(dest_dir.join(&safe_name), &data)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        uploaded_files.push(LanUploadedFile {
            name: safe_name,
            size: data.len() as u64,
        });
    }

    if !uploaded_files.is_empty() {
        let sender_name = q
            .sender
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.chars().take(60).collect::<String>());
        let device_label = parse_device_label(
            headers.get(header::USER_AGENT).and_then(|v| v.to_str().ok()),
        );
        let timestamp_secs = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let event = LanUploadEvent {
            id: uuid::Uuid::new_v4().to_string(),
            sender_name,
            client_ip: canonicalize_ip(addr.ip()).to_string(),
            device_label,
            target_dir: dest_dir.to_string_lossy().to_string(),
            files: uploaded_files.clone(),
            timestamp_secs,
        };
        {
            let mut log = state.uploads.lock().unwrap();
            log.insert(0, event.clone());
            log.truncate(50);
        }
        if let Some(cb) = &state.on_upload {
            cb(event);
        }
    }

    Ok(Json(serde_json::json!({ "uploaded": uploaded_files.len() })))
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
                local_url: None,
                port: 8080,
                bind_ip: default_bind_ip(),
                allowed_ips: Vec::new(),
                allow_localhost: true,
                mdns_enabled: false,
                root_dir: None,
                pin_protected: false,
                exclude_hidden: true,
                qr_svg: None,
            }
        }
    }

    pub fn recent_uploads(&self) -> Vec<LanUploadEvent> {
        self.uploads.lock().unwrap().clone()
    }

    pub fn clear_uploads(&self) {
        self.uploads.lock().unwrap().clear();
    }

    pub fn recent_clients(&self) -> Vec<LanClientEvent> {
        self.clients.lock().unwrap().clone()
    }

    pub fn clear_clients(&self) {
        self.clients.lock().unwrap().clear();
    }

    /// Hot-reloads the client IP allowlist live while the server is running.
    pub fn update_access_control(
        &self,
        allowed_ips: Vec<String>,
        allow_localhost: bool,
    ) -> XolenResult<LanServerStatus> {
        let clean_rules: Vec<String> = allowed_ips
            .into_iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        let compiled = compile_allowlist(&clean_rules).map_err(XolenError::InvalidArgument)?;

        let mut guard = self.active.lock().unwrap();
        if let Some(handle) = guard.as_mut() {
            {
                let mut al = handle.allowlist.write().unwrap();
                al.compiled = compiled;
                al.allow_localhost = allow_localhost;
            }
            handle.status.allowed_ips = clean_rules;
            handle.status.allow_localhost = allow_localhost;
            return Ok(handle.status.clone());
        }
        Ok(LanServerStatus {
            running: false,
            url: None,
            local_url: None,
            port: 8080,
            bind_ip: default_bind_ip(),
            allowed_ips: clean_rules,
            allow_localhost,
            mdns_enabled: false,
            root_dir: None,
            pin_protected: false,
            exclude_hidden: true,
            qr_svg: None,
        })
    }

    /// Enables or disables mDNS (`xolen.local`) broadcast live while running.
    pub fn set_mdns_enabled(&self, enabled: bool) -> LanServerStatus {
        let mut guard = self.active.lock().unwrap();
        if let Some(handle) = guard.as_mut() {
            if enabled {
                if handle.mdns.is_none() {
                    handle.mdns = start_mdns_responder(handle.advertised_ip, handle.status.port);
                }
            } else if let Some(mdns) = handle.mdns.take() {
                let _ = mdns.daemon.unregister(&mdns.fullname);
                let _ = mdns.daemon.shutdown();
            }
            handle.status.mdns_enabled = handle.mdns.is_some();
            handle.status.local_url = handle
                .mdns
                .as_ref()
                .map(|_| format!("http://xolen.local:{}", handle.status.port));
            return handle.status.clone();
        }
        LanServerStatus {
            running: false,
            url: None,
            local_url: None,
            port: 8080,
            bind_ip: default_bind_ip(),
            allowed_ips: Vec::new(),
            allow_localhost: true,
            mdns_enabled: false,
            root_dir: None,
            pin_protected: false,
            exclude_hidden: true,
            qr_svg: None,
        }
    }

    pub async fn start(
        &self,
        opts: LanServerStartOptions,
        on_upload: Option<Arc<dyn Fn(LanUploadEvent) + Send + Sync>>,
        on_client: Option<Arc<dyn Fn(LanClientEvent) + Send + Sync>>,
    ) -> XolenResult<LanServerStatus> {
        if !opts.root_dir.is_dir() {
            return Err(XolenError::NotFound(
                opts.root_dir.to_string_lossy().to_string(),
            ));
        }
        let bind_ip_addr =
            parse_bind_ip(opts.bind_ip.as_deref()).map_err(XolenError::InvalidArgument)?;
        let clean_rules: Vec<String> = opts
            .allowed_ips
            .into_iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        let compiled_rules = compile_allowlist(&clean_rules).map_err(XolenError::InvalidArgument)?;

        self.stop();

        let clean_pin = opts.pin.filter(|s| !s.trim().is_empty());
        let allowlist = Arc::new(RwLock::new(AllowlistState {
            compiled: compiled_rules,
            allow_localhost: opts.allow_localhost,
        }));
        let state = Arc::new(ServerInnerState {
            root_dir: opts.root_dir.clone(),
            pin: clean_pin.clone(),
            exclude_hidden: opts.exclude_hidden,
            allowlist: allowlist.clone(),
            uploads: self.uploads.clone(),
            clients: self.clients.clone(),
            on_upload,
            on_client,
        });

        let app = Router::new()
            .route("/", get(index_html))
            .route("/api/meta", get(api_meta))
            .route("/api/list", get(api_list))
            .route("/api/download", get(api_download))
            .route("/api/upload", post(api_upload))
            .layer(middleware::from_fn_with_state(
                state.clone(),
                ip_access_middleware,
            ))
            .with_state(state);

        let bind_addr = SocketAddr::new(bind_ip_addr, opts.port);
        let listener = tokio::net::TcpListener::bind(bind_addr).await?;
        let actual_port = listener.local_addr()?.port();

        let advertised_ip = if bind_ip_addr.is_unspecified() {
            local_ip_address::local_ip()
                .map(canonicalize_ip)
                .unwrap_or_else(|_| IpAddr::V4(Ipv4Addr::LOCALHOST))
        } else {
            bind_ip_addr
        };
        let url = format!("http://{}:{actual_port}", format_host_for_url(advertised_ip));

        // Auto-disable mDNS broadcast when an IP allowlist is active unless explicitly enabled.
        let want_mdns = opts.mdns_enabled.unwrap_or(clean_rules.is_empty());
        let mdns = if want_mdns {
            start_mdns_responder(advertised_ip, actual_port)
        } else {
            None
        };
        let local_url = mdns
            .as_ref()
            .map(|_| format!("http://xolen.local:{actual_port}"));
        let qr_svg = generate_qr_svg(&url);

        let (tx, rx) = oneshot::channel::<()>();
        tokio::spawn(async move {
            let _ = axum::serve(
                listener,
                app.into_make_service_with_connect_info::<SocketAddr>(),
            )
            .with_graceful_shutdown(async {
                let _ = rx.await;
            })
            .await;
        });

        let status = LanServerStatus {
            running: true,
            url: Some(url),
            local_url,
            port: actual_port,
            bind_ip: bind_ip_addr.to_string(),
            allowed_ips: clean_rules,
            allow_localhost: opts.allow_localhost,
            mdns_enabled: mdns.is_some(),
            root_dir: Some(opts.root_dir.to_string_lossy().to_string()),
            pin_protected: clean_pin.is_some(),
            exclude_hidden: opts.exclude_hidden,
            qr_svg,
        };

        *self.active.lock().unwrap() = Some(RunningHandle {
            shutdown_tx: tx,
            mdns,
            advertised_ip,
            allowlist,
            status: status.clone(),
        });

        Ok(status)
    }

    pub fn stop(&self) -> LanServerStatus {
        if let Some(handle) = self.active.lock().unwrap().take() {
            let _ = handle.shutdown_tx.send(());
            if let Some(mdns) = handle.mdns {
                let _ = mdns.daemon.unregister(&mdns.fullname);
                let _ = mdns.daemon.shutdown();
            }
        }
        self.uploads.lock().unwrap().clear();
        self.clients.lock().unwrap().clear();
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
  :root {
    --bg: #09090b;
    --surface: #121216;
    --surface-2: #18181b;
    --border: #27272a;
    --border-strong: #3f3f46;
    --text: #f4f4f5;
    --text-muted: #a1a1aa;
    --text-dim: #71717a;
    --amber: #f59e0b;
    --amber-soft: rgba(245,158,11,.14);
    --emerald: #34d399;
    --emerald-soft: rgba(52,211,153,.14);
    --rose: #fb7185;
    --rose-soft: rgba(251,113,133,.14);
    --sky: #38bdf8;
  }
  * { box-sizing: border-box; }
  html, body { height: 100%; margin: 0; }
  body {
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.45;
  }
  .hidden { display: none !important; }
  button, input {
    font-family: inherit;
    font-size: 13px;
    color: var(--text);
  }
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    background: var(--surface-2);
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    padding: 7px 12px;
    cursor: pointer;
    transition: background .15s, border-color .15s, opacity .15s;
    white-space: nowrap;
  }
  .btn:hover:not(:disabled) { background: #27272a; }
  .btn:disabled { opacity: .45; cursor: default; }
  .btn-primary {
    background: var(--amber);
    border-color: var(--amber);
    color: #09090b;
    font-weight: 600;
  }
  .btn-primary:hover:not(:disabled) { background: #fbbf24; border-color: #fbbf24; }
  .btn-icon { padding: 7px; }
  .btn-danger:hover:not(:disabled) { border-color: rgba(251,113,133,.5); color: var(--rose); }

  /* Centered PIN Lock Screen */
  .lock-screen {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: radial-gradient(circle at 50% 30%, rgba(245,158,11,.08), transparent 55%), var(--bg);
  }
  .lock-card {
    width: 100%;
    max-width: 380px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 28px 24px;
    box-shadow: 0 24px 64px rgba(0,0,0,.45);
    text-align: center;
  }
  .lock-brand {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 14px;
  }
  .lock-title { margin: 0 0 6px; font-size: 18px; font-weight: 700; }
  .lock-sub { margin: 0 0 20px; font-size: 13px; color: var(--text-muted); }
  .pin-wrap { position: relative; margin-bottom: 12px; }
  .pin-input {
    width: 100%;
    background: var(--bg);
    border: 1px solid var(--border-strong);
    border-radius: 8px;
    padding: 10px 42px 10px 12px;
    font-size: 15px;
    letter-spacing: 0.08em;
    outline: none;
    transition: border-color .15s;
  }
  .pin-input:focus { border-color: var(--amber); }
  .pin-eye {
    position: absolute;
    right: 6px;
    top: 50%;
    transform: translateY(-50%);
    background: transparent;
    border: none;
    color: var(--text-muted);
    padding: 6px;
    border-radius: 6px;
    cursor: pointer;
    display: flex;
  }
  .pin-eye:hover { background: var(--surface-2); color: var(--text); }
  .lock-error {
    margin: 0 0 12px;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--rose-soft);
    color: var(--rose);
    font-size: 12px;
  }

  /* Main App Shell */
  .app { min-height: 100vh; display: flex; flex-direction: column; }
  header {
    position: sticky;
    top: 0;
    z-index: 20;
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    justify-content: space-between;
    background: rgba(9,9,11,.92);
    backdrop-filter: blur(8px);
    border-bottom: 1px solid var(--border);
    padding: 12px 16px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 15px;
    font-weight: 700;
    color: var(--amber);
  }
  .header-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  main {
    width: 100%;
    max-width: 1040px;
    margin: 0 auto;
    padding: 16px;
    flex: 1;
  }
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
  }
  .nav-group { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1; }
  .breadcrumbs {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 4px 8px;
    min-width: 0;
    font-size: 12px;
  }
  .crumb {
    background: transparent;
    border: none;
    color: var(--text-muted);
    padding: 3px 6px;
    border-radius: 5px;
    cursor: pointer;
    font-size: 12px;
  }
  .crumb:hover { background: var(--surface-2); color: var(--amber); }
  .crumb.active { color: var(--amber); font-weight: 600; }
  .crumb-sep { color: var(--text-dim); user-select: none; }
  .search-wrap { position: relative; min-width: 180px; }
  .search-input {
    width: 100%;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 7px 10px 7px 30px;
    outline: none;
    font-size: 12px;
  }
  .search-input:focus { border-color: var(--amber); }
  .search-icon {
    position: absolute;
    left: 9px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--text-dim);
    pointer-events: none;
  }

  /* Dropzone & Upload Progress */
  .dropzone {
    border: 1px dashed var(--border-strong);
    border-radius: 10px;
    padding: 12px 14px;
    margin-bottom: 12px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    background: var(--surface);
    color: var(--text-muted);
    font-size: 12px;
    transition: border-color .15s, background .15s;
  }
  .dropzone.dragover {
    border-color: var(--amber);
    background: var(--amber-soft);
    color: var(--text);
  }
  .progress-wrap {
    margin-bottom: 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 10px 12px;
    font-size: 12px;
  }
  .progress-head {
    display: flex;
    justify-content: space-between;
    margin-bottom: 6px;
    color: var(--text-muted);
  }
  .progress-track {
    height: 6px;
    background: var(--surface-2);
    border-radius: 999px;
    overflow: hidden;
  }
  .progress-bar {
    height: 100%;
    background: var(--amber);
    width: 0%;
    transition: width .12s linear;
  }
  .banner {
    margin-bottom: 12px;
    padding: 9px 12px;
    border-radius: 8px;
    font-size: 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .banner-ok { background: var(--emerald-soft); color: var(--emerald); border: 1px solid rgba(52,211,153,.3); }
  .banner-err { background: var(--rose-soft); color: var(--rose); border: 1px solid rgba(251,113,133,.3); }

  /* File Table / Cards */
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
    overflow: hidden;
  }
  .table-head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 100px 44px;
    gap: 10px;
    padding: 9px 14px;
    border-bottom: 1px solid var(--border);
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: .04em;
    color: var(--text-dim);
    background: rgba(24,24,27,.6);
  }
  .row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 100px 44px;
    gap: 10px;
    align-items: center;
    padding: 10px 14px;
    border-bottom: 1px solid rgba(39,39,42,.55);
    text-decoration: none;
    color: var(--text);
    transition: background .12s;
  }
  .row:last-child { border-bottom: none; }
  .row:hover { background: var(--surface-2); }
  .row-name {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .row-name span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
  }
  .row-size {
    text-align: right;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    color: var(--text-muted);
    white-space: nowrap;
  }
  .row-dl {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: 7px;
    color: var(--text-muted);
    text-decoration: none;
    justify-self: end;
  }
  .row-dl:hover { background: rgba(245,158,11,.16); color: var(--amber); }
  .icon-folder { color: var(--amber); flex-shrink: 0; }
  .icon-file { color: var(--sky); flex-shrink: 0; }
  .icon-media { color: var(--emerald); flex-shrink: 0; }
  .empty {
    padding: 40px 16px;
    text-align: center;
    color: var(--text-dim);
    font-size: 13px;
  }
  .footer-meta {
    margin-top: 10px;
    font-size: 11px;
    color: var(--text-dim);
    display: flex;
    justify-content: space-between;
  }
  @media (max-width: 560px) {
    .table-head, .row { grid-template-columns: minmax(0, 1fr) 76px 38px; padding: 10px; }
    .search-wrap { width: 100%; }
  }
</style>
</head>
<body>

<!-- Loading splash while checking /api/meta -->
<div id="bootScreen" class="lock-screen">
  <div style="color:var(--text-muted);font-size:13px;">Connecting to XOLEN…</div>
</div>

<!-- Centered PIN Lock Screen (only shown when PIN-protected & locked) -->
<div id="lockScreen" class="lock-screen hidden">
  <form id="lockForm" class="lock-card" onsubmit="submitPin(event)">
    <div class="lock-brand">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100" width="30" height="25" fill="none"><path d="M16 14 H36 L66 50 L36 86 H16 L46 50 Z" fill="#00D4FF"/><path d="M24.5 21 H32.5 L57 50 L32.5 79 H24.5 L49 50 Z" fill="#101820" opacity="0.18"/><path d="M104 14 H84 L54 50 L84 86 H104 L74 50 Z" fill="#101820"/><path d="M95.5 21 H87.5 L63 50 L87.5 79 H95.5 L71 50 Z" fill="#FFFFFF"/></svg>
      <span style="font-weight:700;color:var(--amber);font-size:16px;">XOLEN</span>
    </div>
    <h1 class="lock-title">Protected LAN Share</h1>
    <p class="lock-sub">Enter the PIN to access shared files on this network.</p>
    <div id="lockError" class="lock-error hidden"></div>
    <div class="pin-wrap">
      <input id="pinInput" class="pin-input" type="password" autocomplete="off" placeholder="Enter PIN" autofocus/>
      <button type="button" id="eyeBtn" class="pin-eye" onclick="togglePinVisibility()" aria-label="Show PIN" title="Show PIN">
        <svg id="eyeIcon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>
      </button>
    </div>
    <button type="submit" id="unlockBtn" class="btn btn-primary" style="width:100%;padding:10px;">Unlock</button>
  </form>
</div>

<!-- Main File Browser App (hidden until unlocked if PIN-protected) -->
<div id="appScreen" class="app hidden">
  <header>
    <div class="brand">
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 100" width="24" height="20" fill="none"><path d="M16 14 H36 L66 50 L36 86 H16 L46 50 Z" fill="#00D4FF"/><path d="M24.5 21 H32.5 L57 50 L32.5 79 H24.5 L49 50 Z" fill="#101820" opacity="0.18"/><path d="M104 14 H84 L54 50 L84 86 H104 L74 50 Z" fill="#101820"/><path d="M95.5 21 H87.5 L63 50 L87.5 79 H95.5 L71 50 Z" fill="#FFFFFF"/></svg>
      <span>XOLEN — WiFi / LAN Browser</span>
    </div>
    <div class="header-actions">
      <input id="uploadFile" type="file" multiple class="hidden" onchange="handleFileInput(this)"/>
      <button type="button" class="btn btn-primary" onclick="document.getElementById('uploadFile').click()">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>
        <span>Upload</span>
      </button>
      <button type="button" class="btn btn-icon" onclick="load(cwd)" title="Refresh">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>
      </button>
      <button type="button" id="lockBtn" class="btn btn-danger hidden" onclick="lockSession()" title="Lock session">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
        <span>Lock</span>
      </button>
    </div>
  </header>

  <main>
    <div id="statusBanner" class="banner hidden"></div>

    <div class="toolbar">
      <div class="nav-group">
        <button type="button" id="upBtn" class="btn" onclick="goUp()" title="Go up one folder">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>
          <span>Up</span>
        </button>
        <div id="breadcrumbs" class="breadcrumbs"></div>
      </div>
      <div class="search-wrap">
        <svg class="search-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
        <input id="searchInput" class="search-input" type="text" placeholder="Filter files…" oninput="renderItems()"/>
      </div>
    </div>

    <div id="dropzone" class="dropzone">
      <span>Drag and drop files here to upload into <strong id="dropTarget" style="color:var(--text);">/</strong></span>
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
        <input id="senderName" type="text" placeholder="Your name (optional)" maxlength="60" oninput="saveSender(this.value)" style="background:var(--bg);border:1px solid var(--border-strong);border-radius:6px;padding:5px 8px;font-size:12px;width:160px;outline:none;"/>
        <button type="button" class="btn" style="padding:5px 10px;font-size:12px;" onclick="document.getElementById('uploadFile').click()">Choose files</button>
      </div>
    </div>

    <div id="progressWrap" class="progress-wrap hidden">
      <div class="progress-head">
        <span id="progressLabel">Uploading…</span>
        <span id="progressPct">0%</span>
      </div>
      <div class="progress-track"><div id="progressBar" class="progress-bar"></div></div>
    </div>

    <div class="card">
      <div class="table-head">
        <div>Name</div>
        <div style="text-align:right;">Size</div>
        <div></div>
      </div>
      <div id="list"></div>
    </div>
    <div class="footer-meta">
      <span id="itemCount">0 items</span>
      <span>XOLEN LAN Server</span>
    </div>
  </main>
</div>

<script>
const PIN_KEY = "xolen_lan_pin";
let pinProtected = false;
let activePin = "";
let cwd = "";
let currentItems = [];
let showPin = false;
let bannerTimer = null;

function esc(s) {
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
}

function fmtBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
  const units = ["KB","MB","GB","TB"];
  let v = bytes / 1024, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v >= 10 ? v.toFixed(0) : v.toFixed(1)} ${units[i]}`;
}

function showBanner(kind, text) {
  const el = document.getElementById("statusBanner");
  el.className = "banner " + (kind === "ok" ? "banner-ok" : "banner-err");
  el.innerHTML = `<span>${esc(text)}</span><button type="button" style="background:none;border:none;color:inherit;cursor:pointer;font-size:15px;padding:0 4px;" onclick="this.parentElement.classList.add('hidden')">×</button>`;
  if (bannerTimer) clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.add("hidden"), 4500);
}

function showLock(errMsg) {
  document.getElementById("bootScreen").classList.add("hidden");
  document.getElementById("appScreen").classList.add("hidden");
  document.getElementById("lockScreen").classList.remove("hidden");
  const errEl = document.getElementById("lockError");
  if (errMsg) {
    errEl.textContent = errMsg;
    errEl.classList.remove("hidden");
  } else {
    errEl.classList.add("hidden");
  }
  setTimeout(() => document.getElementById("pinInput").focus(), 30);
}

function showApp() {
  document.getElementById("bootScreen").classList.add("hidden");
  document.getElementById("lockScreen").classList.add("hidden");
  document.getElementById("appScreen").classList.remove("hidden");
  document.getElementById("lockBtn").classList.toggle("hidden", !pinProtected);
}

function togglePinVisibility() {
  showPin = !showPin;
  const inp = document.getElementById("pinInput");
  inp.type = showPin ? "text" : "password";
  const btn = document.getElementById("eyeBtn");
  btn.setAttribute("aria-label", showPin ? "Hide PIN" : "Show PIN");
  btn.title = showPin ? "Hide PIN" : "Show PIN";
  document.getElementById("eyeIcon").innerHTML = showPin
    ? '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>'
    : '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>';
}

function lockSession() {
  activePin = "";
  try { sessionStorage.removeItem(PIN_KEY); } catch {}
  document.getElementById("pinInput").value = "";
  showLock("");
}

async function submitPin(e) {
  e.preventDefault();
  const val = document.getElementById("pinInput").value.trim();
  const btn = document.getElementById("unlockBtn");
  btn.disabled = true;
  btn.textContent = "Checking…";
  try {
    const res = await fetch(`/api/list?path=&pin=${encodeURIComponent(val)}`);
    if (res.status === 401) {
      showLock("Incorrect PIN. Please try again.");
      return;
    }
    if (!res.ok) {
      showLock(`Unable to connect (HTTP ${res.status}).`);
      return;
    }
    activePin = val;
    try { sessionStorage.setItem(PIN_KEY, val); } catch {}
    currentItems = await res.json();
    cwd = "";
    showApp();
    renderBreadcrumbs();
    renderItems();
  } catch {
    showLock("Network error. Please check your WiFi connection.");
  } finally {
    btn.disabled = false;
    btn.textContent = "Unlock";
  }
}

function renderBreadcrumbs() {
  const parts = cwd.split("/").filter(Boolean);
  const bc = document.getElementById("breadcrumbs");
  let html = `<button type="button" class="crumb ${parts.length === 0 ? "active" : ""}" onclick="load('')">Root</button>`;
  let acc = "";
  parts.forEach((p, idx) => {
    acc = acc ? `${acc}/${p}` : p;
    const isLast = idx === parts.length - 1;
    const safeAcc = esc(acc);
    html += `<span class="crumb-sep">/</span><button type="button" class="crumb ${isLast ? "active" : ""}" data-path="${safeAcc}" onclick="load(this.dataset.path)">${esc(p)}</button>`;
  });
  bc.innerHTML = html;
  document.getElementById("dropTarget").textContent = "/" + cwd;
  document.getElementById("upBtn").disabled = parts.length === 0;
}

function fileIcon(item) {
  if (item.is_dir) {
    return '<svg class="icon-folder" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8l-2-2z"/></svg>';
  }
  const ext = (item.name.split(".").pop() || "").toLowerCase();
  const isMedia = ["png","jpg","jpeg","gif","webp","svg","mp4","mkv","webm","mp3","flac","wav"].includes(ext);
  const cls = isMedia ? "icon-media" : "icon-file";
  return `<svg class="${cls}" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>`;
}

function renderItems() {
  const q = (document.getElementById("searchInput").value || "").trim().toLowerCase();
  const filtered = q
    ? currentItems.filter(i => i.name.toLowerCase().includes(q))
    : currentItems;
  const list = document.getElementById("list");
  document.getElementById("itemCount").textContent = q
    ? `${filtered.length} of ${currentItems.length} items`
    : `${currentItems.length} item${currentItems.length === 1 ? "" : "s"}`;

  if (filtered.length === 0) {
    list.innerHTML = `<div class="empty">${q ? "No files match your filter." : "This folder is empty."}</div>`;
    return;
  }

  list.innerHTML = filtered.map(i => {
    const safeName = esc(i.name);
    if (i.is_dir) {
      const safePath = esc(i.rel_path);
      return `<a class="row" href="#" data-path="${safePath}" onclick="load(this.dataset.path);return false;">
        <div class="row-name">${fileIcon(i)}<span>${safeName}</span></div>
        <div class="row-size">Folder</div>
        <div></div>
      </a>`;
    }
    const dlUrl = `/api/download?path=${encodeURIComponent(i.rel_path)}&pin=${encodeURIComponent(activePin)}`;
    return `<div class="row">
      <a class="row-name" href="${dlUrl}" target="_blank" style="text-decoration:none;color:inherit;">${fileIcon(i)}<span>${safeName}</span></a>
      <div class="row-size">${fmtBytes(i.size)}</div>
      <a class="row-dl" href="${dlUrl}" download="${safeName}" title="Download ${safeName}" aria-label="Download ${safeName}">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/></svg>
      </a>
    </div>`;
  }).join("");
}

async function load(path) {
  cwd = path || "";
  renderBreadcrumbs();
  try {
    const res = await fetch(`/api/list?path=${encodeURIComponent(cwd)}&pin=${encodeURIComponent(activePin)}`);
    if (res.status === 401) {
      activePin = "";
      try { sessionStorage.removeItem(PIN_KEY); } catch {}
      showLock("Session locked or PIN changed. Enter PIN to continue.");
      return;
    }
    if (!res.ok) {
      showBanner("err", `Failed to load folder (HTTP ${res.status}).`);
      return;
    }
    currentItems = await res.json();
    renderItems();
  } catch {
    showBanner("err", "Network error while loading folder.");
  }
}

function goUp() {
  if (!cwd) return;
  const parts = cwd.split("/").filter(Boolean);
  parts.pop();
  load(parts.join("/"));
}

function handleFileInput(input) {
  if (input.files && input.files.length) {
    uploadFileList(input.files);
    input.value = "";
  }
}

function saveSender(val) {
  try { localStorage.setItem("xolen_lan_sender", val.trim()); } catch {}
}

function getSender() {
  const el = document.getElementById("senderName");
  return el ? el.value.trim() : "";
}

function uploadFileList(files) {
  if (!files || !files.length) return;
  const fd = new FormData();
  for (const f of files) fd.append("file", f);

  const wrap = document.getElementById("progressWrap");
  const bar = document.getElementById("progressBar");
  const label = document.getElementById("progressLabel");
  const pctEl = document.getElementById("progressPct");
  wrap.classList.remove("hidden");
  bar.style.width = "0%";
  pctEl.textContent = "0%";
  label.textContent = files.length === 1 ? `Uploading ${files[0].name}…` : `Uploading ${files.length} files…`;

  const xhr = new XMLHttpRequest();
  const senderParam = getSender() ? `&sender=${encodeURIComponent(getSender())}` : "";
  xhr.open("POST", `/api/upload?path=${encodeURIComponent(cwd)}&pin=${encodeURIComponent(activePin)}${senderParam}`);
  xhr.upload.onprogress = (ev) => {
    if (ev.lengthComputable) {
      const pct = Math.round((ev.loaded / ev.total) * 100);
      bar.style.width = `${pct}%`;
      pctEl.textContent = `${pct}%`;
    }
  };
  xhr.onload = () => {
    setTimeout(() => wrap.classList.add("hidden"), 400);
    if (xhr.status >= 200 && xhr.status < 300) {
      showBanner("ok", `Uploaded ${files.length} file${files.length === 1 ? "" : "s"} successfully.`);
      load(cwd);
    } else if (xhr.status === 401) {
      showLock("PIN required to upload files.");
    } else {
      showBanner("err", `Upload failed (HTTP ${xhr.status}).`);
    }
  };
  xhr.onerror = () => {
    wrap.classList.add("hidden");
    showBanner("err", "Network error during upload.");
  };
  xhr.send(fd);
}

// Drag-and-drop wiring
const dz = document.getElementById("dropzone");
["dragenter","dragover"].forEach(ev => dz.addEventListener(ev, (e) => {
  e.preventDefault();
  dz.classList.add("dragover");
}));
["dragleave","drop"].forEach(ev => dz.addEventListener(ev, (e) => {
  e.preventDefault();
  dz.classList.remove("dragover");
}));
dz.addEventListener("drop", (e) => {
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
    uploadFileList(e.dataTransfer.files);
  }
});

async function init() {
  try {
    const savedSender = localStorage.getItem("xolen_lan_sender");
    const senderEl = document.getElementById("senderName");
    if (savedSender && senderEl) senderEl.value = savedSender;
  } catch {}
  try {
    const metaRes = await fetch("/api/meta");
    if (metaRes.ok) {
      const meta = await metaRes.json();
      pinProtected = Boolean(meta.pin_protected);
    }
  } catch {
    pinProtected = false;
  }

  let savedPin = "";
  try { savedPin = sessionStorage.getItem(PIN_KEY) || ""; } catch {}

  if (pinProtected) {
    if (savedPin) {
      try {
        const res = await fetch(`/api/list?path=&pin=${encodeURIComponent(savedPin)}`);
        if (res.ok) {
          activePin = savedPin;
          currentItems = await res.json();
          showApp();
          renderBreadcrumbs();
          renderItems();
          return;
        }
      } catch {}
    }
    showLock("");
    return;
  }

  showApp();
  load("");
}

init();
</script>
</body>
</html>"##;
