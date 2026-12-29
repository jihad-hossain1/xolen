use std::path::Path;
use std::sync::Arc;

use tauri::{Emitter, Manager, State};
use tokio_util::sync::CancellationToken;

use xolen_core::config::store::{load_config, save_config, AppConfig};
use xolen_core::error::XolenResult;
use xolen_core::jobs::manager::{ConflictStrategy, JobKind, JobManager, JobProgress};
use xolen_core::platform::{init_app_paths, AppPaths, PlatformCapabilities};
use xolen_core::services::app_manager::{
    launch_linux_app, list_apps_for_file, list_linux_apps, open_file_with_exec, uninstall_app,
    DesktopAppMatch, LinuxAppInfo,
};
use xolen_core::services::dev_cleanup::{
    list_container_images, prune_container_images, remove_container_image, scan_dev_cleanup,
    CleanupItem, ContainerScanResult,
};
use xolen_core::services::disk_map::{
    list_disk_overview_targets, scan_disk_map, scan_disk_overview_dir, DiskNode, DiskUsageItem,
    DiskUsageTarget,
};
use xolen_core::services::file_viewer::{
    load_subtitle_as_vtt, read_file_base64, read_hex_chunk, read_text_file, write_text_file,
    HexChunk, TextFileContent,
};
use xolen_core::services::git_explorer::{
    git_checkout_branch, git_commit_diff, inspect_git_repo, GitRepoSummary,
};
use xolen_core::services::lan_network::{
    detect_firewall_status, discover_mdns_peers, execute_firewall_action, list_local_interfaces,
    list_passive_neighbors, scan_lan_subnet, FirewallStatus, LanPeerInfo, NetworkInterfaceInfo,
};
use xolen_core::services::lan_server::{
    LanClientEvent, LanServerManager, LanServerStartOptions, LanServerStatus, LanUploadEvent,
    PortCheckResult, DEFAULT_SERVER_ID,
};
use xolen_core::services::pty_manager::PtyManager;
use xolen_core::services::sftp_client::{
    sftp_delete, sftp_download, sftp_list_dir, sftp_mkdir, sftp_upload, test_ssh_connection,
    SftpListResult, SftpTransferSummary,
};
use xolen_core::services::sqlite_reader::{
    list_tables, query_table_page, SqlitePageResult, SqliteTableInfo,
};
use xolen_core::services::ssh_keychain::{
    delete_managed_key, export_key_to_dir, generate_ssh_keypair, inspect_ssh_key,
    read_key_bundle, write_managed_key, GeneratedSshKeypair, ImportedKeyBundle, ManagedKeyPaths,
    SshKeyInspection,
};
use xolen_core::services::ssh_shell::{
    list_installed_terminals, list_local_ssh_keys, load_ssh_workspace,
    open_external_ssh_terminal, open_local_terminal_here, run_local_command,
    run_ssh_command, run_ssh_host_command, save_ssh_workspace, SshExecResult,
    SshHostExecOptions, SshWorkspaceData,
};
use xolen_core::services::thumbnails::{
    get_image_dimensions, get_image_thumbnail_data_uri, ImageDimensions,
};
use xolen_core::services::updater::{
    check_for_updates, detect_package_kind, download_update, install_update_package,
    send_install_ping, InstallPingPayload, UpdateCheckResult, UpdateDownloadProgress,
    UpdateInstallOutcome,
};
use xolen_core::services::vault::{VaultEntry, VaultInitResult, VaultService, VaultStatus};
use xolen_core::tools::batch_rename::{
    apply_batch_rename, preview_batch_rename, BatchRenamePreviewItem, BatchRenameRule,
};
use xolen_core::tools::search::{
    search_files_streaming, SearchHit, SearchProgressEvent, SearchQuery,
};
use xolen_core::vfs::archive::{
    change_archive_password, create_archive, delete_from_zip, detect_archive_tools,
    extract_archive_with_password, ArchiveCreateOptions, ArchiveToolStatus,
};
use xolen_core::vfs::drives::{list_drives, unmount_drive, DriveInfo};
use xolen_core::vfs::local::{
    clear_default_app_handler, home_dir_path, list_trash_entries, open_installer,
    open_with_system_app,
    purge_trash_entries, query_default_app, restore_trash_entries, set_permissions,
    MimeHandlerInfo, TrashEntry,
};
use xolen_core::vfs::root_helper::{
    is_windows_admin, relaunch_as_admin, root_chmod, root_copy, root_delete, root_mkdir, root_move,
    RootSession,
};
use xolen_core::vfs::{deduplicate_delete_uris, BatchDeleteFailure, BatchDeleteResult, ListOptions, VfsEntry, VfsRouter};

pub struct AppState {
    pub vfs: Arc<VfsRouter>,
    pub jobs: Arc<JobManager>,
    pub vault: Arc<VaultService>,
    pub lan_server: Arc<LanServerManager>,
    pub root: Arc<RootSession>,
    pub pty: Arc<PtyManager>,
    pub searches: Arc<std::sync::Mutex<std::collections::HashMap<String, CancellationToken>>>,
}

#[tauri::command]
fn root_status(state: State<'_, AppState>) -> bool {
    state.root.is_unlocked()
}

