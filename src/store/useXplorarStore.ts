import { create } from "zustand";
import { ipc, isTauriRuntime } from "../lib/ipc";
import { joinPath, parentPath } from "../lib/format";
import { applyThemeToDocument, normalizeThemeId, readCachedTheme } from "../lib/themes";
import { detectViewerKind, useViewerStore } from "./useViewerStore";
import type {
  AppConfig,
  DriveInfo,
  JobKind,
  JobProgress,
  ListOptions,
  PaneId,
  PlatformCapabilities,
  SortField,
  SortOrder,
  ThemeId,
  TrashEntry,
  VfsEntry,
} from "../types/vfs";

export interface PaneState {
  rootPath: string;
  expandedPaths: string[];
  childrenMap: Record<string, VfsEntry[]>;
  selectedPaths: string[];
  focusedPath: string | null;
  loadingPaths: string[];
  viewMode: "tree" | "trash";
  error: string | null;
}

export interface ToastMessage {
  id: string;
  kind: "info" | "success" | "error";
  text: string;
}

interface XplorarStore {
  initialized: boolean;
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

  init: () => Promise<void>;
  setActivePane: (pane: PaneId) => void;
  clearPaneError: (pane: PaneId) => void;
  navigateRoot: (pane: PaneId, path: string) => Promise<void>;
  loadDirectory: (pane: PaneId, path: string) => Promise<void>;
  toggleExpand: (pane: PaneId, path: string) => Promise<void>;
  refreshPane: (pane: PaneId) => Promise<void>;
  refreshBothPanes: () => Promise<void>;
  swapPanes: () => void;

  setFocused: (pane: PaneId, path: string | null) => void;
  toggleSelect: (pane: PaneId, path: string, isDir?: boolean) => void;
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
  packSelectedToZip: (zipName: string, explicitSources?: string[], outputDir?: string) => Promise<void>;
  extractArchiveToOtherPane: (archivePath: string, internalPrefix?: string | null) => Promise<void>;

  toggleShowHidden: () => Promise<void>;
  toggleRootMode: () => Promise<void>;
  toggleDualPane: () => Promise<void>;
  setDualPane: (enabled: boolean) => Promise<void>;
  setTheme: (theme: ThemeId) => Promise<void>;
  setSort: (field: SortField, order: SortOrder) => Promise<void>;
  addFavorite: (label: string, path: string) => Promise<void>;
  removeFavorite: (path: string) => Promise<void>;
  hideFolder: (path: string) => Promise<void>;
  unhidePath: (path: string) => Promise<void>;
  unhideAllFolders: () => Promise<void>;

  upsertJob: (job: JobProgress) => void;
  cancelJob: (id: string) => Promise<void>;
  clearFinishedJobs: () => Promise<void>;

  pushToast: (kind: ToastMessage["kind"], text: string) => void;
  dismissToast: (id: string) => void;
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
  dual_pane: true,
};

