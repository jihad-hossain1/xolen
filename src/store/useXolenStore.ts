import { create } from "zustand";
import { ipc, isTauriRuntime } from "../lib/ipc";
import { formatBytes, joinPath, parentPath, pathBaseName } from "../lib/format";
import { isInstallerFile } from "../lib/installers";
import { applyThemeToDocument, normalizeThemeId, readCachedTheme } from "../lib/themes";
import {
  DEFAULT_UI_ZOOM,
  applyWebviewZoom,
  clampUiZoom,
  isDesktopZoomSupported,
  stepUiZoom as computeNextUiZoom,
} from "../lib/uiZoom";
import { computeRangeSelection } from "../lib/selectionNav";
import {
  closeToolPageState,
  openToolPageState,
  selectWorkspacePageState,
  toggleToolPageState,
  type ToolPageId,
  type WorkspacePageId,
} from "../lib/workspacePages";
import { detectViewerKind, useViewerStore } from "./useViewerStore";
import type {
  AppConfig,
  ArchiveCreateOptions,
  CheckboxMode,
  DiskNode,
  DiskUsageItem,
  DiskUsageTarget,
  DriveInfo,
  GitRepoSummary,
  GroupByMode,
  IconStyleId,
  JobKind,
  JobProgress,
  ListOptions,
  PaneId,
  PlatformCapabilities,
  SortField,
  SortOrder,
  SshHost,
  SshHostExecOptions,
  TerminalLaunchMode,
  ThemeId,
  TrashEntry,
  UpdateCheckResult,
  UpdateDownloadProgress,
  VfsEntry,
  ViewModeStyle,
} from "../types/vfs";

export interface SshWorkspaceInitialSession {
  kind: "local" | "ssh";
  title: string;
  cwd?: string | null;
  host?: SshHost;
  sshOpts?: SshHostExecOptions;
  startupCommand?: string | null;
  colorTheme?: string | null;
}

export type SshWorkspaceLaunchRequest =
  | { id: string; kind: "session"; session: SshWorkspaceInitialSession }
  | { id: string; kind: "sftp"; hostId: string }
  | { id: string; kind: "vaults" }
  | { id: string; kind: "focus" };

export type SshWorkspaceLaunchInput =
  | { kind: "session"; session: SshWorkspaceInitialSession }
  | { kind: "sftp"; hostId: string }
  | { kind: "vaults" }
  | { kind: "focus" };

export interface PaneState {
  rootPath: string;
  expandedPaths: string[];
  childrenMap: Record<string, VfsEntry[]>;
  selectedPaths: string[];
  focusedPath: string | null;
  anchorPath: string | null;
  loadingPaths: string[];
  viewMode: "tree" | "trash";
  error: string | null;
  history: string[];
  historyIndex: number;
}

export interface ToastMessage {
  id: string;
  kind: "info" | "success" | "error";
  text: string;
}

export type DiskMapMode = "treemap" | "dev_cleanup" | "containers";

export interface DiskMapTabState {
  id: string;
  scanPath: string;
  rootNode: DiskNode | null;
  stack: DiskNode[];
  loading: boolean;
  error: string | null;
  scanId: number;
  mode?: DiskMapMode;
}

export interface DiskOverviewState {
  loaded: boolean;
  loadingDrives: boolean;
  scanningDirs: boolean;
  paused: boolean;
  drives: DriveInfo[];
  targets: DiskUsageTarget[];
  itemsByPath: Record<string, DiskUsageItem>;
  pendingPaths: string[];
  error: string | null;
  loadId: number;
}

export interface GitTabState {
  id: string;
  targetPath: string;
  pathInput: string;
  summary: GitRepoSummary | null;
  selectedCommit: string | null;
  diffText: string;
  viewMode: "preview" | "raw";
  loadingRepo: boolean;
  loadingDiff: boolean;
  switchingBranch: boolean;
  error: string | null;
  repoReqId: number;
  diffReqId: number;
}

export interface ArchiveQueueJob {
  id: string;
  archiveName: string;
  outputPath: string;
  sources: string[];
  options: ArchiveCreateOptions;
  status: "queued" | "running" | "completed" | "failed";
  fileCount?: number;
  error?: string;
}

export interface ArchiveViewerTab {
  id: string;
  archivePath: string;
}

interface XolenStore {
  initialized: boolean;
  startupReady: boolean;
  startupStatus: string;
  platform: PlatformCapabilities;
  homeDir: string;
  activePane: PaneId;
  panes: Record<PaneId, PaneState>;
  config: AppConfig;
  drives: DriveInfo[];
  trashEntries: TrashEntry[];
  jobs: Record<string, JobProgress>;
  clipboard: { mode: "copy" | "cut"; paths: string[] } | null;
  toasts: ToastMessage[];
  uiZoomHudSeq: number;
  diskMapTabs: DiskMapTabState[];
  activeDiskMapId: string | null;
  diskOverview: DiskOverviewState;
  gitTabs: GitTabState[];
  activeGitTabId: string | null;
  rootUnlocked: boolean;
  rootPromptOpen: boolean;
  rootPromptReason: string | null;
  rootPromptError: string | null;
  rootUnlocking: boolean;
  rootPendingRetry: (() => Promise<void>) | null;
  archivePasswordPrompt: {
    archivePath: string;
    internalPrefix: string | null;
    destDir: string;
    error: string | null;
  } | null;
  archivePasswordChangeTarget: string | null;
  archiveExtractPicker: { archivePath: string; internalPrefix: string | null } | null;
  archiveViewerTabs: ArchiveViewerTab[];
  activeArchiveTabId: string | null;
  archiveQueue: ArchiveQueueJob[];
  archiveQueueRunning: boolean;
  openToolPages: ToolPageId[];
  activeWorkspacePage: WorkspacePageId;
  lanDefaultRoot: string;
  pendingVaultPaths: string[];
  sshWorkspaces: Array<{
    id: string;
    title: string;
    sessionCount: number;
    initialSession?: SshWorkspaceInitialSession;
    pendingRequest?: SshWorkspaceLaunchRequest | null;
  }>;
  activeSshWorkspaceId: string | null;
  updateCheckResult: UpdateCheckResult | null;
  updateCheckLoading: boolean;
  updateCheckError: string | null;
  updatePackageKind: string;
  updateProgress: UpdateDownloadProgress | null;
  updateDownloading: boolean;
  updateInstalling: boolean;
  updateDownloadedPath: string | null;
  updateBannerDismissed: boolean;

  init: () => Promise<void>;
  setActivePane: (pane: PaneId) => void;
  clearPaneError: (pane: PaneId) => void;
  navigateRoot: (pane: PaneId, path: string) => Promise<void>;
  navigateBack: (pane: PaneId) => Promise<void>;
  navigateForward: (pane: PaneId) => Promise<void>;
  loadDirectory: (pane: PaneId, path: string) => Promise<void>;
  toggleExpand: (pane: PaneId, path: string) => Promise<void>;
  refreshPane: (pane: PaneId) => Promise<void>;
  refreshBothPanes: () => Promise<void>;
  swapPanes: () => void;

  setFocused: (pane: PaneId, path: string | null) => void;
  toggleSelect: (pane: PaneId, path: string, isDir?: boolean) => void;
  selectSingle: (pane: PaneId, path: string) => void;
  selectRange: (
    pane: PaneId,
    orderedPaths: string[],
    targetPath: string,
    additive?: boolean,
  ) => void;
  setSelection: (
    pane: PaneId,
    selectedPaths: string[],
    focusedPath?: string | null,
    anchorPath?: string | null,
  ) => void;
  clearSelection: (pane: PaneId) => void;
  selectAllInDir: (pane: PaneId, dirPath: string) => void;
  invertSelectionInDir: (pane: PaneId, dirPath: string) => void;

  setViewMode: (pane: PaneId, mode: "tree" | "trash") => Promise<void>;
  loadDrives: () => Promise<void>;
  unmountDrive: (devicePath: string) => Promise<void>;
  loadTrash: () => Promise<void>;
  restoreTrash: (ids: string[]) => Promise<void>;
  purgeTrash: (ids: string[]) => Promise<void>;