#[tauri::command]
async fn root_unlock(state: State<'_, AppState>, password: String) -> XolenResult<()> {
    let root = Arc::clone(&state.root);
    tokio::task::spawn_blocking(move || root.unlock(password))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
fn root_lock(state: State<'_, AppState>) {
    state.root.lock();
}

#[tauri::command]
fn is_app_elevated(state: State<'_, AppState>) -> bool {
    if cfg!(target_os = "windows") {
        is_windows_admin()
    } else {
        state.root.is_unlocked()
    }
}

#[tauri::command]
fn relaunch_elevated(app: tauri::AppHandle) -> XolenResult<()> {
    relaunch_as_admin()?;
    app.exit(0);
    Ok(())
}

#[tauri::command]
fn get_platform_capabilities() -> PlatformCapabilities {
    PlatformCapabilities::current()
}

#[tauri::command]
async fn get_home_dir() -> String {
    home_dir_path().to_string_lossy().to_string()
}

#[tauri::command]
async fn vfs_list_dir(
    state: State<'_, AppState>,
    uri: String,
    options: ListOptions,
) -> XolenResult<Vec<VfsEntry>> {
    state.vfs.list_dir(&uri, &options).await
}

#[tauri::command]
async fn vfs_stat(state: State<'_, AppState>, uri: String) -> XolenResult<VfsEntry> {
    state.vfs.stat(&uri).await
}

#[tauri::command]
async fn vfs_create_dir(
    state: State<'_, AppState>,
    uri: String,
    use_root: Option<bool>,
) -> XolenResult<()> {
    if use_root.unwrap_or(false) {
        let root = Arc::clone(&state.root);
        let path = uri.strip_prefix("file://").unwrap_or(&uri).to_string();
        return tokio::task::spawn_blocking(move || root_mkdir(&root, Path::new(&path)))
            .await
            .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?;
    }
    state.vfs.create_dir(&uri).await
}

#[tauri::command]
async fn vfs_create_file(state: State<'_, AppState>, uri: String) -> XolenResult<()> {
    state.vfs.create_file(&uri).await
}

#[tauri::command]
async fn vfs_rename(
    state: State<'_, AppState>,
    from_uri: String,
    to_uri: String,
    use_root: Option<bool>,
) -> XolenResult<()> {
    if use_root.unwrap_or(false) {
        let root = Arc::clone(&state.root);
        let src = from_uri.strip_prefix("file://").unwrap_or(&from_uri).to_string();
        let dst = to_uri.strip_prefix("file://").unwrap_or(&to_uri).to_string();
        return tokio::task::spawn_blocking(move || {
            root_move(&root, Path::new(&src), Path::new(&dst))
        })
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?;
    }
    state.vfs.rename(&from_uri, &to_uri).await
}

#[tauri::command]
async fn vfs_delete(
    state: State<'_, AppState>,
    uris: Vec<String>,
    permanent: bool,
    use_root: Option<bool>,
) -> XolenResult<()> {
    if use_root.unwrap_or(false) {
        let root = Arc::clone(&state.root);
        return tokio::task::spawn_blocking(move || {
            for uri in uris {
                let p = uri.strip_prefix("file://").unwrap_or(&uri);
                root_delete(&root, Path::new(p))?;
            }
            Ok(())
        })
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?;
    }
    for uri in uris {
        state.vfs.delete(&uri, permanent).await?;
    }
    Ok(())
}

#[tauri::command]
async fn vfs_delete_batch(
    state: State<'_, AppState>,
    uris: Vec<String>,
    permanent: bool,
    use_root: Option<bool>,
) -> XolenResult<BatchDeleteResult> {
    if use_root.unwrap_or(false) {
        let root = Arc::clone(&state.root);
        let deduped = deduplicate_delete_uris(&uris);
        return tokio::task::spawn_blocking(move || {
            let mut out = BatchDeleteResult::default();
            for uri in deduped {
                let p = uri.strip_prefix("file://").unwrap_or(&uri);
                match root_delete(&root, Path::new(p)) {
                    Ok(()) => out.succeeded.push(uri),
                    Err(err) => out.failed.push(BatchDeleteFailure {
                        uri,
                        error: err.to_string(),
                    }),
                }
            }
            out
        })
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()));
    }
    Ok(state.vfs.delete_batch(&uris, permanent).await)
}

#[tauri::command]
async fn vfs_set_permissions(
    state: State<'_, AppState>,
    path: String,
    octal_mode: String,
    use_root: Option<bool>,
) -> XolenResult<()> {
    if use_root.unwrap_or(false) {
        let root = Arc::clone(&state.root);
        return tokio::task::spawn_blocking(move || {
            root_chmod(&root, Path::new(&path), &octal_mode)
        })
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?;
    }
    let parsed = u32::from_str_radix(octal_mode.trim_start_matches('0'), 8)
        .or_else(|_| u32::from_str_radix(&octal_mode, 8))
        .map_err(|e| xolen_core::error::XolenError::InvalidArgument(e.to_string()))?;
    set_permissions(Path::new(&path), parsed)
}

#[tauri::command]
async fn vfs_open_system(path: String) -> XolenResult<()> {
    open_with_system_app(Path::new(&path))
}

#[tauri::command]
async fn vfs_open_installer(path: String) -> XolenResult<()> {
    open_installer(Path::new(&path))
}

