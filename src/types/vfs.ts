export type EntryKind = "directory" | "file" | "symlink" | "archive" | "other";

export interface BatchDeleteFailure {
  uri: string;
  error: string;
}

export interface BatchDeleteResult {
  succeeded: string[];
  failed: BatchDeleteFailure[];
}

export interface VfsEntry {
  uri: string;
  path: string;
  name: string;
  kind: EntryKind;
  size: number;
  modified_ms: number | null;
  is_hidden: boolean;
  is_readonly: boolean;
  is_symlink: boolean;
  symlink_target: string | null;
  permissions_octal: string | null;
  extension: string | null;
  has_children_hint: boolean;
}

export type SortField = "name" | "size" | "modified" | "extension";
export type SortOrder = "asc" | "desc";

export interface ListOptions {
  show_hidden: boolean;
  hidden_paths: string[];
  sort_field: SortField;
  sort_order: SortOrder;
  folders_first: boolean;
}

export interface DriveInfo {
  name: string;
  label: string;
  device_path: string;
  mount_point: string;
  fs_type: string | null;
  total_bytes: number;
  used_bytes?: number;
  free_bytes?: number;
  is_removable: boolean;
}

export type DiskUsageGroup = "home" | "system" | "storage" | "drive";

export interface DiskUsageTarget {
  name: string;
  path: string;
  group: DiskUsageGroup;
  is_restricted: boolean;
}

export interface DiskUsageItem {
  name: string;
  path: string;
  group: DiskUsageGroup;
  size: number;
  file_count: number;
  is_restricted: boolean;
}

export interface TrashEntry {
  id: string;
  name: string;
  original_parent: string;
  original_path: string;
  deleted_at_secs: number;
}

export interface MimeHandlerInfo {
  mime_type: string;
  default_desktop_file: string | null;
}

export type JobKind = "copy" | "move" | "delete";
export type JobStatus = "running" | "completed" | "cancelled" | "failed";
export type ConflictStrategy = "rename" | "overwrite" | "skip";

export interface JobProgress {
  id: string;
  kind: JobKind;
  status: JobStatus;
  current_item: string;
  items_done: number;
  items_total: number;
  bytes_done: number;
  bytes_total: number;
  error: string | null;
}

export type CaseTransform = "none" | "lowercase" | "uppercase" | "title_case";

export interface BatchRenameRule {
  find: string;
  replace: string;
  use_regex: boolean;
  case_sensitive: boolean;
  prefix: string;
  suffix: string;
  add_counter: boolean;
  counter_start: number;
  counter_step: number;
  counter_padding: number;
  case_transform: CaseTransform;
  new_extension: string | null;
}

export interface BatchRenamePreviewItem {
  source_path: string;
  old_name: string;
  new_name: string;
  target_path: string;
  conflict: string | null;
  unchanged: boolean;
}

export type SearchMode = "files" | "duplicates" | "empty";
export type EntryTypeFilter = "all" | "files" | "folders" | "archives" | "symlinks";

export interface SearchQuery {
  root_path: string;
  root_paths?: string[];
  mode?: SearchMode;
  name_pattern: string;
  use_regex: boolean;
  case_sensitive: boolean;
  content_query: string | null;
  content_regex?: boolean;
  entry_type?: EntryTypeFilter;
  extensions?: string[];
  exclude_patterns?: string[];
  max_depth?: number | null;
  min_size: number | null;
  max_size: number | null;
  min_modified_ms?: number | null;
  max_modified_ms?: number | null;
  include_hidden: boolean;
  search_in_archives?: boolean;
  max_results: number | null;
}

export interface SearchHit {
  entry: VfsEntry;
  matched_line: string | null;
  matched_line_number?: number | null;
  duplicate_group?: string | null;
}

export interface SearchProgressEvent {
  search_id: string;
  hits: SearchHit[];
  scanned: number;
  matched: number;
  done: boolean;
  cancelled: boolean;
  elapsed_ms: number;
  truncated: boolean;
}

export interface SearchHistoryEntry {
  id: string;
  label: string;
  name_pattern: string;
  content_query?: string;
  use_regex?: boolean;
  content_regex?: boolean;
  case_sensitive?: boolean;
  mode?: SearchMode | string;
  extensions?: string[];
  exclude_patterns?: string[];
  last_used_secs: number;
}

