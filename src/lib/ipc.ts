import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  AppConfig,
  ArchiveCreateOptions,
  ArchiveToolStatus,
  BatchRenamePreviewItem,
  BatchRenameRule,
  CleanupItem,
  ConflictStrategy,
  ContainerScanResult,
  DesktopAppMatch,
  DiskNode,
  DiskUsageItem,
  DiskUsageTarget,
  DriveInfo,
  FirewallStatus,
  GeneratedSshKeypair,
  GitRepoSummary,
  HexChunk,
  ImportedKeyBundle,
  JobKind,
  JobProgress,
  LanClientEvent,
  LanPeerInfo,
  LanServerStartOptions,
  LanServerStatus,
  LanUploadEvent,
  LinuxAppInfo,
  ListOptions,
  ManagedKeyPaths,
  MimeHandlerInfo,
  NetworkInterfaceInfo,
  PlatformCapabilities,
  PortCheckResult,
  SearchHit,
  SearchProgressEvent,
  SearchQuery,
  SftpListResult,
  SftpTransferProgress,
  SftpTransferSummary,
  SqlitePageResult,
  SqliteTableInfo,
  SshExecResult,
  SshHostExecOptions,
  SshKeyInspection,
  SshWorkspaceData,
  TextFileContent,
  TrashEntry,
  UpdateCheckResult,
  UpdateDownloadProgress,
  UpdateInstallOutcome,
  InstallPingPayload,
  VaultEntry,
  VaultInitResult,
  VaultStatus,
  VfsEntry,
} from "../types/vfs";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export const ipc = {
  getPlatformCapabilities: () =>
    invoke<PlatformCapabilities>("get_platform_capabilities"),

  rootStatus: () => invoke<boolean>("root_status"),

  rootUnlock: (password: string) => invoke<void>("root_unlock", { password }),

  rootLock: () => invoke<void>("root_lock"),

  isAppElevated: () => invoke<boolean>("is_app_elevated"),

  relaunchElevated: () => invoke<void>("relaunch_elevated"),

  getHomeDir: () => invoke<string>("get_home_dir"),

  listDir: (uri: string, options: ListOptions) =>
    invoke<VfsEntry[]>("vfs_list_dir", { uri, options }),

  stat: (uri: string) => invoke<VfsEntry>("vfs_stat", { uri }),

  createDir: (uri: string, useRoot = false) =>
    invoke<void>("vfs_create_dir", { uri, useRoot }),

  createFile: (uri: string) => invoke<void>("vfs_create_file", { uri }),

  rename: (fromUri: string, toUri: string, useRoot = false) =>
    invoke<void>("vfs_rename", { fromUri, toUri, useRoot }),

  deleteItems: (uris: string[], permanent: boolean, useRoot = false) =>
    invoke<void>("vfs_delete", { uris, permanent, useRoot }),

  deleteItemsBatch: (uris: string[], permanent: boolean, useRoot = false) =>
    invoke<import("../types/vfs").BatchDeleteResult>("vfs_delete_batch", {
      uris,
      permanent,
      useRoot,
    }),

  setPermissions: (path: string, octalMode: string, useRoot = false) =>
    invoke<void>("vfs_set_permissions", { path, octalMode, useRoot }),

  openSystem: (path: string) => invoke<void>("vfs_open_system", { path }),

  openInstaller: (path: string) => invoke<void>("vfs_open_installer", { path }),

  queryMime: (path: string) => invoke<MimeHandlerInfo>("vfs_query_mime", { path }),

  clearDefaultApp: (mimeType: string) =>
    invoke<boolean>("vfs_clear_default_app", { mimeType }),

  listDrives: () => invoke<DriveInfo[]>("list_system_drives"),

  unmountDrive: (devicePath: string) =>
    invoke<void>("unmount_system_drive", { devicePath }),

  trashList: () => invoke<TrashEntry[]>("trash_list"),

  trashRestore: (ids: string[]) => invoke<number>("trash_restore", { ids }),

  trashPurge: (ids: string[]) => invoke<number>("trash_purge", { ids }),

  startTransfer: (
    kind: JobKind,
    sources: string[],
    destinationDir: string,
    conflict: ConflictStrategy = "rename",
    useRoot = false,
  ) =>
    invoke<string>("job_start_transfer", {
      kind,
      sources,
      destinationDir,
      conflict,
      useRoot,
    }),

  listJobs: () => invoke<JobProgress[]>("job_list"),

  cancelJob: (id: string) => invoke<boolean>("job_cancel", { id }),

  clearFinishedJobs: () => invoke<void>("job_clear_finished"),

  batchRenamePreview: (paths: string[], rule: BatchRenameRule) =>
    invoke<BatchRenamePreviewItem[]>("tool_batch_rename_preview", { paths, rule }),

  batchRenameApply: (paths: string[], rule: BatchRenameRule) =>
    invoke<number>("tool_batch_rename_apply", { paths, rule }),

  search: (query: SearchQuery, searchId?: string) =>
    invoke<SearchHit[]>("tool_search", { query, searchId: searchId ?? null }),

  searchCancel: (searchId: string) =>
    invoke<void>("tool_search_cancel", { searchId }),

  onSearchProgress: (cb: (event: SearchProgressEvent) => void): Promise<UnlistenFn> =>
    listen<SearchProgressEvent>("search:progress", (e) => cb(e.payload)),

  loadConfig: () => invoke<AppConfig>("config_load"),

  saveConfig: (config: AppConfig) => invoke<void>("config_save", { config }),

  onJobProgress: (cb: (progress: JobProgress) => void): Promise<UnlistenFn> => {
    if (!isTauriRuntime()) {
      return Promise.resolve(() => {});
    }
    return listen<JobProgress>("job:progress", (event) => cb(event.payload));
  },

  // --- Phase 2: Archives & Built-in Viewers ---
  assetUrl: (localPath: string) =>
    isTauriRuntime() ? convertFileSrc(localPath) : localPath,

  archiveToolStatus: () => invoke<ArchiveToolStatus>("archive_tool_status"),

  archiveCreate: (sources: string[], outputPath: string, options: ArchiveCreateOptions) =>
    invoke<number>("archive_create", { sources, outputPath, options }),

  archiveExtract: (
    archivePath: string,
    internalPrefix: string | null,
    destDir: string,
    password: string | null = null,
  ) =>
    invoke<number>("archive_extract", { archivePath, internalPrefix, destDir, password }),

  archiveChangePassword: (
    archivePath: string,
    oldPassword: string | null,
    newPassword: string | null,
  ) =>
    invoke<number>("archive_change_password", { archivePath, oldPassword, newPassword }),

  archiveDeleteZipEntries: (archivePath: string, internalPaths: string[]) =>
    invoke<number>("archive_delete_zip_entries", { archivePath, internalPaths }),

  readText: (uri: string, maxBytes?: number) =>
    invoke<TextFileContent>("viewer_read_text", { uri, maxBytes }),

  writeText: (path: string, content: string) =>
    invoke<void>("viewer_write_text", { path, content }),

  readHexChunk: (uri: string, offset: number, length: number) =>
    invoke<HexChunk>("viewer_read_hex_chunk", { uri, offset, length }),

  readBase64: (uri: string, maxBytes?: number) =>
    invoke<string>("viewer_read_base64", { uri, maxBytes }),

  loadSubtitleVtt: (path: string) =>
    invoke<string>("viewer_load_subtitle_vtt", { path }),

  sqliteTables: (path: string) =>
    invoke<SqliteTableInfo[]>("viewer_sqlite_tables", { path }),

  sqlitePage: (path: string, table: string, limit: number, offset: number) =>
    invoke<SqlitePageResult>("viewer_sqlite_page", { path, table, limit, offset }),

  getThumbnail: (path: string, maxDim = 96) =>
    invoke<string>("viewer_get_thumbnail", { path, maxDim }),

  getImageDimensions: (path: string) =>
    invoke<{ width: number; height: number }>("viewer_get_image_dimensions", { path }),

  // --- Phase 3: Disk Map, Vault, App Manager, Git ---
  diskMap: (rootPath: string, maxDepth = 4) =>
    invoke<DiskNode>("tool_disk_map", { rootPath, maxDepth }),

  diskOverviewTargets: () =>
    invoke<DiskUsageTarget[]>("tool_disk_overview_targets"),

  diskOverviewScanDir: (path: string, group: string, name: string) =>
    invoke<DiskUsageItem>("tool_disk_overview_scan_dir", { path, group, name }),

  cleanupScan: (rootPath: string) =>
    invoke<CleanupItem[]>("cleanup_scan", { rootPath }),

  containerListImages: () =>
    invoke<ContainerScanResult>("container_list_images"),

  containerRemoveImage: (runtime: string, imageId: string) =>
    invoke<string>("container_remove_image", { runtime, imageId }),

  containerPruneImages: (runtime: string) =>
    invoke<string>("container_prune_images", { runtime }),

  vaultStatus: () => invoke<VaultStatus>("vault_status"),

  vaultInit: (password: string) => invoke<VaultInitResult>("vault_init", { password }),

  vaultUnlock: (password: string) => invoke<VaultStatus>("vault_unlock", { password }),

  vaultChangePassword: (currentPassword: string, newPassword: string) =>
    invoke<VaultStatus>("vault_change_password", { currentPassword, newPassword }),

  vaultRegenerateRecoveryKey: () => invoke<string>("vault_regenerate_recovery_key"),

  vaultRecoverWithKey: (recoveryKey: string, newPassword: string) =>
    invoke<VaultStatus>("vault_recover_with_key", { recoveryKey, newPassword }),

  vaultReset: () => invoke<VaultStatus>("vault_reset"),

  vaultLock: () => invoke<VaultStatus>("vault_lock"),

  vaultList: () => invoke<VaultEntry[]>("vault_list"),

  vaultAddFiles: (paths: string[], deleteOriginals = false) =>
    invoke<VaultEntry[]>("vault_add_files", { paths, deleteOriginals }),

  vaultExtractFile: (id: string, destDir: string) =>
    invoke<string>("vault_extract_file", { id, destDir }),

  vaultDeleteFile: (id: string) => invoke<void>("vault_delete_file", { id }),

  appsList: (includeSystem: boolean) =>
    invoke<LinuxAppInfo[]>("apps_list", { includeSystem }),

  appsLaunch: (app: LinuxAppInfo) => invoke<void>("apps_launch", { app }),

  appsUninstall: (app: LinuxAppInfo) =>
    invoke<void>("apps_uninstall", { app }),

  appsForFile: (path: string) =>
    invoke<DesktopAppMatch[]>("apps_for_file", { path }),

  appsOpenFileWith: (exec: string, path: string) =>
    invoke<void>("apps_open_file_with", { exec, path }),

  gitInspect: (path: string) => invoke<GitRepoSummary>("git_inspect", { path }),

  gitCommitDiff: (repoRoot: string, commitHash: string) =>
    invoke<string>("git_commit_diff_cmd", { repoRoot, commitHash }),

  gitCheckoutBranch: (repoRoot: string, branch: string) =>
    invoke<void>("git_checkout_branch_cmd", { repoRoot, branch }),

  // --- Phase 4: LAN Web Server, Remote VFS, DLNA, Cloud & SSH ---
  lanServerList: () => invoke<LanServerStatus[]>("lan_server_list"),

  lanServerStatus: (serverId?: string) =>
    invoke<LanServerStatus>("lan_server_status", { serverId: serverId ?? null }),

  lanServerStart: (opts: LanServerStartOptions) =>
    invoke<LanServerStatus>("lan_server_start", {
      serverId: opts.id ?? null,
      name: opts.name ?? null,
      rootDir: opts.rootDir,
      port: opts.port,
      bindIp: opts.bindIp ?? null,
      pin: opts.pin,
      excludeHidden: opts.excludeHidden ?? true,
      allowedIps: opts.allowedIps ?? [],
      allowLocalhost: opts.allowLocalhost ?? true,
      mdnsEnabled: opts.mdnsEnabled ?? null,
    }),

  lanServerStop: (serverId?: string) =>
    invoke<LanServerStatus>("lan_server_stop", { serverId: serverId ?? null }),

  lanServerStopAll: () => invoke<void>("lan_server_stop_all"),

  lanServerCheckPort: (port: number, bindIp?: string | null, serverId?: string | null) =>
    invoke<PortCheckResult>("lan_server_check_port", {
      port,
      bindIp: bindIp ?? null,
      serverId: serverId ?? null,
    }),

  lanServerUpdateAccess: (
    allowedIps: string[],
    allowLocalhost: boolean,
    serverId?: string | null,
  ) =>
    invoke<LanServerStatus>("lan_server_update_access", {
      serverId: serverId ?? null,
      allowedIps,
      allowLocalhost,
    }),

  lanServerSetMdns: (enabled: boolean, serverId?: string | null) =>
    invoke<LanServerStatus>("lan_server_set_mdns", { serverId: serverId ?? null, enabled }),

  lanServerClients: (serverId?: string | null) =>
    invoke<LanClientEvent[]>("lan_server_clients", { serverId: serverId ?? null }),

  lanServerClearClients: (serverId?: string | null) =>
    invoke<void>("lan_server_clear_clients", { serverId: serverId ?? null }),

  lanServerListInterfaces: () => invoke<NetworkInterfaceInfo[]>("lan_server_list_interfaces"),

  lanServerListNeighbors: () => invoke<LanPeerInfo[]>("lan_server_list_neighbors"),

  lanServerDiscoverMdns: (timeoutMs?: number) =>
    invoke<LanPeerInfo[]>("lan_server_discover_mdns", { timeoutMs: timeoutMs ?? null }),

  lanServerScanLan: (targetIp?: string | null) =>
    invoke<LanPeerInfo[]>("lan_server_scan_lan", { targetIp: targetIp ?? null }),

  lanServerFirewallStatus: (port: number, bindIp: string, allowedIps: string[]) =>
    invoke<FirewallStatus>("lan_server_firewall_status", { port, bindIp, allowedIps }),

  lanServerFirewallAction: (
    action: "apply" | "remove",
    port: number,
    bindIp: string,
    allowedIps: string[],
  ) => invoke<string>("lan_server_firewall_action", { action, port, bindIp, allowedIps }),

  lanServerUploads: (serverId?: string | null) =>
    invoke<LanUploadEvent[]>("lan_server_uploads", { serverId: serverId ?? null }),

  lanServerClearUploads: (serverId?: string | null) =>
    invoke<void>("lan_server_clear_uploads", { serverId: serverId ?? null }),

  onLanUpload: (cb: (event: LanUploadEvent) => void): Promise<UnlistenFn> =>
    listen<LanUploadEvent>("lan:upload", (e) => cb(e.payload)),

  onLanClient: (cb: (event: LanClientEvent) => void): Promise<UnlistenFn> =>
    listen<LanClientEvent>("lan:client", (e) => cb(e.payload)),

  sshExec: (host: string, port: number | null, username: string | null, command: string) =>
    invoke<SshExecResult>("ssh_exec_command", { host, port, username, command }),

  sshWorkspaceLoad: () => invoke<SshWorkspaceData>("ssh_workspace_load"),

  sshWorkspaceSave: (data: SshWorkspaceData) =>
    invoke<void>("ssh_workspace_save", { data }),

  sshListLocalKeys: () => invoke<string[]>("ssh_list_local_keys"),

  sshKeyInspect: (
    privateKey: string | null,
    passphrase: string | null,
    publicKey: string | null,
    certificate: string | null,
  ) =>
    invoke<SshKeyInspection>("ssh_key_inspect", {
      privateKey,
      passphrase,
      publicKey,
      certificate,
    }),

  sshKeyGenerate: (algorithm: string, comment: string, passphrase: string | null) =>
    invoke<GeneratedSshKeypair>("ssh_key_generate", {
      algorithm,
      comment,
      passphrase,
    }),

  sshKeySaveManaged: (
    id: string,
    privateKey: string | null,
    publicKey: string | null,
    certificate: string | null,
  ) =>
    invoke<ManagedKeyPaths>("ssh_key_save_managed", {
      id,
      privateKey,
      publicKey,
      certificate,
    }),

  sshKeyReadBundle: (keyPath: string, certificatePath?: string | null) =>
    invoke<ImportedKeyBundle>("ssh_key_read_bundle", {
      keyPath,
      certificatePath: certificatePath ?? null,
    }),

  sshKeyDeleteManaged: (id: string) =>
    invoke<void>("ssh_key_delete_managed", { id }),

  sshKeyExport: (
    destDir: string,
    baseName: string,
    privateKey: string | null,
    publicKey: string | null,
    certificate: string | null,
  ) =>
    invoke<ManagedKeyPaths>("ssh_key_export", {
      destDir,
      baseName,
      privateKey,
      publicKey,
      certificate,
    }),

  sshExecHost: (opts: SshHostExecOptions) =>
    invoke<SshExecResult>("ssh_exec_host", { opts }),

  sshExecLocal: (command: string, cwd: string | null) =>
    invoke<SshExecResult>("ssh_exec_local", { command, cwd }),

  sshOpenExternal: (opts: SshHostExecOptions) =>
    invoke<void>("ssh_open_external", { opts }),

  openLocalTerminalHere: (dir: string, customCommand?: string | null) =>
    invoke<void>("open_local_terminal_here_cmd", {
      dir,
      customCommand: customCommand ?? null,
    }),

  listInstalledTerminals: () => invoke<string[]>("list_installed_terminals_cmd"),

  sshTestConnection: (opts: SshHostExecOptions) =>
    invoke<void>("ssh_test_connection", { opts }),

  ptyStartLocal: (sessionId: string, cols: number, rows: number, cwd: string | null) =>
    invoke<void>("pty_start_local", { sessionId, cols, rows, cwd }),

  ptyStartSsh: (
    sessionId: string,
    cols: number,
    rows: number,
    opts: SshHostExecOptions,
    startupCommand: string | null,
  ) =>
    invoke<void>("pty_start_ssh", { sessionId, cols, rows, opts, startupCommand }),

  ptyWrite: (sessionId: string, data: string) =>
    invoke<void>("pty_write", { sessionId, data }),

  ptyResize: (sessionId: string, cols: number, rows: number) =>
    invoke<void>("pty_resize", { sessionId, cols, rows }),

  ptyClose: (sessionId: string) => invoke<void>("pty_close", { sessionId }),

  onPtyOutput: (cb: (payload: { session_id: string; data: string }) => void): Promise<UnlistenFn> =>
    listen<{ session_id: string; data: string }>("pty-output", (ev) => cb(ev.payload)),

  onPtyExit: (cb: (payload: { session_id: string; exit_code: number }) => void): Promise<UnlistenFn> =>
    listen<{ session_id: string; exit_code: number }>("pty-exit", (ev) => cb(ev.payload)),

  sftpHostList: (opts: SshHostExecOptions, remotePath: string) =>
    invoke<SftpListResult>("sftp_host_list", { opts, remotePath }),

  sftpHostUpload: (opts: SshHostExecOptions, localPaths: string[], remoteDir: string) =>
    invoke<SftpTransferSummary>("sftp_host_upload", { opts, localPaths, remoteDir }),

  sftpHostDownload: (opts: SshHostExecOptions, remotePaths: string[], localDir: string) =>
    invoke<SftpTransferSummary>("sftp_host_download", { opts, remotePaths, localDir }),

  sftpHostMkdir: (opts: SshHostExecOptions, remotePath: string) =>
    invoke<void>("sftp_host_mkdir", { opts, remotePath }),

  sftpHostDelete: (opts: SshHostExecOptions, remotePath: string, isDir: boolean) =>
    invoke<void>("sftp_host_delete", { opts, remotePath, isDir }),

  onSftpProgress: (cb: (payload: SftpTransferProgress) => void): Promise<UnlistenFn> =>
    listen<SftpTransferProgress>("sftp-progress", (ev) => cb(ev.payload)),

  updaterPackageKind: () => invoke<string>("updater_package_kind"),

  updaterCheck: (currentVersion: string) =>
    invoke<UpdateCheckResult>("updater_check", { currentVersion }),

  updaterDownload: (url: string, fileName: string, expectedSha256: string | null) =>
    invoke<string>("updater_download", { url, fileName, expectedSha256 }),

  updaterInstall: (filePath: string, packageKind: string) =>
    invoke<UpdateInstallOutcome>("updater_install", { filePath, packageKind }),

  updaterPing: (pingUrl: string, payload: InstallPingPayload) =>
    invoke<void>("updater_ping", { pingUrl, payload }),

  onUpdaterProgress: (
    cb: (payload: UpdateDownloadProgress) => void,
  ): Promise<UnlistenFn> =>
    listen<UpdateDownloadProgress>("updater:progress", (ev) => cb(ev.payload)),
};