  transferToOtherPane: (kind: JobKind, explicitPaths?: string[]) => Promise<void>;
  duplicatePaths: (paths: string[]) => Promise<void>;
  copyToClipboard: (mode: "copy" | "cut", explicitPaths?: string[]) => void;
  copyPathsText: (paths: string[]) => Promise<void>;
  pasteFromClipboard: () => Promise<void>;
  createNewFolder: (name: string, parentDir?: string) => Promise<void>;
  createNewFile: (name: string, parentDir?: string, openInEditor?: boolean) => Promise<void>;
  renamePath: (oldPath: string, newName: string) => Promise<void>;
  deleteSelected: (permanent: boolean, explicitPaths?: string[]) => Promise<void>;
  openItem: (entry: VfsEntry, siblings?: VfsEntry[]) => Promise<void>;
  packSelectedToZip: (
    archiveName: string,
    explicitSources?: string[],
    outputDir?: string,
    options?: ArchiveCreateOptions,
  ) => Promise<void>;
  extractArchiveToOtherPane: (
    archivePath: string,
    internalPrefix?: string | null,
    password?: string | null,
  ) => Promise<void>;
  extractArchiveToDir: (
    archivePath: string,
    internalPrefix: string | null,
    destDir: string,
    password?: string | null,
  ) => Promise<void>;
  closeArchivePasswordPrompt: () => void;
  openChangeArchivePassword: (archivePath: string) => void;
  closeChangeArchivePassword: () => void;
  openArchiveExtractPicker: (archivePath: string, internalPrefix: string | null) => void;
  closeArchiveExtractPicker: () => void;
  openArchiveViewer: (archivePath: string) => void;
  selectArchiveTab: (id: string) => void;
  minimizeArchiveViewer: () => void;
  closeArchiveTab: (id: string) => void;
  changeArchivePassword: (
    archivePath: string,
    oldPassword: string | null,
    newPassword: string | null,
  ) => Promise<boolean>;
  processArchiveQueue: () => Promise<void>;
  dismissArchiveJob: (id: string) => void;
  updateArchiveConfig: (
    patch: Partial<
      Pick<
        AppConfig,
        | "archive_default_format"
        | "archive_compression_level"
        | "archive_default_encryption"
        | "archive_extract_subfolder"
      >
    >,
  ) => Promise<void>;
  updateLanConfig: (
    patch: Partial<
      Pick<AppConfig, "lan_bind_ip_history" | "lan_allowed_ip_history" | "lan_server_profiles">
    >,
  ) => Promise<void>;
  updateSearchConfig: (
    patch: Partial<Pick<AppConfig, "search_history" | "search_presets">>,
  ) => Promise<void>;
  updateUpdaterConfig: (
    patch: Partial<
      Pick<
        AppConfig,
        | "update_auto_check"
        | "update_auto_download"
        | "update_telemetry_enabled"
        | "update_install_id"
        | "update_last_checked_secs"
        | "update_skipped_version"
        | "update_snoozed_until_secs"
      >
    >,
  ) => Promise<void>;
  setUpdateState: (
    patch: Partial<
      Pick<
        XolenStore,
        | "updateCheckResult"
        | "updateCheckLoading"
        | "updateCheckError"
        | "updatePackageKind"
        | "updateProgress"
        | "updateDownloading"
        | "updateInstalling"
        | "updateDownloadedPath"
        | "updateBannerDismissed"
      >
    >,
  ) => void;

  toggleShowHidden: () => Promise<void>;
  toggleRootMode: () => Promise<void>;
  toggleDualPane: () => Promise<void>;
  setDualPane: (enabled: boolean) => Promise<void>;
  setTheme: (theme: ThemeId) => Promise<void>;
  setUiZoom: (percent: number) => void;
  stepUiZoom: (direction: 1 | -1) => void;
  resetUiZoom: () => void;
  setIconStyle: (iconStyle: IconStyleId) => Promise<void>;
  updateTerminalConfig: (patch: {
    terminal_mode?: TerminalLaunchMode;
    custom_terminal_command?: string;
  }) => Promise<void>;
  openTerminalHere: (dir: string) => Promise<void>;
  setSort: (field: SortField, order: SortOrder) => Promise<void>;
  setViewModeStyle: (mode: ViewModeStyle) => Promise<void>;
  setGroupBy: (groupBy: GroupByMode) => Promise<void>;
  toggleCompactView: () => Promise<void>;
  toggleShowCheckboxes: () => Promise<void>;
  setCheckboxMode: (mode: CheckboxMode) => Promise<void>;
  toggleShowExtensions: () => Promise<void>;
  addFavorite: (label: string, path: string) => Promise<void>;
  removeFavorite: (path: string) => Promise<void>;
  hideFolder: (path: string) => Promise<void>;
  hidePaths: (pane: PaneId, paths: string[]) => Promise<void>;
  unhidePath: (path: string) => Promise<void>;
  unhidePaths: (pane: PaneId, paths: string[]) => Promise<void>;
  unhideAllFolders: () => Promise<void>;
  sendToVault: (pane: PaneId, paths: string[]) => Promise<void>;
  clearPendingVaultPaths: () => void;

  upsertJob: (job: JobProgress) => void;
  cancelJob: (id: string) => Promise<void>;
  clearFinishedJobs: () => Promise<void>;

  pushToast: (kind: ToastMessage["kind"], text: string) => void;
  dismissToast: (id: string) => void;

  openDiskMap: (path: string) => void;
  selectDiskMapTab: (id: string) => void;
  setDiskMapPath: (id: string, path: string) => void;
  runDiskMapScan: (id: string, path: string) => Promise<void>;
  closeDiskMapTab: (id: string) => void;
  setDiskMapStack: (id: string, stack: DiskNode[]) => void;
  setDiskMapMode: (id: string, mode: DiskMapMode) => void;
  resetDiskMapTabToOverview: (id: string) => void;
  loadDiskOverview: (force?: boolean) => Promise<void>;
  pauseDiskOverview: () => void;
  resumeDiskOverview: () => Promise<void>;

  openNewGitTab: (initialPath: string) => void;
  selectGitTab: (id: string) => void;
  closeGitTab: (id: string) => void;
  setGitTabPathInput: (id: string, value: string) => void;
  inspectGitTab: (id: string, path: string) => Promise<void>;
  selectGitTabCommit: (id: string, commitHash: string) => Promise<void>;
  checkoutGitTabBranch: (id: string, branch: string) => Promise<void>;
  setGitTabViewMode: (id: string, mode: "preview" | "raw") => void;

  openToolPage: (page: ToolPageId) => void;
  toggleToolPage: (page: ToolPageId) => void;
  selectWorkspacePage: (page: WorkspacePageId) => void;
  closeToolPage: (page: ToolPageId) => void;
  openLanShare: (path: string) => void;

  openNewSshWorkspace: (initialSession?: SshWorkspaceInitialSession) => void;
  launchInSshWorkspace: (request: SshWorkspaceLaunchInput) => void;
  consumeSshWorkspaceRequest: (workspaceId: string, requestId: string) => void;
  focusSshWorkspace: (id: string) => void;
  closeSshWorkspace: (id: string) => void;
  setSshWorkspaceSessionCount: (id: string, count: number) => void;

  openRootPrompt: (reason?: string, retry?: () => Promise<void>) => void;
  closeRootPrompt: () => void;
  unlockRoot: (password: string) => Promise<boolean>;
  lockRoot: () => Promise<void>;
}

function isPermissionDeniedError(err: unknown): boolean {
  const s = String(err).toLowerCase();
  return (
    s.includes("permission denied") ||
    s.includes("permission_denied") ||
    s.includes("permissiondenied") ||
    s.includes("os error 13") ||
    s.includes("root session locked")
  );
}

const DEFAULT_CONFIG: AppConfig = {
  favorites: [{ label: "Home", path: "/home" }],
  hidden_paths: [],
  show_hidden: false,
  folders_first: true,
  sort_field: "name",
  sort_order: "asc",
  root_mode: false,
  toolbar_buttons: [
    "copy",
    "move",
    "new_folder",
    "rename",
    "batch_rename",
    "delete",
    "search",
    "swap",
    "refresh",
  ],
  theme: readCachedTheme(),
  icon_style: "outline",
  terminal_mode: "system",
  custom_terminal_command: "",
  dual_pane: false,
  view_mode: "details",
  group_by: "none",
  compact_view: false,
  show_checkboxes: true,
  show_extensions: true,
  checkbox_mode: "on_select",
  ui_zoom: DEFAULT_UI_ZOOM,
};

let uiZoomSaveTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleSaveUiZoom(getCfg: () => AppConfig, percent: number): void {
  if (!isTauriRuntime()) return;
  if (uiZoomSaveTimer !== null) {
    clearTimeout(uiZoomSaveTimer);
  }
  uiZoomSaveTimer = setTimeout(() => {
    uiZoomSaveTimer = null;
    const latest = { ...getCfg(), ui_zoom: percent };
    void ipc.saveConfig(latest).catch(() => {});
  }, 250);
}

function makeEmptyPane(rootPath: string): PaneState {
  return {
    rootPath,
    expandedPaths: [rootPath],
    childrenMap: {},
    selectedPaths: [],
    focusedPath: null,
    anchorPath: null,
    loadingPaths: [],
    viewMode: "tree",
    error: null,
    history: [rootPath],
    historyIndex: 0,
  };
}

function buildListOptions(cfg: AppConfig): ListOptions {
  return {
    show_hidden: cfg.show_hidden,
    hidden_paths: cfg.hidden_paths,
    sort_field: cfg.sort_field,
    sort_order: cfg.sort_order,
    folders_first: cfg.folders_first,
  };
}

const DEFAULT_PLATFORM: PlatformCapabilities = {
  platform: "linux",
  supports_trash: true,
  supports_root: true,
  supports_drives: true,
  supports_app_manager: true,
  supports_git: true,
  supports_ssh: true,
  supports_system_open: true,
  supports_dev_cleanup: true,
};