export interface SearchFilterPreset {
  id: string;
  name: string;
  mode?: SearchMode | string;
  entry_type?: EntryTypeFilter | string;
  extensions?: string[];
  exclude_patterns?: string[];
  min_size?: number | null;
  max_size?: number | null;
  max_depth?: number | null;
  include_hidden?: boolean;
  search_in_archives?: boolean;
}

export interface FavoriteItem {
  label: string;
  path: string;
}

export type ThemeId =
  | "system"
  | "dark"
  | "light"
  | "xolen"
  | "nord"
  | "dracula"
  | "solarized-light"
  | "catppuccin-mocha"
  | "tokyo-night"
  | "gruvbox-dark"
  | "one-dark"
  | "rose-pine"
  | "monokai-pro"
  | "everforest"
  | "kanagawa"
  | "solarized-dark"
  | "github-dark"
  | "catppuccin-latte"
  | "gruvbox-light"
  | "rose-pine-dawn"
  | "github-light"
  | "nord-light";

export type IconStyleId =
  | "outline"
  | "filled"
  | "flat"
  | "macos"
  | "neon"
  | "minimal";

export type TerminalLaunchMode = "system" | "builtin" | "custom";

export type ViewModeStyle =
  | "extra_large_icons"
  | "large_icons"
  | "medium_icons"
  | "small_icons"
  | "list"
  | "details"
  | "tiles"
  | "content";

export type GroupByMode = "none" | "name" | "modified" | "type" | "size";

export type CheckboxMode = "on_select" | "always" | "never";

export type ArchiveFormatMode = "zip" | "rar";
export type ArchiveCompressionLevel = "store" | "fast" | "normal" | "best";
export type ArchiveEncryptionMode = "none" | "aes256";

export interface ArchiveToolStatus {
  rar_available: boolean;
  unrar_available: boolean;
  sevenz_available: boolean;
}

export interface ArchiveCreateOptions {
  format: ArchiveFormatMode;
  compression_level: ArchiveCompressionLevel;
  password: string | null;
}

export interface AppConfig {
  favorites: FavoriteItem[];
  hidden_paths: string[];
  show_hidden: boolean;
  folders_first: boolean;
  sort_field: SortField;
  sort_order: SortOrder;
  root_mode: boolean;
  toolbar_buttons: string[];
  theme?: ThemeId;
  icon_style?: IconStyleId;
  terminal_mode?: TerminalLaunchMode;
  custom_terminal_command?: string;
  dual_pane?: boolean;
  view_mode?: ViewModeStyle;
  group_by?: GroupByMode;
  compact_view?: boolean;
  show_checkboxes?: boolean;
  show_extensions?: boolean;
  checkbox_mode?: CheckboxMode;
  archive_default_format?: ArchiveFormatMode;
  archive_compression_level?: ArchiveCompressionLevel;
  archive_default_encryption?: ArchiveEncryptionMode;
  archive_extract_subfolder?: boolean;
  ui_zoom?: number;
  lan_bind_ip_history?: LanIpHistoryEntry[];
  lan_allowed_ip_history?: LanIpHistoryEntry[];
  lan_server_profiles?: LanServerProfile[];
  search_history?: SearchHistoryEntry[];
  search_presets?: SearchFilterPreset[];
  update_auto_check?: boolean;
  update_auto_download?: boolean;
  update_telemetry_enabled?: boolean;
  update_install_id?: string;
  update_last_checked_secs?: number;
  update_skipped_version?: string;
  update_snoozed_until_secs?: number;
}

export interface LanServerProfile {
  id: string;
  name: string;
  root_dir: string;
  port: number;
  bind_ip: string;
  exclude_hidden: boolean;
  allowed_ips: string[];
  allow_localhost: boolean;
  mdns_override?: boolean | null;
}

export interface LanIpHistoryEntry {
  value: string;
  label?: string | null;
  last_used_secs: number;
}

export type PaneId = "left" | "right";

export interface TextFileContent {
  content: string;
  total_size: number;
  truncated: boolean;
}

export interface HexChunk {
  offset: number;
  total_size: number;
  bytes: number[];
}

export interface SqliteTableInfo {
  name: string;
  kind: string;
  row_count: number;
  sql: string | null;
}

export interface SqlitePageResult {
  table: string;
  columns: string[];
  rows: string[][];
  total_rows: number;
  offset: number;
  limit: number;
}

export type ViewerKind = "image" | "text" | "markdown" | "hex" | "sqlite" | "pdf" | "audio" | "video";