#[tauri::command]
async fn vfs_query_mime(path: String) -> XolenResult<MimeHandlerInfo> {
    query_default_app(Path::new(&path))
}

#[tauri::command]
async fn vfs_clear_default_app(mime_type: String) -> XolenResult<bool> {
    clear_default_app_handler(&mime_type)
}

#[tauri::command]
async fn list_system_drives() -> XolenResult<Vec<DriveInfo>> {
    list_drives()
}

#[tauri::command]
async fn unmount_system_drive(device_path: String) -> XolenResult<()> {
    unmount_drive(&device_path)
}

#[tauri::command]
async fn trash_list() -> XolenResult<Vec<TrashEntry>> {
    list_trash_entries()
}

#[tauri::command]
async fn trash_restore(ids: Vec<String>) -> XolenResult<usize> {
    restore_trash_entries(&ids)
}

#[tauri::command]
async fn trash_purge(ids: Vec<String>) -> XolenResult<usize> {
    purge_trash_entries(&ids)
}

#[tauri::command]
async fn job_start_transfer(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    kind: JobKind,
    sources: Vec<String>,
    destination_dir: String,
    conflict: ConflictStrategy,
    use_root: Option<bool>,
) -> XolenResult<String> {
    if use_root.unwrap_or(false) {
        let root = Arc::clone(&state.root);
        return tokio::task::spawn_blocking(move || {
            let dest = Path::new(&destination_dir);
            for s in &sources {
                let src = Path::new(s);
                let target = dest.join(src.file_name().unwrap_or_default());
                match kind {
                    JobKind::Copy => root_copy(&root, src, &target)?,
                    JobKind::Move => root_move(&root, src, &target)?,
                    JobKind::Delete => root_delete(&root, src)?,
                }
            }
            Ok("root-op".to_string())
        })
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?;
    }

    let handle = app.clone();
    let id = state.jobs.start_transfer(
        kind,
        sources,
        destination_dir,
        conflict,
        Arc::new(move |progress: JobProgress| {
            let _ = handle.emit("job:progress", &progress);
        }),
    );
    Ok(id)
}

#[tauri::command]
fn job_list(state: State<'_, AppState>) -> Vec<JobProgress> {
    state.jobs.list_jobs()
}

#[tauri::command]
fn job_cancel(state: State<'_, AppState>, id: String) -> bool {
    state.jobs.cancel_job(&id)
}

#[tauri::command]
fn job_clear_finished(state: State<'_, AppState>) {
    state.jobs.clear_finished();
}

#[tauri::command]
async fn tool_batch_rename_preview(
    paths: Vec<String>,
    rule: BatchRenameRule,
) -> XolenResult<Vec<BatchRenamePreviewItem>> {
    preview_batch_rename(&paths, &rule)
}

#[tauri::command]
async fn tool_batch_rename_apply(
    paths: Vec<String>,
    rule: BatchRenameRule,
) -> XolenResult<usize> {
    apply_batch_rename(&paths, &rule)
}

#[tauri::command]
async fn tool_search(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    query: SearchQuery,
    search_id: Option<String>,
) -> XolenResult<Vec<SearchHit>> {
    let sid = search_id.unwrap_or_else(|| {
        static NEXT_SEARCH_ID: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        format!(
            "srch-{}",
            NEXT_SEARCH_ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
        )
    });
    let token = CancellationToken::new();
    {
        let mut map = state.searches.lock().unwrap();
        map.insert(sid.clone(), token.clone());
    }
    let app_handle = app.clone();
    let on_progress = Arc::new(move |evt: SearchProgressEvent| {
        let _ = app_handle.emit("search:progress", evt);
    });
    let result = search_files_streaming(sid.clone(), query, token, Some(on_progress)).await;
    state.searches.lock().unwrap().remove(&sid);
    result
}

#[tauri::command]
fn tool_search_cancel(state: State<'_, AppState>, search_id: String) {
    if let Some(token) = state.searches.lock().unwrap().remove(&search_id) {
        token.cancel();
    }
}

#[tauri::command]
async fn updater_package_kind() -> XolenResult<String> {
    tokio::task::spawn_blocking(detect_package_kind)
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))
}

#[tauri::command]
async fn updater_check(current_version: String) -> XolenResult<UpdateCheckResult> {
    check_for_updates(&current_version).await
}