async function runOverviewScanQueue(
  get: () => XolenStore,
  set: (partial: Partial<XolenStore> | ((s: XolenStore) => Partial<XolenStore>)) => void,
  targets: DiskUsageTarget[],
  loadId: number,
): Promise<void> {
  const queue = [...targets];
  const concurrency = Math.min(3, Math.max(1, queue.length));
  const worker = async () => {
    while (queue.length > 0) {
      if (get().diskOverview.loadId !== loadId) return;
      const next = queue.shift();
      if (!next) return;
      try {
        const item = await ipc.diskOverviewScanDir(next.path, next.group, next.name);
        if (get().diskOverview.loadId !== loadId) return;
        set((s) => ({
          diskOverview: {
            ...s.diskOverview,
            itemsByPath: { ...s.diskOverview.itemsByPath, [item.path]: item },
            pendingPaths: s.diskOverview.pendingPaths.filter((p) => p !== next.path),
          },
        }));
      } catch {
        if (get().diskOverview.loadId !== loadId) return;
        set((s) => ({
          diskOverview: {
            ...s.diskOverview,
            itemsByPath: {
              ...s.diskOverview.itemsByPath,
              [next.path]: {
                name: next.name,
                path: next.path,
                group: next.group,
                size: 0,
                file_count: 0,
                is_restricted: true,
              },
            },
            pendingPaths: s.diskOverview.pendingPaths.filter((p) => p !== next.path),
          },
        }));
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  if (get().diskOverview.loadId !== loadId) return;
  set((s) => ({
    diskOverview: {
      ...s.diskOverview,
      scanningDirs: false,
      paused: false,
      pendingPaths: [],
    },
  }));
}

export const useXolenStore = create<XolenStore>((set, get) => ({
  initialized: false,
  startupReady: false,
  startupStatus: "Starting XOLEN...",
  platform: DEFAULT_PLATFORM,
  homeDir: "/",
  activePane: "left",
  panes: {
    left: makeEmptyPane("/"),
    right: makeEmptyPane("/"),
  },
  config: DEFAULT_CONFIG,
  drives: [],
  trashEntries: [],
  jobs: {},
  clipboard: null,
  toasts: [],
  uiZoomHudSeq: 0,
  openToolPages: [],
  activeWorkspacePage: "files",
  lanDefaultRoot: "",
  pendingVaultPaths: [],
  diskMapTabs: [],
  activeDiskMapId: null,
  diskOverview: {
    loaded: false,
    loadingDrives: false,
    scanningDirs: false,
    paused: false,
    drives: [],
    targets: [],
    itemsByPath: {},
    pendingPaths: [],
    error: null,
    loadId: 0,
  },
  gitTabs: [],
  activeGitTabId: null,
  sshWorkspaces: [],
  activeSshWorkspaceId: null,
  updateCheckResult: null,
  updateCheckLoading: false,
  updateCheckError: null,
  updatePackageKind: "",
  updateProgress: null,
  updateDownloading: false,
  updateInstalling: false,
  updateDownloadedPath: null,
  updateBannerDismissed: false,
  rootUnlocked: false,
  rootPromptOpen: false,
  rootPromptReason: null,
  rootPromptError: null,
  rootUnlocking: false,
  rootPendingRetry: null,
  archivePasswordPrompt: null,
  archivePasswordChangeTarget: null,
  archiveExtractPicker: null,
  archiveViewerTabs: [],
  activeArchiveTabId: null,
  archiveQueue: [],
  archiveQueueRunning: false,

  init: async () => {
    if (get().initialized) return;
    applyThemeToDocument(readCachedTheme());
    if (!isTauriRuntime()) {
      set({ initialized: true, startupReady: true, startupStatus: "Ready" });
      return;
    }
    set({ startupStatus: "Loading settings & drives..." });
    try {
      const [platform, home, cfg, drives] = await Promise.all([
        ipc.getPlatformCapabilities().catch(() => DEFAULT_PLATFORM),
        ipc.getHomeDir(),
        ipc.loadConfig(),
        ipc.listDrives(),
      ]);

      const normalizedTheme = normalizeThemeId(cfg.theme);
      applyThemeToDocument(normalizedTheme);
      const normalizedZoom = clampUiZoom(cfg.ui_zoom);
      if (isDesktopZoomSupported(platform.platform)) {
        void applyWebviewZoom(normalizedZoom, platform.platform);
      }
      const isNarrowMobile =
        platform.platform === "android" ||
        platform.platform === "ios" ||
        (typeof window !== "undefined" && window.innerWidth < 768);

      set({
        initialized: true,
        startupStatus: "Opening workspace...",
        platform,
        homeDir: home,
        config: {
          ...cfg,
          theme: normalizedTheme,
          ui_zoom: normalizedZoom,
          dual_pane: isNarrowMobile ? false : (cfg.dual_pane ?? false),
          root_mode: false,
        },
        drives,
        panes: {
          left: makeEmptyPane(home),
          right: makeEmptyPane(home),
        },
      });

      await Promise.all([
        get().loadDirectory("left", home),
        get().loadDirectory("right", home),
      ]);

      set({ startupStatus: "Ready" });

      await ipc.onJobProgress((progress) => {
        get().upsertJob(progress);
        if (progress.status === "completed") {
          void get().refreshBothPanes();
        }
      });
    } catch (err) {
      get().pushToast("error", `Initialization failed: ${String(err)}`);
    } finally {
      set({ initialized: true, startupReady: true, startupStatus: "Ready" });
    }
  },

  setActivePane: (pane) => set({ activePane: pane }),

  clearPaneError: (pane) =>
    set((s) => ({
      panes: {
        ...s.panes,
        [pane]: { ...s.panes[pane], error: null },
      },
    })),

  navigateRoot: async (pane, path) => {
    set((s) => {
      const cur = s.panes[pane];
      const baseHistory = cur.history.slice(0, cur.historyIndex + 1);
      const nextHistory =
        baseHistory[baseHistory.length - 1] === path ? baseHistory : [...baseHistory, path];
      return {
        activePane: pane,
        panes: {
          ...s.panes,
          [pane]: {
            ...cur,
            rootPath: path,
            expandedPaths: [path],
            selectedPaths: [],
            focusedPath: path,
            viewMode: "tree",
            error: null,
            history: nextHistory,
            historyIndex: nextHistory.length - 1,
          },
        },
      };
    });
    await get().loadDirectory(pane, path);
  },

  navigateBack: async (pane) => {
    const cur = get().panes[pane];
    if (cur.historyIndex <= 0) return;
    const nextIdx = cur.historyIndex - 1;
    const targetPath = cur.history[nextIdx];
    set((s) => ({
      activePane: pane,
      panes: {
        ...s.panes,
        [pane]: {
          ...s.panes[pane],
          rootPath: targetPath,
          expandedPaths: [targetPath],
          selectedPaths: [],
          focusedPath: targetPath,
          viewMode: "tree",
          error: null,
          historyIndex: nextIdx,
        },
      },
    }));
    await get().loadDirectory(pane, targetPath);
  },

  navigateForward: async (pane) => {
    const cur = get().panes[pane];
    if (cur.historyIndex >= cur.history.length - 1) return;
    const nextIdx = cur.historyIndex + 1;
    const targetPath = cur.history[nextIdx];
    set((s) => ({
      activePane: pane,
      panes: {
        ...s.panes,
        [pane]: {
          ...s.panes[pane],
          rootPath: targetPath,
          expandedPaths: [targetPath],
          selectedPaths: [],
          focusedPath: targetPath,
          viewMode: "tree",
          error: null,
          historyIndex: nextIdx,
        },
      },
    }));
    await get().loadDirectory(pane, targetPath);
  },

  loadDirectory: async (pane, path) => {
    if (!isTauriRuntime()) return;
    set((s) => ({
      panes: {
        ...s.panes,
        [pane]: {
          ...s.panes[pane],
          loadingPaths: Array.from(new Set([...s.panes[pane].loadingPaths, path])),
          error: null,
        },
      },
    }));

    try {
      const uri = path.startsWith("archive://")
        ? path
        : path.includes("!")
          ? `archive://${path}`
          : `file://${path}`;
      const entries = await ipc.listDir(uri, buildListOptions(get().config));
      set((s) => ({
        panes: {
          ...s.panes,
          [pane]: {
            ...s.panes[pane],
            childrenMap: {
              ...s.panes[pane].childrenMap,
              [path]: entries,
            },
            loadingPaths: s.panes[pane].loadingPaths.filter((p) => p !== path),
          },
        },
      }));
    } catch (err) {
      set((s) => {
        const currentPane = s.panes[pane];
        const isRootError = path === currentPane.rootPath;
        return {
          panes: {
            ...s.panes,
            [pane]: {
              ...currentPane,
              loadingPaths: currentPane.loadingPaths.filter((p) => p !== path),
              expandedPaths: isRootError
                ? currentPane.expandedPaths
                : currentPane.expandedPaths.filter((p) => p !== path),
              error: isRootError ? String(err) : currentPane.error,
            },
          },
        };
      });
      get().pushToast("error", String(err));
    }
  },

  toggleExpand: async (pane, path) => {
    const current = get().panes[pane];
    const isExpanded = current.expandedPaths.includes(path);
    if (isExpanded) {
      set((s) => ({
        panes: {
          ...s.panes,
          [pane]: {
            ...s.panes[pane],
            expandedPaths: s.panes[pane].expandedPaths.filter((p) => p !== path),
          },
        },
      }));
    } else {
      set((s) => ({
        panes: {
          ...s.panes,
          [pane]: {
            ...s.panes[pane],
            expandedPaths: [...s.panes[pane].expandedPaths, path],
          },
        },
      }));
      await get().loadDirectory(pane, path);
    }
  },

  refreshPane: async (pane) => {
    const p = get().panes[pane];
    if (p.viewMode === "trash") {
      await get().loadTrash();
      return;
    }
    set((s) => ({
      panes: {
        ...s.panes,
        [pane]: {
          ...s.panes[pane],
          selectedPaths: [],
          anchorPath: null,
          error: null,
        },
      },
    }));
    const toReload = Array.from(new Set([p.rootPath, ...p.expandedPaths]));
    await Promise.all(toReload.map((dir) => get().loadDirectory(pane, dir)));
  },

  refreshBothPanes: async () => {
    await Promise.all([get().refreshPane("left"), get().refreshPane("right")]);
  },

  swapPanes: () =>
    set((s) => ({
      panes: {
        left: s.panes.right,
        right: s.panes.left,
      },
      activePane: s.activePane === "left" ? "right" : "left",
    })),

  setFocused: (pane, path) =>
    set((s) => ({
      activePane: pane,
      panes: {
        ...s.panes,
        [pane]: {
          ...s.panes[pane],
          focusedPath: path,
        },
      },
    })),

  toggleSelect: (pane, path, isDir = false) => {
    set((s) => {
      const p = s.panes[pane];
      const selected = new Set(p.selectedPaths);
      const children = isDir ? p.childrenMap[path] ?? [] : [];

      if (isDir && children.length > 0) {
        const allChildrenSelected = children.every((c) => selected.has(c.path));
        if (allChildrenSelected) {
          children.forEach((c) => selected.delete(c.path));
          selected.delete(path);
        } else {
          children.forEach((c) => selected.add(c.path));
          selected.add(path);
        }
      } else if (selected.has(path)) {
        selected.delete(path);
      } else {
        selected.add(path);
      }

      return {
        activePane: pane,
        panes: {
          ...s.panes,
          [pane]: {
            ...p,
            focusedPath: path,
            anchorPath: path,
            selectedPaths: Array.from(selected),
          },
        },
      };
    });
  },

  selectSingle: (pane, path) =>
    set((s) => ({
      activePane: pane,
      panes: {
        ...s.panes,
        [pane]: {
          ...s.panes[pane],
          focusedPath: path,
          anchorPath: path,
          selectedPaths: [path],
        },
      },
    })),

  selectRange: (pane, orderedPaths, targetPath, additive = false) =>
    set((s) => {
      const p = s.panes[pane];
      const anchor = p.anchorPath ?? p.focusedPath ?? targetPath;
      const nextSelected = computeRangeSelection(
        orderedPaths,
        anchor,
        targetPath,
        p.selectedPaths,
        additive,
      );
      return {
        activePane: pane,
        panes: {
          ...s.panes,
          [pane]: {
            ...p,
            focusedPath: targetPath,
            anchorPath: anchor,
            selectedPaths: nextSelected,
          },
        },
      };
    }),

  setSelection: (pane, selectedPaths, focusedPath, anchorPath) =>
    set((s) => {
      const p = s.panes[pane];
      return {
        activePane: pane,
        panes: {
          ...s.panes,
          [pane]: {
            ...p,
            selectedPaths,
            focusedPath: focusedPath !== undefined ? focusedPath : p.focusedPath,
            anchorPath: anchorPath !== undefined ? anchorPath : p.anchorPath,
          },
        },
      };
    }),

  clearSelection: (pane) =>
    set((s) => ({
      panes: {
        ...s.panes,
        [pane]: { ...s.panes[pane], selectedPaths: [], anchorPath: null },
      },
    })),

  selectAllInDir: (pane, dirPath) =>
    set((s) => {
      const p = s.panes[pane];
      const children = p.childrenMap[dirPath] ?? [];
      return {
        panes: {
          ...s.panes,
          [pane]: {
            ...p,
            selectedPaths: Array.from(new Set([...p.selectedPaths, ...children.map((c) => c.path)])),
          },
        },
      };
    }),

  invertSelectionInDir: (pane, dirPath) =>
    set((s) => {
      const p = s.panes[pane];
      const children = p.childrenMap[dirPath] ?? [];
      const selected = new Set(p.selectedPaths);
      for (const c of children) {
        if (selected.has(c.path)) selected.delete(c.path);
        else selected.add(c.path);
      }
      return {
        panes: {
          ...s.panes,
          [pane]: {
            ...p,
            selectedPaths: Array.from(selected),
          },
        },
      };
    }),

  setViewMode: async (pane, mode) => {
    set((s) => ({
      activePane: pane,
      panes: {
        ...s.panes,
        [pane]: { ...s.panes[pane], viewMode: mode },
      },
    }));
    if (mode === "trash") {
      await get().loadTrash();
    }
  },

  loadDrives: async () => {
    if (!isTauriRuntime()) return;
    try {
      const drives = await ipc.listDrives();
      set({ drives });
    } catch (err) {
      get().pushToast("error", `Failed to list drives: ${String(err)}`);
    }
  },

  unmountDrive: async (devicePath) => {
    try {
      await ipc.unmountDrive(devicePath);
      get().pushToast("success", `Safely unmounted ${devicePath}`);
      await get().loadDrives();
    } catch (err) {
      get().pushToast("error", `Unmount failed: ${String(err)}`);
    }
  },

  loadTrash: async () => {
    if (!isTauriRuntime()) return;
    try {
      const trashEntries = await ipc.trashList();
      set({ trashEntries });
    } catch (err) {
      get().pushToast("error", `Failed to load trash: ${String(err)}`);
    }
  },

  restoreTrash: async (ids) => {
    try {
      const count = await ipc.trashRestore(ids);
      get().pushToast("success", `Restored ${count} item(s) from Trash`);
      await Promise.all([get().loadTrash(), get().refreshBothPanes()]);
    } catch (err) {
      get().pushToast("error", `Restore failed: ${String(err)}`);
    }
  },

  purgeTrash: async (ids) => {
    try {
      const count = await ipc.trashPurge(ids);
      get().pushToast("success", `Permanently deleted ${count} item(s)`);
      await get().loadTrash();
    } catch (err) {
      get().pushToast("error", `Purge failed: ${String(err)}`);
    }
  },

  transferToOtherPane: async (kind, explicitPaths) => {
    const srcPaneId = get().activePane;
    const dstPaneId: PaneId = srcPaneId === "left" ? "right" : "left";
    const srcPane = get().panes[srcPaneId];
    const dstPane = get().panes[dstPaneId];

    const sources =
      explicitPaths && explicitPaths.length > 0
        ? explicitPaths
        : srcPane.selectedPaths.length > 0
          ? srcPane.selectedPaths
          : srcPane.focusedPath && srcPane.focusedPath !== srcPane.rootPath
            ? [srcPane.focusedPath]
            : [];

    if (sources.length === 0) {
      get().pushToast("info", "Select or focus at least one item first.");
      return;
    }

    const destDir = dstPane.rootPath;
    try {
      await ipc.startTransfer(kind, sources, destDir, "rename", get().config.root_mode);
      get().clearSelection(srcPaneId);
      get().pushToast(
        "info",
        `${kind === "copy" ? "Copying" : "Moving"} ${sources.length} item(s) → ${destDir}`,
      );
      if (get().config.root_mode) {
        await get().refreshBothPanes();
      }
    } catch (err) {
      get().pushToast("error", String(err));
    }
  },

  duplicatePaths: async (paths) => {
    if (paths.length === 0) return;
    const grouped = new Map<string, string[]>();
    for (const p of paths) {
      const dir = parentPath(p);
      const list = grouped.get(dir) ?? [];
      list.push(p);
      grouped.set(dir, list);
    }
    try {
      for (const [dir, groupPaths] of grouped.entries()) {
        await ipc.startTransfer("copy", groupPaths, dir, "rename", get().config.root_mode);
      }
      get().pushToast("info", `Duplicating ${paths.length} item(s)...`);
      if (get().config.root_mode) {
        await get().refreshBothPanes();
      }
    } catch (err) {
      get().pushToast("error", String(err));
    }
  },

  copyToClipboard: (mode, explicitPaths) => {
    const pane = get().panes[get().activePane];
    const paths =
      explicitPaths && explicitPaths.length > 0
        ? explicitPaths
        : pane.selectedPaths.length > 0
          ? pane.selectedPaths
          : pane.focusedPath
            ? [pane.focusedPath]
            : [];
    if (paths.length === 0) return;
    set({ clipboard: { mode, paths } });
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(paths.join("\n")).catch(() => {});
    }
    get().pushToast(
      "info",
      `${mode === "copy" ? "Copied to clipboard" : "Cut"}: ${paths.length} item(s)`,
    );
  },

  copyPathsText: async (paths) => {
    if (paths.length === 0) return;
    const text = paths.join("\n");
    try {
      await navigator.clipboard.writeText(text);
      get().pushToast("success", `Copied ${paths.length === 1 ? "path" : `${paths.length} paths`} to clipboard`);
    } catch {
      get().pushToast("error", "Could not access system clipboard");
    }
  },

  pasteFromClipboard: async () => {
    const clip = get().clipboard;
    if (!clip || clip.paths.length === 0) return;
    const dstDir = get().panes[get().activePane].rootPath;
    try {
      await ipc.startTransfer(
        clip.mode === "copy" ? "copy" : "move",
        clip.paths,
        dstDir,
        "rename",
        get().config.root_mode,
      );
      if (clip.mode === "cut") set({ clipboard: null });
      await get().refreshBothPanes();
    } catch (err) {
      get().pushToast("error", String(err));
    }
  },

  createNewFolder: async (name, parentDir) => {
    const paneId = get().activePane;
    const pane = get().panes[paneId];
    const baseDir = parentDir ?? pane.rootPath;
    const target = joinPath(baseDir, name.trim());
    try {
      await ipc.createDir(`file://${target}`, get().config.root_mode);
      await get().refreshBothPanes();
      get().pushToast("success", `Created folder "${name}"`);
    } catch (err) {
      if (get().platform.supports_root && isPermissionDeniedError(err)) {
        get().openRootPrompt(
          `Root permission is required to create "${target}". Enter your password once for this session.`,
          async () => {
            await ipc.createDir(`file://${target}`, true);
            await get().refreshBothPanes();
            get().pushToast("success", `Created folder "${name}"`);
          },
        );
        return;
      }
      get().pushToast("error", String(err));
    }
  },

  createNewFile: async (name, parentDir, openInEditor = false) => {
    const paneId = get().activePane;
    const pane = get().panes[paneId];
    const baseDir = parentDir ?? pane.rootPath;
    const cleanName = name.trim();
    const target = joinPath(baseDir, cleanName);
    const uri = `file://${target}`;
    try {
      await ipc.createFile(uri);
      await get().refreshBothPanes();
      get().pushToast("success", `Created file "${cleanName}"`);
      if (openInEditor) {
        const entry = await ipc.stat(uri);
        useViewerStore.getState().openViewer(entry, "text", []);
      }
    } catch (err) {
      get().pushToast("error", String(err));
    }
  },

  renamePath: async (oldPath, newName) => {
    const target = joinPath(parentPath(oldPath), newName.trim());
    try {
      await ipc.rename(`file://${oldPath}`, `file://${target}`, get().config.root_mode);
      await get().refreshBothPanes();
      get().pushToast("success", `Renamed to "${newName}"`);
    } catch (err) {
      if (get().platform.supports_root && isPermissionDeniedError(err)) {
        get().openRootPrompt(
          `Root permission is required to rename "${oldPath}". Enter your password once for this session.`,
          async () => {
            await ipc.rename(`file://${oldPath}`, `file://${target}`, true);
            await get().refreshBothPanes();
            get().pushToast("success", `Renamed to "${newName}"`);
          },
        );
        return;
      }
      get().pushToast("error", String(err));
    }
  },

  deleteSelected: async (permanent, explicitPaths) => {
    const paneId = get().activePane;
    const pane = get().panes[paneId];
    const targets =
      explicitPaths && explicitPaths.length > 0
        ? explicitPaths
        : pane.selectedPaths.length > 0
          ? pane.selectedPaths
          : pane.focusedPath && pane.focusedPath !== pane.rootPath
            ? [pane.focusedPath]
            : [];

    if (targets.length === 0) return;

    try {
      await ipc.deleteItems(
        targets.map((p) => `file://${p}`),
        permanent,
        get().config.root_mode,
      );
      get().clearSelection(paneId);
      await get().refreshBothPanes();
      get().pushToast(
        "success",
        permanent
          ? `Permanently deleted ${targets.length} item(s)`
          : `Moved ${targets.length} item(s) to Trash`,
      );
    } catch (err) {
      if (get().platform.supports_root && isPermissionDeniedError(err)) {
        get().openRootPrompt(
          `Root permission is required to delete ${targets.length} item(s). Enter your password once for this session.`,
          async () => {
            await ipc.deleteItems(
              targets.map((p) => `file://${p}`),
              permanent,
              true,
            );
            get().clearSelection(paneId);
            await get().refreshBothPanes();
            get().pushToast("success", `Deleted ${targets.length} item(s) with root access`);
          },
        );
        return;
      }
      get().pushToast("error", String(err));
    }
  },

  openItem: async (entry, siblings = []) => {
    const platformName = get().platform.platform;
    if (entry.kind === "directory") {
      if (platformName === "android") {
        await get().navigateRoot(get().activePane, entry.path);
      } else {
        await get().toggleExpand(get().activePane, entry.path);
      }
      return;
    }
    if (!entry.uri.startsWith("archive://") && isInstallerFile(entry.path, platformName)) {
      if (platformName === "android") {
        if (window.XolenAndroid?.installApk) {
          const err = window.XolenAndroid.installApk(entry.path);
          if (err === "permission_required") {
            get().pushToast(
              "info",
              "Allow 'Install unknown apps' for XOLEN, then tap the APK again.",
            );
          } else if (err) {
            get().pushToast("error", `Could not launch APK installer: ${err}`);
          }
        } else {
          get().pushToast("error", "Native Android APK installer bridge is not available.");
        }
        return;
      }
      try {
        await ipc.openInstaller(entry.path);
      } catch (err) {
        get().pushToast("error", `Could not launch installer for ${entry.name}: ${String(err)}`);
      }
      return;
    }
    if (entry.kind === "archive") {
      get().openArchiveViewer(entry.path);
      return;
    }
    const viewerKind = detectViewerKind(entry);
    if (viewerKind === "audio") {
      useViewerStore.getState().playAudioTrack(entry, siblings);
      return;
    }
    if (viewerKind) {
      useViewerStore.getState().openViewer(entry, viewerKind, siblings);
      return;
    }
    try {
      await ipc.openSystem(entry.path);
    } catch (err) {
      get().pushToast("error", `Could not open ${entry.name}: ${String(err)}`);
    }
  },

  packSelectedToZip: async (archiveName, explicitSources, outputDir, options) => {
    const paneId = get().activePane;
    const pane = get().panes[paneId];
    const sources =
      explicitSources && explicitSources.length > 0
        ? explicitSources
        : pane.selectedPaths.length > 0
          ? pane.selectedPaths
          : pane.focusedPath && pane.focusedPath !== pane.rootPath
            ? [pane.focusedPath]
            : [];
    if (sources.length === 0) {
      get().pushToast("info", "Select one or more items to compress.");
      return;
    }
    const cfg = get().config;
    const opts: ArchiveCreateOptions = options ?? {
      format: cfg.archive_default_format ?? "zip",
      compression_level: cfg.archive_compression_level ?? "normal",
      password: null,
    };
    const ext = `.${opts.format}`;
    const finalName = archiveName.toLowerCase().endsWith(ext)
      ? archiveName
      : `${archiveName.replace(/\.(zip|rar)$/i, "")}${ext}`;
    const outPath = joinPath(outputDir ?? pane.rootPath, finalName);
    const id = `arc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const job: ArchiveQueueJob = {
      id,
      archiveName: finalName,
      outputPath: outPath,
      sources,
      options: opts,
      status: "queued",
    };
    const wasRunning = get().archiveQueueRunning;
    set((s) => ({ archiveQueue: [...s.archiveQueue, job] }));
    get().clearSelection(paneId);
    get().pushToast(
      "info",
      wasRunning
        ? `Queued compression: ${finalName}`
        : `Compressing ${finalName} in background...`,
    );
    void get().processArchiveQueue();
  },

  processArchiveQueue: async () => {
    if (get().archiveQueueRunning) return;
    set({ archiveQueueRunning: true });

    try {
      while (true) {
        const nextJob = get().archiveQueue.find((j) => j.status === "queued");
        if (!nextJob) break;

        set((s) => ({
          archiveQueue: s.archiveQueue.map((j) =>
            j.id === nextJob.id ? { ...j, status: "running" } : j,
          ),
        }));

        try {
          const count = await ipc.archiveCreate(
            nextJob.sources,
            nextJob.outputPath,
            nextJob.options,
          );
          set((s) => ({
            archiveQueue: s.archiveQueue.map((j) =>
              j.id === nextJob.id ? { ...j, status: "completed", fileCount: count } : j,
            ),
          }));
          await get().refreshBothPanes();
          const encTag = nextJob.options.password ? " (encrypted)" : "";
          get().pushToast(
            "success",
            `Compression done: ${nextJob.archiveName} (${count} item(s))${encTag}`,
          );
        } catch (err) {
          const msg = String(err);
          set((s) => ({
            archiveQueue: s.archiveQueue.map((j) =>
              j.id === nextJob.id ? { ...j, status: "failed", error: msg } : j,
            ),
          }));
          get().pushToast("error", `Compression failed (${nextJob.archiveName}): ${msg}`);
        }
      }
    } finally {
      set({ archiveQueueRunning: false });
    }
  },

  dismissArchiveJob: (id) =>
    set((s) => ({
      archiveQueue: s.archiveQueue.filter((j) => j.id !== id || j.status === "running"),
    })),

  extractArchiveToOtherPane: async (archivePath, internalPrefix = null, password = null) => {
    const dstPaneId: PaneId = get().activePane === "left" ? "right" : "left";
    const baseDest = get().panes[dstPaneId].rootPath;
    let destDir = baseDest;
    if (get().config.archive_extract_subfolder) {
      const archiveBase = pathBaseName(archivePath).replace(
        /\.(tar\.gz|tgz|tar|zip|7z|rar|apk|jar|epub)$/i,
        "",
      );
      if (archiveBase) {
        destDir = joinPath(baseDest, archiveBase);
      }
    }
    await get().extractArchiveToDir(archivePath, internalPrefix, destDir, password);
  },

  extractArchiveToDir: async (archivePath, internalPrefix, destDir, password = null) => {
    try {
      const count = await ipc.archiveExtract(archivePath, internalPrefix, destDir, password);
      set({ archivePasswordPrompt: null });
      await get().refreshBothPanes();
      get().pushToast("success", `Extracted ${count} item(s) → ${destDir}`);
    } catch (err) {
      const msg = String(err);
      if (msg.includes("PASSWORD_REQUIRED:")) {
        set({
          archivePasswordPrompt: {
            archivePath,
            internalPrefix,
            destDir,
            error: password ? "Incorrect password. Please try again." : null,
          },
        });
        return;
      }
      set({ archivePasswordPrompt: null });
      get().pushToast("error", `Extract failed: ${msg}`);
    }
  },

  closeArchivePasswordPrompt: () => set({ archivePasswordPrompt: null }),

  openChangeArchivePassword: (archivePath) =>
    set({ archivePasswordChangeTarget: archivePath }),

  closeChangeArchivePassword: () =>
    set({ archivePasswordChangeTarget: null }),

  openArchiveExtractPicker: (archivePath, internalPrefix) =>
    set({ archiveExtractPicker: { archivePath, internalPrefix } }),

  closeArchiveExtractPicker: () => set({ archiveExtractPicker: null }),

  openArchiveViewer: (archivePath) =>
    set((s) => {
      const existing = s.archiveViewerTabs.find((t) => t.archivePath === archivePath);
      if (existing) {
        return { activeArchiveTabId: existing.id };
      }
      const id = `arcv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      return {
        archiveViewerTabs: [...s.archiveViewerTabs, { id, archivePath }],
        activeArchiveTabId: id,
      };
    }),

  selectArchiveTab: (id) =>
    set((s) => ({
      activeArchiveTabId: s.archiveViewerTabs.some((t) => t.id === id)
        ? id
        : s.activeArchiveTabId,
    })),

  minimizeArchiveViewer: () => set({ activeArchiveTabId: null }),

  closeArchiveTab: (id) =>
    set((s) => {
      const next = s.archiveViewerTabs.filter((t) => t.id !== id);
      const nextActive =
        s.activeArchiveTabId === id
          ? (next[next.length - 1]?.id ?? null)
          : s.activeArchiveTabId;
      return { archiveViewerTabs: next, activeArchiveTabId: nextActive };
    }),

  changeArchivePassword: async (archivePath, oldPassword, newPassword) => {
    try {
      const count = await ipc.archiveChangePassword(archivePath, oldPassword, newPassword);
      set({ archivePasswordChangeTarget: null });
      await get().refreshBothPanes();
      get().pushToast(
        "success",
        newPassword
          ? `Updated password on ${pathBaseName(archivePath)} (${count} item(s))`
          : `Removed password from ${pathBaseName(archivePath)} (${count} item(s))`,
      );
      return true;
    } catch (err) {
      get().pushToast("error", `Password update failed: ${String(err)}`);
      return false;
    }
  },

  updateArchiveConfig: async (patch) => {
    const nextCfg = { ...get().config, ...patch };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  updateLanConfig: async (patch) => {
    const nextCfg = { ...get().config, ...patch };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  updateSearchConfig: async (patch) => {
    const nextCfg = { ...get().config, ...patch };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  updateUpdaterConfig: async (patch) => {
    const nextCfg = { ...get().config, ...patch };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  setUpdateState: (patch) => set(patch),

  toggleShowHidden: async () => {
    const nextCfg = { ...get().config, show_hidden: !get().config.show_hidden };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
    await get().refreshBothPanes();
  },

  toggleRootMode: async () => {
    if (get().config.root_mode) {
      await get().lockRoot();
      return;
    }
    if (!get().platform.supports_root) {
      get().pushToast("error", "Root mode is only available on Linux desktop.");
      return;
    }
    get().openRootPrompt(
      "Enter your sudo password once for this app session. It will be cleared when Root Mode is turned off or the app closes.",
    );
  },

  openRootPrompt: (reason, retry) =>
    set({
      rootPromptOpen: true,
      rootPromptReason: reason ?? null,
      rootPromptError: null,
      rootPendingRetry: retry ?? null,
    }),

  closeRootPrompt: () =>
    set({
      rootPromptOpen: false,
      rootPromptReason: null,
      rootPromptError: null,
      rootUnlocking: false,
      rootPendingRetry: null,
    }),

  unlockRoot: async (password) => {
    set({ rootUnlocking: true, rootPromptError: null });
    try {
      await ipc.rootUnlock(password);
      const retry = get().rootPendingRetry;
      set((s) => ({
        rootUnlocked: true,
        rootUnlocking: false,
        rootPromptOpen: false,
        rootPromptReason: null,
        rootPromptError: null,
        rootPendingRetry: null,
        config: { ...s.config, root_mode: true },
      }));
      get().pushToast("success", "Root session unlocked for this app session");
      if (retry) {
        try {
          await retry();
        } catch (retryErr) {
          get().pushToast("error", String(retryErr));
        }
      }
      return true;
    } catch (err) {
      set({
        rootUnlocking: false,
        rootPromptError: String(err),
      });
      return false;
    }
  },

  lockRoot: async () => {
    if (isTauriRuntime()) {
      try {
        await ipc.rootLock();
      } catch {
        // ignore lock errors
      }
    }
    set((s) => ({
      rootUnlocked: false,
      config: { ...s.config, root_mode: false },
    }));
    get().pushToast("info", "Root session locked");
  },

  setTheme: async (theme) => {
    applyThemeToDocument(theme);
    const nextCfg = { ...get().config, theme };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  setIconStyle: async (icon_style) => {
    const nextCfg = { ...get().config, icon_style };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  updateTerminalConfig: async (patch) => {
    const nextCfg = { ...get().config, ...patch };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  openTerminalHere: async (dir) => {
    const cfg = get().config;
    const mode: TerminalLaunchMode = cfg.terminal_mode ?? "system";
    if (mode === "builtin") {
      get().launchInSshWorkspace({
        kind: "session",
        session: {
          kind: "local",
          title: pathBaseName(dir) || "Local Shell",
          cwd: dir,
        },
      });
      return;
    }
    try {
      const customCmd =
        mode === "custom" ? cfg.custom_terminal_command?.trim() || null : null;
      await ipc.openLocalTerminalHere(dir, customCmd);
    } catch (err) {
      get().pushToast("error", String(err));
    }
  },

  setViewModeStyle: async (view_mode) => {
    const nextCfg = { ...get().config, view_mode };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  setGroupBy: async (group_by) => {
    const nextCfg = { ...get().config, group_by };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  toggleCompactView: async () => {
    const nextCfg = { ...get().config, compact_view: !(get().config.compact_view ?? false) };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  toggleShowCheckboxes: async () => {
    const curMode = get().config.checkbox_mode ?? "on_select";
    const nextMode: CheckboxMode = curMode === "always" ? "on_select" : "always";
    const nextCfg = {
      ...get().config,
      checkbox_mode: nextMode,
      show_checkboxes: true,
    };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  setCheckboxMode: async (checkbox_mode) => {
    const nextCfg = {
      ...get().config,
      checkbox_mode,
      show_checkboxes: checkbox_mode !== "never",
    };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  toggleShowExtensions: async () => {
    const nextCfg = { ...get().config, show_extensions: !(get().config.show_extensions ?? true) };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  setDualPane: async (enabled) => {
    const nextCfg = { ...get().config, dual_pane: enabled };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  toggleDualPane: async () => {
    const current = get().config.dual_pane ?? false;
    await get().setDualPane(!current);
  },

  setUiZoom: (percent) => {
    const platformName = get().platform.platform;
    if (!isDesktopZoomSupported(platformName)) return;
    const next = clampUiZoom(percent);
    set((s) => ({
      config: { ...s.config, ui_zoom: next },
      uiZoomHudSeq: s.uiZoomHudSeq + 1,
    }));
    void applyWebviewZoom(next, platformName);
    scheduleSaveUiZoom(() => get().config, next);
  },

  stepUiZoom: (direction) => {
    const current = clampUiZoom(get().config.ui_zoom);
    get().setUiZoom(computeNextUiZoom(current, direction));
  },

  resetUiZoom: () => {
    get().setUiZoom(DEFAULT_UI_ZOOM);
  },

  setSort: async (field, order) => {
    const nextCfg = { ...get().config, sort_field: field, sort_order: order };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
    await get().refreshBothPanes();
  },

  addFavorite: async (label, path) => {
    const existing = get().config.favorites;
    if (existing.some((f) => f.path === path)) return;
    const nextCfg = { ...get().config, favorites: [...existing, { label, path }] };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
    get().pushToast("success", `Pinned "${label}" to Favorites`);
  },

  removeFavorite: async (path) => {
    const nextCfg = {
      ...get().config,
      favorites: get().config.favorites.filter((f) => f.path !== path),
    };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  hideFolder: async (path) => {
    await get().hidePaths(get().activePane, [path]);
  },

  hidePaths: async (pane, paths) => {
    const clean = Array.from(new Set(paths.filter(Boolean)));
    if (clean.length === 0) return;
    const nextCfg = {
      ...get().config,
      hidden_paths: Array.from(new Set([...get().config.hidden_paths, ...clean])),
    };
    set((s) => ({
      config: nextCfg,
      panes: {
        ...s.panes,
        [pane]: { ...s.panes[pane], selectedPaths: [], anchorPath: null },
      },
    }));
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
    await get().refreshBothPanes();
    get().pushToast(
      "info",
      clean.length === 1 ? `Hidden ${pathBaseName(clean[0])}` : `Hidden ${clean.length} items`,
    );
  },

  unhidePath: async (path) => {
    await get().unhidePaths(get().activePane, [path]);
  },

  unhidePaths: async (pane, paths) => {
    const clean = new Set(paths.filter(Boolean));
    if (clean.size === 0) return;
    const nextCfg = {
      ...get().config,
      hidden_paths: get().config.hidden_paths.filter((p) => !clean.has(p)),
    };
    set((s) => ({
      config: nextCfg,
      panes: {
        ...s.panes,
        [pane]: { ...s.panes[pane], selectedPaths: [], anchorPath: null },
      },
    }));
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
    await get().refreshBothPanes();
    get().pushToast(
      "success",
      clean.size === 1
        ? `Unhidden ${pathBaseName(Array.from(clean)[0])}`
        : `Unhidden ${clean.size} items`,
    );
  },

  unhideAllFolders: async () => {
    const nextCfg = { ...get().config, hidden_paths: [] };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
    await get().refreshBothPanes();
    get().pushToast("success", "Restored all hidden folders");
  },

  clearPendingVaultPaths: () => set({ pendingVaultPaths: [] }),

  sendToVault: async (pane, paths) => {
    const clean = Array.from(new Set(paths.filter(Boolean)));
    if (clean.length === 0) return;
    try {
      const status = await ipc.vaultStatus();
      if (status.unlocked) {
        const added = await ipc.vaultAddFiles(clean, true);
        set((s) => ({
          pendingVaultPaths: [],
          panes: {
            ...s.panes,
            [pane]: { ...s.panes[pane], selectedPaths: [], anchorPath: null },
          },
        }));
        await get().refreshBothPanes();
        get().pushToast(
          "success",
          `Moved ${added.length} item(s) into Encrypted Vault`,
        );
      } else {
        set((s) => ({
          pendingVaultPaths: clean,
          ...openToolPageState(s.openToolPages, "vault"),
        }));
        get().pushToast(
          "info",
          `${clean.length} item(s) queued — unlock or initialize Vault to encrypt & hide them.`,
        );
      }
    } catch (err) {
      get().pushToast("error", String(err));
    }
  },

  upsertJob: (job) =>
    set((s) => ({
      jobs: { ...s.jobs, [job.id]: job },
    })),

  cancelJob: async (id) => {
    await ipc.cancelJob(id);
  },

  clearFinishedJobs: async () => {
    await ipc.clearFinishedJobs();
    set((s) => {
      const active: Record<string, JobProgress> = {};
      Object.values(s.jobs).forEach((j) => {
        if (j.status === "running") active[j.id] = j;
      });
      return {
        jobs: active,
        archiveQueue: s.archiveQueue.filter(
          (j) => j.status === "running" || j.status === "queued",
        ),
      };
    });
  },

  pushToast: (kind, text) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, kind, text }] }));
    setTimeout(() => get().dismissToast(id), 4500);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  openToolPage: (page) =>
    set((s) => openToolPageState(s.openToolPages, page)),

  toggleToolPage: (page) =>
    set((s) =>
      toggleToolPageState(s.openToolPages, s.activeWorkspacePage, page),
    ),

  selectWorkspacePage: (page) =>
    set((s) => selectWorkspacePageState(s.openToolPages, page)),

  closeToolPage: (page) =>
    set((s) => {
      const next = closeToolPageState(
        s.openToolPages,
        s.activeWorkspacePage,
        page,
      );
      if (page === "disk-map") {
        return { ...next, diskMapTabs: [], activeDiskMapId: null };
      }
      if (page === "git") {
        return { ...next, gitTabs: [], activeGitTabId: null };
      }
      if (page === "ssh") {
        return { ...next, sshWorkspaces: [], activeSshWorkspaceId: null };
      }
      return next;
    }),

  openLanShare: (path) =>
    set((s) => ({
      lanDefaultRoot: path,
      ...openToolPageState(s.openToolPages, "lan"),
    })),

  openDiskMap: (path) => {
    const id = `dm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const tab: DiskMapTabState = {
      id,
      scanPath: path,
      rootNode: null,
      stack: [],
      loading: false,
      error: null,
      scanId: 0,
    };
    set((s) => ({
      diskMapTabs: [...s.diskMapTabs, tab],
      activeDiskMapId: id,
      ...openToolPageState(s.openToolPages, "disk-map"),
    }));
  },

  selectDiskMapTab: (id) =>
    set((s) => ({
      activeDiskMapId: s.diskMapTabs.some((t) => t.id === id) ? id : s.activeDiskMapId,
      ...openToolPageState(s.openToolPages, "disk-map"),
    })),

  setDiskMapPath: (id, path) =>
    set((s) => ({
      diskMapTabs: s.diskMapTabs.map((t) =>
        t.id === id
          ? {
              ...t,
              scanPath: path,
              rootNode: null,
              stack: [],
              loading: false,
              error: null,
              scanId: t.scanId + 1,
            }
          : t,
      ),
    })),

  runDiskMapScan: async (id, path) => {
    const existing = get().diskMapTabs.find((t) => t.id === id);
    if (!existing) return;
    const nextScanId = existing.scanId + 1;
    set((s) => ({
      diskMapTabs: s.diskMapTabs.map((t) =>
        t.id === id
          ? { ...t, scanPath: path, loading: true, error: null, scanId: nextScanId }
          : t,
      ),
    }));

    try {
      const tree = await ipc.diskMap(path, 4);
      const latest = get().diskMapTabs.find((t) => t.id === id);
      if (!latest || latest.scanId !== nextScanId) return;

      set((s) => ({
        diskMapTabs: s.diskMapTabs.map((t) =>
          t.id === id
            ? { ...t, scanPath: path, rootNode: tree, stack: [tree], loading: false, error: null }
            : t,
        ),
      }));

      if (get().activeWorkspacePage !== "disk-map" || get().activeDiskMapId !== id) {
        get().pushToast(
          "success",
          `Disk scan done: ${pathBaseName(path)} (${formatBytes(tree.size)})`,
        );
      }
    } catch (err) {
      const latest = get().diskMapTabs.find((t) => t.id === id);
      if (!latest || latest.scanId !== nextScanId) return;

      const message = String(err);
      set((s) => ({
        diskMapTabs: s.diskMapTabs.map((t) =>
          t.id === id ? { ...t, loading: false, error: message } : t,
        ),
      }));

      if (get().activeWorkspacePage !== "disk-map" || get().activeDiskMapId !== id) {
        get().pushToast("error", `Disk scan failed (${pathBaseName(path)}): ${message}`);
      }
    }
  },

  closeDiskMapTab: (id) =>
    set((s) => {
      const next = s.diskMapTabs.filter((t) => t.id !== id);
      const nextActive =
        s.activeDiskMapId === id
          ? (next[next.length - 1]?.id ?? null)
          : s.activeDiskMapId;
      if (next.length === 0) {
        return {
          diskMapTabs: next,
          activeDiskMapId: null,
          ...closeToolPageState(s.openToolPages, s.activeWorkspacePage, "disk-map"),
        };
      }
      return { diskMapTabs: next, activeDiskMapId: nextActive };
    }),

  setDiskMapStack: (id, stack) =>
    set((s) => ({
      diskMapTabs: s.diskMapTabs.map((t) => (t.id === id ? { ...t, stack } : t)),
    })),

  setDiskMapMode: (id, mode) =>
    set((s) => ({
      diskMapTabs: s.diskMapTabs.map((t) => (t.id === id ? { ...t, mode } : t)),
    })),

  resetDiskMapTabToOverview: (id) =>
    set((s) => ({
      diskMapTabs: s.diskMapTabs.map((t) =>
        t.id === id
          ? { ...t, rootNode: null, stack: [], loading: false, error: null, scanId: t.scanId + 1 }
          : t,
      ),
    })),

  loadDiskOverview: async (force = false) => {
    const cur = get().diskOverview;
    if (!force && (cur.loaded || cur.loadingDrives || cur.scanningDirs || cur.paused)) {
      return;
    }

    const loadId = cur.loadId + 1;
    set((s) => ({
      diskOverview: {
        ...s.diskOverview,
        loadingDrives: true,
        scanningDirs: false,
        paused: false,
        error: null,
        loadId,
        ...(force ? { itemsByPath: {}, pendingPaths: [] } : {}),
      },
    }));

    try {
      const [drives, targets] = await Promise.all([
        ipc.listDrives(),
        ipc.diskOverviewTargets(),
      ]);
      if (get().diskOverview.loadId !== loadId) return;

      const initialItems: Record<string, DiskUsageItem> = {};
      const toScan: DiskUsageTarget[] = [];
      for (const target of targets) {
        if (target.is_restricted) {
          initialItems[target.path] = {
            name: target.name,
            path: target.path,
            group: target.group,
            size: 0,
            file_count: 0,
            is_restricted: true,
          };
        } else {
          toScan.push(target);
        }
      }

      set((s) => ({
        drives,
        diskOverview: {
          ...s.diskOverview,
          loaded: true,
          loadingDrives: false,
          scanningDirs: toScan.length > 0,
          paused: false,
          drives,
          targets,
          itemsByPath: initialItems,
          pendingPaths: toScan.map((t) => t.path),
          error: null,
        },
      }));

      await runOverviewScanQueue(get, set, toScan, loadId);
    } catch (err) {
      if (get().diskOverview.loadId !== loadId) return;
      set((s) => ({
        diskOverview: {
          ...s.diskOverview,
          loadingDrives: false,
          scanningDirs: false,
          paused: false,
          error: String(err),
        },
      }));
    }
  },

  pauseDiskOverview: () =>
    set((s) => {
      if (!s.diskOverview.scanningDirs) return s;
      return {
        diskOverview: {
          ...s.diskOverview,
          scanningDirs: false,
          paused: true,
          // Bump loadId so active workers stop picking up the next folder
          loadId: s.diskOverview.loadId + 1,
        },
      };
    }),

  resumeDiskOverview: async () => {
    const cur = get().diskOverview;
    if (!cur.paused || cur.scanningDirs || cur.loadingDrives) return;

    const remaining = cur.targets.filter(
      (t) => !t.is_restricted && !(t.path in cur.itemsByPath),
    );
    if (remaining.length === 0) {
      set((s) => ({
        diskOverview: {
          ...s.diskOverview,
          paused: false,
          scanningDirs: false,
          pendingPaths: [],
        },
      }));
      return;
    }

    const loadId = cur.loadId + 1;
    set((s) => ({
      diskOverview: {
        ...s.diskOverview,
        paused: false,
        scanningDirs: true,
        pendingPaths: remaining.map((t) => t.path),
        loadId,
      },
    }));

    await runOverviewScanQueue(get, set, remaining, loadId);
  },

  openNewGitTab: (initialPath) => {
    const id = `git-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const tab: GitTabState = {
      id,
      targetPath: initialPath,
      pathInput: initialPath,
      summary: null,
      selectedCommit: null,
      diffText: "",
      viewMode: "preview",
      loadingRepo: false,
      loadingDiff: false,
      switchingBranch: false,
      error: null,
      repoReqId: 0,
      diffReqId: 0,
    };
    set((s) => ({
      gitTabs: [...s.gitTabs, tab],
      activeGitTabId: id,
      ...openToolPageState(s.openToolPages, "git"),
    }));
    void get().inspectGitTab(id, initialPath);
  },

  selectGitTab: (id) =>
    set((s) => ({
      activeGitTabId: s.gitTabs.some((t) => t.id === id) ? id : s.activeGitTabId,
      ...openToolPageState(s.openToolPages, "git"),
    })),

  openNewSshWorkspace: (initialSession) => {
    set((s) => {
      const nextNum = s.sshWorkspaces.length + 1;
      const id = `ssh-ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      return {
        sshWorkspaces: [
          ...s.sshWorkspaces,
          { id, title: `SSH #${nextNum}`, sessionCount: 0, initialSession },
        ],
        activeSshWorkspaceId: id,
        ...openToolPageState(s.openToolPages, "ssh"),
      };
    });
  },

  launchInSshWorkspace: (request) => {
    set((s) => {
      const reqId = `ssh-req-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const pendingRequest: SshWorkspaceLaunchRequest = { ...request, id: reqId };
      if (s.sshWorkspaces.length > 0) {
        const target =
          s.sshWorkspaces.find((w) => w.id === s.activeSshWorkspaceId) ??
          s.sshWorkspaces[s.sshWorkspaces.length - 1];
        return {
          sshWorkspaces: s.sshWorkspaces.map((w) =>
            w.id === target.id ? { ...w, pendingRequest } : w,
          ),
          activeSshWorkspaceId: target.id,
          ...openToolPageState(s.openToolPages, "ssh"),
        };
      }
      const id = `ssh-ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      return {
        sshWorkspaces: [
          {
            id,
            title: "SSH #1",
            sessionCount: 0,
            pendingRequest,
          },
        ],
        activeSshWorkspaceId: id,
        ...openToolPageState(s.openToolPages, "ssh"),
      };
    });
  },

  consumeSshWorkspaceRequest: (workspaceId, requestId) =>
    set((s) => ({
      sshWorkspaces: s.sshWorkspaces.map((w) =>
        w.id === workspaceId && w.pendingRequest?.id === requestId
          ? { ...w, pendingRequest: null }
          : w,
      ),
    })),

  focusSshWorkspace: (id) =>
    set((s) => ({
      activeSshWorkspaceId: id,
      ...openToolPageState(s.openToolPages, "ssh"),
    })),

  closeSshWorkspace: (id) =>
    set((s) => {
      const remaining = s.sshWorkspaces.filter((w) => w.id !== id);
      const active =
        s.activeSshWorkspaceId === id
          ? remaining.length > 0
            ? remaining[remaining.length - 1].id
            : null
          : s.activeSshWorkspaceId;
      if (remaining.length === 0) {
        return {
          sshWorkspaces: remaining,
          activeSshWorkspaceId: null,
          ...closeToolPageState(s.openToolPages, s.activeWorkspacePage, "ssh"),
        };
      }
      return { sshWorkspaces: remaining, activeSshWorkspaceId: active };
    }),

  setSshWorkspaceSessionCount: (id, count) =>
    set((s) => ({
      sshWorkspaces: s.sshWorkspaces.map((w) =>
        w.id === id ? { ...w, sessionCount: count } : w,
      ),
    })),

  closeGitTab: (id) =>
    set((s) => {
      const nextTabs = s.gitTabs.filter((t) => t.id !== id);
      const nextActive =
        s.activeGitTabId === id
          ? (nextTabs[nextTabs.length - 1]?.id ?? null)
          : s.activeGitTabId;
      if (nextTabs.length === 0) {
        return {
          gitTabs: nextTabs,
          activeGitTabId: null,
          ...closeToolPageState(s.openToolPages, s.activeWorkspacePage, "git"),
        };
      }
      return { gitTabs: nextTabs, activeGitTabId: nextActive };
    }),

  setGitTabPathInput: (id, value) =>
    set((s) => ({
      gitTabs: s.gitTabs.map((t) => (t.id === id ? { ...t, pathInput: value } : t)),
    })),

  inspectGitTab: async (id, path) => {
    const existing = get().gitTabs.find((t) => t.id === id);
    if (!existing) return;
    const reqId = existing.repoReqId + 1;

    set((s) => ({
      gitTabs: s.gitTabs.map((t) =>
        t.id === id
          ? {
              ...t,
              targetPath: path,
              pathInput: path,
              summary: null,
              selectedCommit: null,
              diffText: "",
              loadingRepo: true,
              loadingDiff: false,
              error: null,
              repoReqId: reqId,
              diffReqId: t.diffReqId + 1,
            }
          : t,
      ),
    }));

    try {
      const res = await ipc.gitInspect(path);
      const latest = get().gitTabs.find((t) => t.id === id);
      if (!latest || latest.repoReqId !== reqId) return;

      const firstCommit = res.commits[0]?.hash ?? null;
      set((s) => ({
        gitTabs: s.gitTabs.map((t) =>
          t.id === id
            ? {
                ...t,
                summary: res,
                pathInput: res.repo_root,
                selectedCommit: firstCommit,
                loadingRepo: false,
                error: null,
              }
            : t,
        ),
      }));

      if (firstCommit) {
        await get().selectGitTabCommit(id, firstCommit);
      }
    } catch (err) {
      const latest = get().gitTabs.find((t) => t.id === id);
      if (!latest || latest.repoReqId !== reqId) return;

      set((s) => ({
        gitTabs: s.gitTabs.map((t) =>
          t.id === id ? { ...t, loadingRepo: false, error: String(err) } : t,
        ),
      }));
    }
  },

  selectGitTabCommit: async (id, commitHash) => {
    const existing = get().gitTabs.find((t) => t.id === id);
    if (!existing || !existing.summary) return;
    const reqId = existing.diffReqId + 1;
    const repoRoot = existing.summary.repo_root;

    set((s) => ({
      gitTabs: s.gitTabs.map((t) =>
        t.id === id
          ? { ...t, selectedCommit: commitHash, loadingDiff: true, diffReqId: reqId }
          : t,
      ),
    }));

    try {
      const text = await ipc.gitCommitDiff(repoRoot, commitHash);
      const latest = get().gitTabs.find((t) => t.id === id);
      if (!latest || latest.diffReqId !== reqId) return;
      set((s) => ({
        gitTabs: s.gitTabs.map((t) =>
          t.id === id ? { ...t, diffText: text, loadingDiff: false } : t,
        ),
      }));
    } catch (err) {
      const latest = get().gitTabs.find((t) => t.id === id);
      if (!latest || latest.diffReqId !== reqId) return;
      set((s) => ({
        gitTabs: s.gitTabs.map((t) =>
          t.id === id ? { ...t, diffText: String(err), loadingDiff: false } : t,
        ),
      }));
    }
  },

  checkoutGitTabBranch: async (id, branch) => {
    const existing = get().gitTabs.find((t) => t.id === id);
    if (!existing || !existing.summary || existing.summary.branch === branch) return;
    const repoRoot = existing.summary.repo_root;

    set((s) => ({
      gitTabs: s.gitTabs.map((t) => (t.id === id ? { ...t, switchingBranch: true } : t)),
    }));

    try {
      await ipc.gitCheckoutBranch(repoRoot, branch);
      get().pushToast("success", `Switched branch to ${branch}`);
      await get().inspectGitTab(id, repoRoot);
    } catch (err) {
      get().pushToast("error", `Failed to switch branch: ${String(err)}`);
    } finally {
      set((s) => ({
        gitTabs: s.gitTabs.map((t) => (t.id === id ? { ...t, switchingBranch: false } : t)),
      }));
    }
  },

  setGitTabViewMode: (id, mode) =>
    set((s) => ({
      gitTabs: s.gitTabs.map((t) => (t.id === id ? { ...t, viewMode: mode } : t)),
    })),
}));