export interface DiskNode {
  name: string;
  path: string;
  size: number;
  is_dir: boolean;
  file_count: number;
  children: DiskNode[];
}

export interface VaultEntry {
  id: string;
  name: string;
  original_path: string;
  size: number;
  added_at_ms: number;
  is_dir?: boolean;
}

export interface VaultStatus {
  initialized: boolean;
  unlocked: boolean;
  item_count: number;
  vault_dir: string;
  has_recovery_key?: boolean;
}

export interface VaultInitResult {
  status: VaultStatus;
  recovery_key: string;
}

export type AppSource =
  | "desktop"
  | "flatpak"
  | "app_image"
  | "deb"
  | "rpm"
  | "windows_exe"
  | "windows_msi"
  | "android_apk"
  | "system_package";

export interface LinuxAppInfo {
  id: string;
  name: string;
  comment: string | null;
  source: AppSource;
  exec: string | null;
  path: string | null;
  version: string | null;
  categories: string[];
  is_system: boolean;
  origin?: string | null;
  uninstall_command?: string | null;
}

export interface DesktopAppMatch {
  id: string;
  name: string;
  exec: string;
  desktop_path: string;
}

export interface GitCommitInfo {
  hash: string;
  short_hash: string;
  author: string;
  date: string;
  message: string;
}

export interface GitStatusEntry {
  status: string;
  path: string;
}

export interface GitRepoSummary {
  repo_root: string;
  branch: string;
  branches: string[];
  remote_url: string | null;
  status: GitStatusEntry[];
  commits: GitCommitInfo[];
}

export interface LanServerStatus {
  id?: string;
  name?: string;
  running: boolean;
  url: string | null;
  local_url?: string | null;
  port: number;
  bind_ip?: string;
  allowed_ips?: string[];
  allow_localhost?: boolean;
  mdns_enabled?: boolean;
  root_dir: string | null;
  pin_protected: boolean;
  exclude_hidden?: boolean;
  qr_svg: string | null;
}

export interface LanClientEvent {
  server_id?: string;
  client_ip: string;
  allowed: boolean;
  device_label: string;
  last_path: string;
  timestamp_secs: number;
  hits: number;
}

export interface NetworkInterfaceInfo {
  name: string;
  ip: string;
  is_ipv6: boolean;
  is_loopback: boolean;
  is_private: boolean;
  kind_hint: string;
}

export interface LanPeerInfo {
  ip: string;
  mac: string | null;
  hostname: string | null;
  vendor?: string | null;
  interface: string | null;
  source: string;
  is_reachable: boolean;
}

export interface FirewallStatus {
  supported: boolean;
  backend: string | null;
  active: boolean;
  rules_summary: string | null;
  apply_command: string | null;
  remove_command: string | null;
  commands_preview: string[];
  note: string | null;
}

export interface LanServerStartOptions {
  id?: string;
  name?: string;
  rootDir: string;
  port: number;
  bindIp?: string | null;
  pin: string | null;
  excludeHidden?: boolean;
  allowedIps?: string[];
  allowLocalhost?: boolean;
  mdnsEnabled?: boolean | null;
}

export interface LanUploadedFile {
  name: string;
  size: number;
}

export interface LanUploadEvent {
  server_id?: string;
  id: string;
  sender_name: string | null;
  client_ip: string;
  device_label: string;
  target_dir: string;
  files: LanUploadedFile[];
  timestamp_secs: number;
}

export interface PortCheckResult {
  port: number;
  available: boolean;
  suggested_port: number | null;
  message: string | null;
}

export interface SshExecResult {
  stdout: string;
  stderr: string;
  exit_code: number;
}

export interface SshGroup {
  id: string;
  name: string;
  parent_id?: string | null;
  default_username?: string | null;
  default_port?: number | null;
  default_identity_id?: string | null;
}

export type SshKeyKind = "key" | "certificate" | "fido2" | "password";

export interface SshCertificateInfo {
  cert_type: string;
  key_id: string;
  principals: string[];
  valid_after: number;
  valid_before: number;
  ca_fingerprint: string;
}

export interface SshKeyInspection {
  valid: boolean;
  key_type?: string | null;
  fingerprint?: string | null;
  public_key?: string | null;
  is_encrypted: boolean;
  needs_passphrase: boolean;
  is_fido2: boolean;
  certificate_info?: SshCertificateInfo | null;
  error?: string | null;
}