#[tauri::command]
async fn updater_download(
    app: tauri::AppHandle,
    url: String,
    file_name: String,
    expected_sha256: Option<String>,
) -> XolenResult<String> {
    let app_handle = app.clone();
    let on_progress = Arc::new(move |evt: UpdateDownloadProgress| {
        let _ = app_handle.emit("updater:progress", evt);
    });
    let path = download_update(&url, &file_name, expected_sha256.as_deref(), Some(on_progress)).await?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
async fn updater_install(file_path: String, package_kind: String) -> XolenResult<UpdateInstallOutcome> {
    tokio::task::spawn_blocking(move || install_update_package(Path::new(&file_path), &package_kind))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn updater_ping(ping_url: String, payload: InstallPingPayload) -> XolenResult<()> {
    send_install_ping(&ping_url, payload).await
}

#[tauri::command]
async fn config_load() -> AppConfig {
    load_config()
}

#[tauri::command]
async fn config_save(config: AppConfig) -> XolenResult<()> {
    save_config(&config)
}

// --- Phase 2: Archives & Built-in Viewers ---

#[tauri::command]
fn archive_tool_status() -> ArchiveToolStatus {
    detect_archive_tools()
}

#[tauri::command]
async fn archive_create(
    sources: Vec<String>,
    output_path: String,
    options: ArchiveCreateOptions,
) -> XolenResult<usize> {
    tokio::task::spawn_blocking(move || create_archive(&sources, Path::new(&output_path), &options))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn archive_extract(
    archive_path: String,
    internal_prefix: Option<String>,
    dest_dir: String,
    password: Option<String>,
) -> XolenResult<usize> {
    tokio::task::spawn_blocking(move || {
        extract_archive_with_password(
            Path::new(&archive_path),
            internal_prefix.as_deref(),
            Path::new(&dest_dir),
            password.as_deref(),
        )
    })
    .await
    .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn archive_change_password(
    archive_path: String,
    old_password: Option<String>,
    new_password: Option<String>,
) -> XolenResult<usize> {
    tokio::task::spawn_blocking(move || {
        change_archive_password(
            Path::new(&archive_path),
            old_password.as_deref(),
            new_password.as_deref(),
        )
    })
    .await
    .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn archive_delete_zip_entries(
    archive_path: String,
    internal_paths: Vec<String>,
) -> XolenResult<usize> {
    tokio::task::spawn_blocking(move || delete_from_zip(Path::new(&archive_path), &internal_paths))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn viewer_read_text(
    state: State<'_, AppState>,
    uri: String,
    max_bytes: Option<usize>,
) -> XolenResult<TextFileContent> {
    read_text_file(&state.vfs, &uri, max_bytes.unwrap_or(2 * 1024 * 1024)).await
}

#[tauri::command]
async fn viewer_write_text(path: String, content: String) -> XolenResult<()> {
    write_text_file(Path::new(&path), &content)
}

#[tauri::command]
async fn viewer_read_hex_chunk(
    state: State<'_, AppState>,
    uri: String,
    offset: u64,
    length: usize,
) -> XolenResult<HexChunk> {
    read_hex_chunk(&state.vfs, &uri, offset, length).await
}

#[tauri::command]
async fn viewer_read_base64(
    state: State<'_, AppState>,
    uri: String,
    max_bytes: Option<usize>,
) -> XolenResult<String> {
    read_file_base64(&state.vfs, &uri, max_bytes.unwrap_or(50 * 1024 * 1024)).await
}

#[tauri::command]
async fn viewer_load_subtitle_vtt(path: String) -> XolenResult<String> {
    load_subtitle_as_vtt(Path::new(&path))
}

#[tauri::command]
async fn viewer_sqlite_tables(path: String) -> XolenResult<Vec<SqliteTableInfo>> {
    tokio::task::spawn_blocking(move || list_tables(Path::new(&path)))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn viewer_sqlite_page(
    path: String,
    table: String,
    limit: i64,
    offset: i64,
) -> XolenResult<SqlitePageResult> {
    tokio::task::spawn_blocking(move || query_table_page(Path::new(&path), &table, limit, offset))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn viewer_get_thumbnail(path: String, max_dim: Option<u32>) -> XolenResult<String> {
    tokio::task::spawn_blocking(move || {
        get_image_thumbnail_data_uri(Path::new(&path), max_dim.unwrap_or(96))
    })
    .await
    .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn viewer_get_image_dimensions(path: String) -> XolenResult<ImageDimensions> {
    tokio::task::spawn_blocking(move || get_image_dimensions(Path::new(&path)))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

// --- Phase 3: Disk Map, Encrypted Vault, App Manager, Git ---

#[tauri::command]
async fn tool_disk_map(root_path: String, max_depth: Option<usize>) -> XolenResult<DiskNode> {
    scan_disk_map(root_path, max_depth.unwrap_or(4)).await
}

#[tauri::command]
fn tool_disk_overview_targets() -> XolenResult<Vec<DiskUsageTarget>> {
    list_disk_overview_targets()
}

#[tauri::command]
async fn tool_disk_overview_scan_dir(
    path: String,
    group: String,
    name: String,
) -> XolenResult<DiskUsageItem> {
    scan_disk_overview_dir(path, group, name).await
}

#[tauri::command]
async fn cleanup_scan(root_path: String) -> XolenResult<Vec<CleanupItem>> {
    tokio::task::spawn_blocking(move || scan_dev_cleanup(Path::new(&root_path)))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn container_list_images() -> XolenResult<ContainerScanResult> {
    tokio::task::spawn_blocking(list_container_images)
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn container_remove_image(runtime: String, image_id: String) -> XolenResult<String> {
    tokio::task::spawn_blocking(move || remove_container_image(&runtime, &image_id))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn container_prune_images(runtime: String) -> XolenResult<String> {
    tokio::task::spawn_blocking(move || prune_container_images(&runtime))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
fn vault_status(state: State<'_, AppState>) -> VaultStatus {
    state.vault.status()
}

#[tauri::command]
async fn vault_init(state: State<'_, AppState>, password: String) -> XolenResult<VaultInitResult> {
    state.vault.init(&password)
}

#[tauri::command]
async fn vault_unlock(state: State<'_, AppState>, password: String) -> XolenResult<VaultStatus> {
    state.vault.unlock(&password)
}

#[tauri::command]
async fn vault_change_password(
    state: State<'_, AppState>,
    current_password: String,
    new_password: String,
) -> XolenResult<VaultStatus> {
    state.vault.change_password(&current_password, &new_password)
}

#[tauri::command]
async fn vault_regenerate_recovery_key(state: State<'_, AppState>) -> XolenResult<String> {
    state.vault.regenerate_recovery_key()
}

#[tauri::command]
async fn vault_recover_with_key(
    state: State<'_, AppState>,
    recovery_key: String,
    new_password: String,
) -> XolenResult<VaultStatus> {
    state.vault.recover_with_key(&recovery_key, &new_password)
}

#[tauri::command]
async fn vault_reset(state: State<'_, AppState>) -> XolenResult<VaultStatus> {
    state.vault.reset_vault()
}

#[tauri::command]
fn vault_lock(state: State<'_, AppState>) -> VaultStatus {
    state.vault.lock()
}

#[tauri::command]
async fn vault_list(state: State<'_, AppState>) -> XolenResult<Vec<VaultEntry>> {
    state.vault.list_entries()
}

#[tauri::command]
async fn vault_add_files(
    state: State<'_, AppState>,
    paths: Vec<String>,
    delete_originals: bool,
) -> XolenResult<Vec<VaultEntry>> {
    let vault = Arc::clone(&state.vault);
    tokio::task::spawn_blocking(move || vault.add_files(&paths, delete_originals))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn vault_extract_file(
    state: State<'_, AppState>,
    id: String,
    dest_dir: String,
) -> XolenResult<String> {
    let vault = Arc::clone(&state.vault);
    tokio::task::spawn_blocking(move || vault.extract_file(&id, Path::new(&dest_dir)))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn vault_delete_file(state: State<'_, AppState>, id: String) -> XolenResult<()> {
    state.vault.delete_file(&id)
}

#[tauri::command]
async fn apps_list(include_system: bool) -> Vec<LinuxAppInfo> {
    tokio::task::spawn_blocking(move || list_linux_apps(include_system))
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn apps_launch(app: LinuxAppInfo) -> XolenResult<()> {
    launch_linux_app(&app)
}

#[tauri::command]
async fn apps_uninstall(app: LinuxAppInfo) -> XolenResult<()> {
    tokio::task::spawn_blocking(move || uninstall_app(&app))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn apps_for_file(path: String) -> XolenResult<Vec<DesktopAppMatch>> {
    tokio::task::spawn_blocking(move || list_apps_for_file(Path::new(&path)))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn apps_open_file_with(exec: String, path: String) -> XolenResult<()> {
    open_file_with_exec(&exec, Path::new(&path))
}

#[tauri::command]
async fn git_inspect(path: String) -> XolenResult<GitRepoSummary> {
    tokio::task::spawn_blocking(move || inspect_git_repo(Path::new(&path)))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn git_commit_diff_cmd(repo_root: String, commit_hash: String) -> XolenResult<String> {
    tokio::task::spawn_blocking(move || git_commit_diff(Path::new(&repo_root), &commit_hash))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
async fn git_checkout_branch_cmd(repo_root: String, branch: String) -> XolenResult<()> {
    tokio::task::spawn_blocking(move || git_checkout_branch(Path::new(&repo_root), &branch))
        .await
        .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

// --- Phase 4: LAN Web Server, Remote VFS, DLNA, Cloud & SSH Shell ---

#[tauri::command]
fn lan_server_list(state: State<'_, AppState>) -> Vec<LanServerStatus> {
    state.lan_server.list_statuses()
}

#[tauri::command]
fn lan_server_status(state: State<'_, AppState>, server_id: Option<String>) -> LanServerStatus {
    state
        .lan_server
        .status(server_id.as_deref().unwrap_or(DEFAULT_SERVER_ID))
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn lan_server_start(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    server_id: Option<String>,
    name: Option<String>,
    root_dir: String,
    port: u16,
    bind_ip: Option<String>,
    pin: Option<String>,
    exclude_hidden: Option<bool>,
    allowed_ips: Option<Vec<String>>,
    allow_localhost: Option<bool>,
    mdns_enabled: Option<bool>,
) -> XolenResult<LanServerStatus> {
    let upload_handle = app.clone();
    let on_upload = std::sync::Arc::new(move |evt: LanUploadEvent| {
        let _ = upload_handle.emit("lan:upload", evt);
    });
    let client_handle = app.clone();
    let on_client = std::sync::Arc::new(move |evt: LanClientEvent| {
        let _ = client_handle.emit("lan:client", evt);
    });
    state
        .lan_server
        .start(
            LanServerStartOptions {
                id: server_id.unwrap_or_else(|| DEFAULT_SERVER_ID.to_string()),
                name: name.unwrap_or_else(|| "LAN Server".to_string()),
                root_dir: std::path::PathBuf::from(root_dir),
                port,
                bind_ip,
                pin,
                exclude_hidden: exclude_hidden.unwrap_or(true),
                allowed_ips: allowed_ips.unwrap_or_default(),
                allow_localhost: allow_localhost.unwrap_or(true),
                mdns_enabled,
            },
            Some(on_upload),
            Some(on_client),
        )
        .await
}

#[tauri::command]
fn lan_server_update_access(
    state: State<'_, AppState>,
    server_id: Option<String>,
    allowed_ips: Vec<String>,
    allow_localhost: bool,
) -> XolenResult<LanServerStatus> {
    state.lan_server.update_access_control(
        server_id.as_deref().unwrap_or(DEFAULT_SERVER_ID),
        allowed_ips,
        allow_localhost,
    )
}

#[tauri::command]
fn lan_server_set_mdns(
    state: State<'_, AppState>,
    server_id: Option<String>,
    enabled: bool,
) -> LanServerStatus {
    state
        .lan_server
        .set_mdns_enabled(server_id.as_deref().unwrap_or(DEFAULT_SERVER_ID), enabled)
}

#[tauri::command]
fn lan_server_clients(state: State<'_, AppState>, server_id: Option<String>) -> Vec<LanClientEvent> {
    state
        .lan_server
        .recent_clients(server_id.as_deref().unwrap_or(DEFAULT_SERVER_ID))
}

#[tauri::command]
fn lan_server_clear_clients(state: State<'_, AppState>, server_id: Option<String>) {
    state
        .lan_server
        .clear_clients(server_id.as_deref().unwrap_or(DEFAULT_SERVER_ID));
}

#[tauri::command]
fn lan_server_list_interfaces() -> Vec<NetworkInterfaceInfo> {
    list_local_interfaces()
}

#[tauri::command]
async fn lan_server_list_neighbors() -> Vec<LanPeerInfo> {
    tauri::async_runtime::spawn_blocking(list_passive_neighbors)
        .await
        .unwrap_or_default()
}

#[tauri::command]
async fn lan_server_discover_mdns(timeout_ms: Option<u64>) -> Vec<LanPeerInfo> {
    discover_mdns_peers(timeout_ms.unwrap_or(1000)).await
}

#[tauri::command]
async fn lan_server_scan_lan(target_ip: Option<String>) -> Vec<LanPeerInfo> {
    scan_lan_subnet(target_ip.as_deref()).await
}

#[tauri::command]
fn lan_server_firewall_status(
    port: u16,
    bind_ip: String,
    allowed_ips: Vec<String>,
) -> FirewallStatus {
    detect_firewall_status(port, &bind_ip, &allowed_ips)
}

#[tauri::command]
async fn lan_server_firewall_action(
    action: String,
    port: u16,
    bind_ip: String,
    allowed_ips: Vec<String>,
) -> XolenResult<String> {
    tauri::async_runtime::spawn_blocking(move || {
        execute_firewall_action(&action, port, &bind_ip, &allowed_ips)
    })
    .await
    .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
fn lan_server_uploads(state: State<'_, AppState>, server_id: Option<String>) -> Vec<LanUploadEvent> {
    state
        .lan_server
        .recent_uploads(server_id.as_deref().unwrap_or(DEFAULT_SERVER_ID))
}

#[tauri::command]
fn lan_server_clear_uploads(state: State<'_, AppState>, server_id: Option<String>) {
    state
        .lan_server
        .clear_uploads(server_id.as_deref().unwrap_or(DEFAULT_SERVER_ID));
}

#[tauri::command]
fn lan_server_stop(state: State<'_, AppState>, server_id: Option<String>) -> LanServerStatus {
    state
        .lan_server
        .stop(server_id.as_deref().unwrap_or(DEFAULT_SERVER_ID))
}

#[tauri::command]
fn lan_server_stop_all(state: State<'_, AppState>) {
    state.lan_server.stop_all();
}

#[tauri::command]
fn lan_server_check_port(
    state: State<'_, AppState>,
    port: u16,
    bind_ip: Option<String>,
    server_id: Option<String>,
) -> PortCheckResult {
    state
        .lan_server
        .check_port(port, bind_ip.as_deref(), server_id.as_deref())
}

#[tauri::command]
async fn ssh_exec_command(
    host: String,
    port: Option<u16>,
    username: Option<String>,
    command: String,
) -> XolenResult<SshExecResult> {
    run_ssh_command(host, port, username, command).await
}

#[tauri::command]
fn ssh_workspace_load() -> SshWorkspaceData {
    load_ssh_workspace()
}

#[tauri::command]
fn ssh_workspace_save(data: SshWorkspaceData) -> XolenResult<()> {
    save_ssh_workspace(&data)
}

#[tauri::command]
fn ssh_list_local_keys() -> Vec<String> {
    list_local_ssh_keys()
}

#[tauri::command]
fn ssh_key_inspect(
    private_key: Option<String>,
    passphrase: Option<String>,
    public_key: Option<String>,
    certificate: Option<String>,
) -> SshKeyInspection {
    inspect_ssh_key(
        private_key.as_deref(),
        passphrase.as_deref(),
        public_key.as_deref(),
        certificate.as_deref(),
    )
}

#[tauri::command]
async fn ssh_key_generate(
    algorithm: String,
    comment: String,
    passphrase: Option<String>,
) -> XolenResult<GeneratedSshKeypair> {
    tokio::task::spawn_blocking(move || {
        generate_ssh_keypair(&algorithm, &comment, passphrase.as_deref())
    })
    .await
    .map_err(|e| xolen_core::error::XolenError::CommandFailed(e.to_string()))?
}

#[tauri::command]
fn ssh_key_save_managed(
    id: String,
    private_key: Option<String>,
    public_key: Option<String>,
    certificate: Option<String>,
) -> XolenResult<ManagedKeyPaths> {
    write_managed_key(
        &id,
        private_key.as_deref(),
        public_key.as_deref(),
        certificate.as_deref(),
    )
}

#[tauri::command]
fn ssh_key_read_bundle(
    key_path: String,
    certificate_path: Option<String>,
) -> XolenResult<ImportedKeyBundle> {
    read_key_bundle(&key_path, certificate_path.as_deref())
}

#[tauri::command]
fn ssh_key_delete_managed(id: String) -> XolenResult<()> {
    delete_managed_key(&id)
}

#[tauri::command]
fn ssh_key_export(
    dest_dir: String,
    base_name: String,
    private_key: Option<String>,
    public_key: Option<String>,
    certificate: Option<String>,
) -> XolenResult<ManagedKeyPaths> {
    export_key_to_dir(
        &dest_dir,
        &base_name,
        private_key.as_deref(),
        public_key.as_deref(),
        certificate.as_deref(),
    )
}

#[tauri::command]
async fn ssh_exec_host(opts: SshHostExecOptions) -> XolenResult<SshExecResult> {
    run_ssh_host_command(opts).await
}

#[tauri::command]
async fn ssh_exec_local(command: String, cwd: Option<String>) -> XolenResult<SshExecResult> {
    run_local_command(command, cwd).await
}

#[tauri::command]
fn ssh_open_external(opts: SshHostExecOptions) -> XolenResult<()> {
    open_external_ssh_terminal(&opts)
}

#[tauri::command]
fn open_local_terminal_here_cmd(dir: String, custom_command: Option<String>) -> XolenResult<()> {
    open_local_terminal_here(&dir, custom_command.as_deref())
}

#[tauri::command]
fn list_installed_terminals_cmd() -> Vec<String> {
    list_installed_terminals()
}

#[tauri::command]
async fn ssh_test_connection(opts: SshHostExecOptions) -> XolenResult<()> {
    test_ssh_connection(&opts).await
}

#[derive(serde::Serialize, Clone)]
struct PtyOutputEvent {
    session_id: String,
    data: String,
}

#[derive(serde::Serialize, Clone)]
struct PtyExitEvent {
    session_id: String,
    exit_code: i32,
}

#[tauri::command]
fn pty_start_local(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    session_id: String,
    cols: u16,
    rows: u16,
    cwd: Option<String>,
) -> XolenResult<()> {
    let sid_out = session_id.clone();
    let sid_exit = session_id.clone();
    let app_out = app.clone();
    let app_exit = app;
    state.pty.start_local(
        session_id,
        cols,
        rows,
        cwd,
        move |data| {
            let _ = app_out.emit(
                "pty-output",
                PtyOutputEvent {
                    session_id: sid_out.clone(),
                    data,
                },
            );
        },
        move |exit_code| {
            let _ = app_exit.emit(
                "pty-exit",
                PtyExitEvent {
                    session_id: sid_exit.clone(),
                    exit_code,
                },
            );
        },
    )
}

#[tauri::command]
async fn pty_start_ssh(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    session_id: String,
    cols: u16,
    rows: u16,
    opts: SshHostExecOptions,
    startup_command: Option<String>,
) -> XolenResult<()> {
    let sid_out = session_id.clone();
    let sid_exit = session_id.clone();
    let app_out = app.clone();
    let app_exit = app;
    state.pty.start_ssh(
        session_id,
        cols,
        rows,
        opts,
        startup_command,
        move |data| {
            let _ = app_out.emit(
                "pty-output",
                PtyOutputEvent {
                    session_id: sid_out.clone(),
                    data,
                },
            );
        },
        move |exit_code| {
            let _ = app_exit.emit(
                "pty-exit",
                PtyExitEvent {
                    session_id: sid_exit.clone(),
                    exit_code,
                },
            );
        },
    )
}

#[tauri::command]
fn pty_write(state: State<'_, AppState>, session_id: String, data: String) -> XolenResult<()> {
    state.pty.write(&session_id, &data)
}

#[tauri::command]
fn pty_resize(
    state: State<'_, AppState>,
    session_id: String,
    cols: u16,
    rows: u16,
) -> XolenResult<()> {
    state.pty.resize(&session_id, cols, rows)
}

#[tauri::command]
fn pty_close(state: State<'_, AppState>, session_id: String) -> XolenResult<()> {
    state.pty.close(&session_id)
}

#[tauri::command]
async fn sftp_host_list(
    opts: SshHostExecOptions,
    remote_path: String,
) -> XolenResult<SftpListResult> {
    sftp_list_dir(opts, remote_path).await
}

#[tauri::command]
async fn sftp_host_upload(
    app: tauri::AppHandle,
    opts: SshHostExecOptions,
    local_paths: Vec<String>,
    remote_dir: String,
) -> XolenResult<SftpTransferSummary> {
    sftp_upload(opts, local_paths, remote_dir, move |progress| {
        let _ = app.emit("sftp-progress", progress);
    })
    .await
}

#[tauri::command]
async fn sftp_host_download(
    app: tauri::AppHandle,
    opts: SshHostExecOptions,
    remote_paths: Vec<String>,
    local_dir: String,
) -> XolenResult<SftpTransferSummary> {
    sftp_download(opts, remote_paths, local_dir, move |progress| {
        let _ = app.emit("sftp-progress", progress);
    })
    .await
}

#[tauri::command]
async fn sftp_host_mkdir(opts: SshHostExecOptions, remote_path: String) -> XolenResult<()> {
    sftp_mkdir(opts, remote_path).await
}

#[tauri::command]
async fn sftp_host_delete(
    opts: SshHostExecOptions,
    remote_path: String,
    is_dir: bool,
) -> XolenResult<()> {
    sftp_delete(opts, remote_path, is_dir).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let resolver = app.path();
            let fallback_base = std::env::temp_dir().join("xolen");
            let config_dir = resolver
                .app_config_dir()
                .unwrap_or_else(|_| fallback_base.clone());
            let data_dir = resolver
                .app_data_dir()
                .unwrap_or_else(|_| fallback_base.clone());
            let cache_dir = resolver
                .app_cache_dir()
                .unwrap_or_else(|_| fallback_base);
            let home_dir = if cfg!(target_os = "android") {
                std::path::PathBuf::from("/storage/emulated/0")
            } else if cfg!(target_os = "ios") {
                resolver
                    .document_dir()
                    .or_else(|_| resolver.app_data_dir())
                    .unwrap_or_else(|_| std::env::temp_dir())
            } else {
                resolver
                    .home_dir()
                    .unwrap_or_else(|_| std::env::temp_dir())
            };

            init_app_paths(AppPaths {
                home_dir,
                config_dir,
                data_dir,
                cache_dir,
            });

            app.manage(AppState {
                vfs: Arc::new(VfsRouter::with_default_providers()),
                jobs: Arc::new(JobManager::new()),
                vault: Arc::new(VaultService::default_location()),
                lan_server: Arc::new(LanServerManager::new()),
                root: Arc::new(RootSession::new()),
                pty: Arc::new(PtyManager::new()),
                searches: Arc::new(std::sync::Mutex::new(std::collections::HashMap::new())),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_platform_capabilities,
            get_home_dir,
            root_status,
            root_unlock,
            root_lock,
            is_app_elevated,
            relaunch_elevated,
            vfs_list_dir,
            vfs_stat,
            vfs_create_dir,
            vfs_create_file,
            vfs_rename,
            vfs_delete,
            vfs_delete_batch,
            vfs_set_permissions,
            vfs_open_system,
            vfs_open_installer,
            vfs_query_mime,
            vfs_clear_default_app,
            list_system_drives,
            unmount_system_drive,
            trash_list,
            trash_restore,
            trash_purge,
            job_start_transfer,
            job_list,
            job_cancel,
            job_clear_finished,
            tool_batch_rename_preview,
            tool_batch_rename_apply,
            tool_search,
            tool_search_cancel,
            updater_package_kind,
            updater_check,
            updater_download,
            updater_install,
            updater_ping,
            config_load,
            config_save,
            archive_tool_status,
            archive_create,
            archive_extract,
            archive_change_password,
            archive_delete_zip_entries,
            viewer_read_text,
            viewer_write_text,
            viewer_read_hex_chunk,
            viewer_read_base64,
            viewer_load_subtitle_vtt,
            viewer_sqlite_tables,
            viewer_sqlite_page,
            viewer_get_thumbnail,
            viewer_get_image_dimensions,
            tool_disk_map,
            tool_disk_overview_targets,
            tool_disk_overview_scan_dir,
            cleanup_scan,
            container_list_images,
            container_remove_image,
            container_prune_images,
            vault_status,
            vault_init,
            vault_unlock,
            vault_change_password,
            vault_regenerate_recovery_key,
            vault_recover_with_key,
            vault_reset,
            vault_lock,
            vault_list,
            vault_add_files,
            vault_extract_file,
            vault_delete_file,
            apps_list,
            apps_launch,
            apps_uninstall,
            apps_for_file,
            apps_open_file_with,
            git_inspect,
            git_commit_diff_cmd,
            git_checkout_branch_cmd,
            lan_server_list,
            lan_server_status,
            lan_server_start,
            lan_server_stop,
            lan_server_stop_all,
            lan_server_check_port,
            lan_server_update_access,
            lan_server_set_mdns,
            lan_server_clients,
            lan_server_clear_clients,
            lan_server_list_interfaces,
            lan_server_list_neighbors,
            lan_server_discover_mdns,
            lan_server_scan_lan,
            lan_server_firewall_status,
            lan_server_firewall_action,
            lan_server_uploads,
            lan_server_clear_uploads,
            ssh_exec_command,
            ssh_workspace_load,
            ssh_workspace_save,
            ssh_list_local_keys,
            ssh_key_inspect,
            ssh_key_generate,
            ssh_key_save_managed,
            ssh_key_read_bundle,
            ssh_key_delete_managed,
            ssh_key_export,
            ssh_exec_host,
            ssh_exec_local,
            ssh_open_external,
            open_local_terminal_here_cmd,
            list_installed_terminals_cmd,
            ssh_test_connection,
            pty_start_local,
            pty_start_ssh,
            pty_write,
            pty_resize,
            pty_close,
            sftp_host_list,
            sftp_host_upload,
            sftp_host_download,
            sftp_host_mkdir,
            sftp_host_delete,
        ])
        .run(tauri::generate_context!())
        .expect("error while running XOLEN");
}