function makeEmptyPane(rootPath: string): PaneState {
  return {
    rootPath,
    expandedPaths: [rootPath],
    childrenMap: {},
    selectedPaths: [],
    focusedPath: null,
    loadingPaths: [],
    viewMode: "tree",
    error: null,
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
  supports_smb: true,
  supports_rclone: true,
};

export const useXplorarStore = create<XplorarStore>((set, get) => ({
  initialized: false,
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

  init: async () => {
    if (get().initialized) return;
    applyThemeToDocument(readCachedTheme());
    if (!isTauriRuntime()) {
      set({ initialized: true });
      return;
    }
    try {
      const [platform, home, cfg, drives] = await Promise.all([
        ipc.getPlatformCapabilities().catch(() => DEFAULT_PLATFORM),
        ipc.getHomeDir(),
        ipc.loadConfig(),
        ipc.listDrives(),
      ]);

      const normalizedTheme = normalizeThemeId(cfg.theme);
      applyThemeToDocument(normalizedTheme);
      const isNarrowMobile =
        platform.platform === "android" &&
        typeof window !== "undefined" &&
        window.innerWidth < 768;

      set({
        initialized: true,
        platform,
        homeDir: home,
        config: {
          ...cfg,
          theme: normalizedTheme,
          dual_pane: isNarrowMobile ? false : (cfg.dual_pane ?? true),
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

      await ipc.onJobProgress((progress) => {
        get().upsertJob(progress);
        if (progress.status === "completed") {
          void get().refreshBothPanes();
        }
      });
    } catch (err) {
      get().pushToast("error", `Initialization failed: ${String(err)}`);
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
    set((s) => ({
      activePane: pane,
      panes: {
        ...s.panes,
        [pane]: {
          ...s.panes[pane],
          rootPath: path,
          expandedPaths: [path],
          selectedPaths: [],
          focusedPath: path,
          viewMode: "tree",
          error: null,
        },
      },
    }));
    await get().loadDirectory(pane, path);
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
            selectedPaths: Array.from(selected),
          },
        },
      };
    });
  },

  clearSelection: (pane) =>
    set((s) => ({
      panes: {
        ...s.panes,
        [pane]: { ...s.panes[pane], selectedPaths: [] },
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
      get().pushToast("error", String(err));
    }
  },

  openItem: async (entry, siblings = []) => {
    if (entry.kind === "directory") {
      await get().toggleExpand(get().activePane, entry.path);
      return;
    }
    if (entry.kind === "archive") {
      const archiveRootKey = `${entry.path}!`;
      await get().toggleExpand(get().activePane, archiveRootKey);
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

  packSelectedToZip: async (zipName, explicitSources, outputDir) => {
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
    const finalName = zipName.toLowerCase().endsWith(".zip") ? zipName : `${zipName}.zip`;
    const outZip = joinPath(outputDir ?? pane.rootPath, finalName);
    try {
      const count = await ipc.archiveCreateZip(sources, outZip);
      get().clearSelection(paneId);
      await get().refreshBothPanes();
      get().pushToast("success", `Packed ${count} file(s) into ${finalName}`);
    } catch (err) {
      get().pushToast("error", `ZIP creation failed: ${String(err)}`);
    }
  },

  extractArchiveToOtherPane: async (archivePath, internalPrefix = null) => {
    const dstPaneId: PaneId = get().activePane === "left" ? "right" : "left";
    const destDir = get().panes[dstPaneId].rootPath;
    try {
      const count = await ipc.archiveExtract(archivePath, internalPrefix, destDir);
      await get().refreshBothPanes();
      get().pushToast("success", `Extracted ${count} item(s) → ${destDir}`);
    } catch (err) {
      get().pushToast("error", `Extract failed: ${String(err)}`);
    }
  },

  toggleShowHidden: async () => {
    const nextCfg = { ...get().config, show_hidden: !get().config.show_hidden };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
    await get().refreshBothPanes();
  },

  toggleRootMode: async () => {
    const nextCfg = { ...get().config, root_mode: !get().config.root_mode };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
    get().pushToast(
      "info",
      nextCfg.root_mode
        ? "Root mode enabled (elevated operations will prompt via pkexec)"
        : "Root mode disabled",
    );
  },

  setTheme: async (theme) => {
    applyThemeToDocument(theme);
    const nextCfg = { ...get().config, theme };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  setDualPane: async (enabled) => {
    const nextCfg = { ...get().config, dual_pane: enabled };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  },

  toggleDualPane: async () => {
    const current = get().config.dual_pane ?? true;
    await get().setDualPane(!current);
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
    const nextCfg = {
      ...get().config,
      hidden_paths: Array.from(new Set([...get().config.hidden_paths, path])),
    };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
    await get().refreshBothPanes();
    get().pushToast("info", `Hidden ${path}`);
  },

  unhidePath: async (path) => {
    const nextCfg = {
      ...get().config,
      hidden_paths: get().config.hidden_paths.filter((p) => p !== path),
    };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
    await get().refreshBothPanes();
    get().pushToast("success", `Unhidden ${path}`);
  },

  unhideAllFolders: async () => {
    const nextCfg = { ...get().config, hidden_paths: [] };
    set({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
    await get().refreshBothPanes();
    get().pushToast("success", "Restored all hidden folders");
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
      return { jobs: active };
    });
  },

  pushToast: (kind, text) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-4), { id, kind, text }] }));
    setTimeout(() => get().dismissToast(id), 4500);
  },

  dismissToast: (id) =>
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