export interface GeneratedSshKeypair {
  private_key: string;
  public_key: string;
  key_type: string;
  fingerprint: string;
  is_fido2: boolean;
}

export interface ManagedKeyPaths {
  key_path: string;
  public_key_path?: string | null;
  certificate_path?: string | null;
}

export interface ImportedKeyBundle {
  suggested_label: string;
  private_key?: string | null;
  public_key?: string | null;
  certificate?: string | null;
  inspection: SshKeyInspection;
}

export interface SshIdentity {
  id: string;
  label: string;
  username: string;
  password?: string | null;
  key_path?: string | null;
  agent_forwarding: boolean;
  kind?: SshKeyKind;
  key_type?: string | null;
  fingerprint?: string | null;
  public_key?: string | null;
  certificate_path?: string | null;
  passphrase?: string | null;
  is_encrypted?: boolean;
  is_managed?: boolean;
}

export interface SshSnippet {
  id: string;
  label: string;
  command: string;
  description?: string | null;
}

export interface SshHost {
  id: string;
  label: string;
  address: string;
  port: number;
  group_id?: string | null;
  tags: string[];
  os_icon?: string | null;
  username?: string | null;
  password?: string | null;
  identity_id?: string | null;
  key_path?: string | null;
  agent_forwarding: boolean;
  startup_snippet_id?: string | null;
  jump_host?: string | null;
  notes?: string | null;
  color_theme?: string | null;
}

export interface SshWorkspaceData {
  groups: SshGroup[];
  identities: SshIdentity[];
  snippets: SshSnippet[];
  hosts: SshHost[];
  default_terminal_theme?: string | null;
}

export interface SshHostExecOptions {
  host: string;
  port?: number | null;
  username?: string | null;
  password?: string | null;
  key_path?: string | null;
  key_passphrase?: string | null;
  certificate_path?: string | null;
  agent_forwarding?: boolean;
  jump_host?: string | null;
  command: string;
}

export interface RemoteUserInfo {
  name: string;
  uid: number;
  gid: number;
  home: string;
  shell: string;
  is_login: boolean;
}

export interface SftpEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size: number;
  permissions: string;
  octal_mode: string;
  uid?: number | null;
  gid?: number | null;
  owner?: string | null;
}

export interface SftpListResult {
  resolved_path: string;
  entries: SftpEntry[];
  users: RemoteUserInfo[];
}

export interface SftpTransferProgress {
  current_file: string;
  bytes_done: number;
  bytes_total: number;
  files_done: number;
  files_total: number;
}

export interface SftpTransferSummary {
  files_transferred: number;
  bytes_transferred: number;
  destination: string;
}

export interface PlatformCapabilities {
  platform: string;
  supports_trash: boolean;
  supports_root: boolean;
  supports_drives: boolean;
  supports_app_manager: boolean;
  supports_git: boolean;
  supports_ssh: boolean;
  supports_system_open: boolean;
  supports_dev_cleanup: boolean;
}

export type CleanupCategory =
  | "node"
  | "rust"
  | "android"
  | "python"
  | "other_dev"
  | "cache";

export interface CleanupItem {
  path: string;
  name: string;
  category: CleanupCategory;
  size: number;
  safety: "safe" | "reinstallable" | string;
  reason: string;
}

export interface ContainerImageInfo {
  runtime: "docker" | "podman" | string;
  id: string;
  repository: string;
  tag: string;
  size_display: string;
  size_bytes: number;
  created_since: string;
}

export interface ContainerScanResult {
  docker_available: boolean;
  podman_available: boolean;
  images: ContainerImageInfo[];
}

export interface UpdateAsset {
  name: string;
  url: string;
  size: number;
  sha256?: string | null;
  signature?: string | null;
}

export interface UpdateCheckResult {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  package_kind: string;
  os: string;
  arch: string;
  notes: string;
  published_at?: string | null;
  release_url: string;
  asset?: UpdateAsset | null;
  source: string;
}

export interface UpdateDownloadProgress {
  file_name: string;
  downloaded_bytes: number;
  total_bytes: number;
  done: boolean;
}

export interface UpdateInstallOutcome {
  action: "relaunched" | "installer_launched" | "installed" | "android_bridge" | "open_browser" | string;
  file_path: string;
  message: string;
}

export interface InstallPingPayload {
  install_id: string;
  version: string;
  os: string;
  arch: string;
  package_kind: string;
  event: "check" | "updated" | string;
  timestamp_secs: number;
}



