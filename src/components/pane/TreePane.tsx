import React, { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  CornerLeftUp,
  Unplug,
  HardDrive,
  Home,
  MoreVertical,
  RotateCcw,
  Star,
  Trash2,
  Usb,
  X,
} from "lucide-react";
import { useXolenStore } from "../../store/useXolenStore";
import { useViewerStore } from "../../store/useViewerStore";
import { useMarqueeSelection } from "../../hooks/useMarqueeSelection";
import { formatBytes, formatDate, parentPath, splitPathBreadcrumbs } from "../../lib/format";
import {
  computeInvertedSelection,
  computeNextIndex,
  computeToggleSelection,
  type NavDirection,
} from "../../lib/selectionNav";
import {
  formatEntryDisplayName,
  getEntryTypeLabel,
  groupEntries,
  normalizeGroupBy,
  normalizeViewMode,
} from "../../lib/viewModes";
import { ContextMenu } from "./ContextMenu";
import { BlankSpaceContextMenu } from "./BlankSpaceContextMenu";
import { ImageThumbnail } from "./ImageThumbnail";
import { FileHoverTooltip } from "./FileHoverTooltip";
import { EntryIcon } from "../common/EntryIcon";
import { isPreviewableImage } from "../../lib/imagePreview";
import type { PaneId, VfsEntry } from "../../types/vfs";

interface TreePaneProps {
  paneId: PaneId;
  onOpenProperties: (entry: VfsEntry) => void;
  onOpenDiskMap: (targetPath: string) => void;
  onShareLan: (folderPath: string) => void;
  onRenameEntry: (entry: VfsEntry) => void;
  onBatchRename: () => void;
  onNewFolder: (parentDir: string, defaultName?: string) => void;
  onNewTextFile: (parentDir: string, defaultName?: string) => void;
  onCreateZip: (sources: string[], outputDir: string) => void;
}

interface FlatTreeRow {
  entry: VfsEntry;
  depth: number;
  isExpanded: boolean;
}

function getEntryIcon(
  entry: VfsEntry,
  isExpanded: boolean,
  sizeClass = "h-4 w-4",
  thumbBoxClass?: string,
  thumbMaxDim = 160,
) {
  if (isPreviewableImage(entry)) {
    return (
      <ImageThumbnail
        entry={entry}
        boxClassName={thumbBoxClass ?? sizeClass}
        fallbackIconClassName={sizeClass}
        maxDim={thumbMaxDim}
      />
    );
  }
  return (
    <EntryIcon
      isDir={entry.kind === "directory"}
      isExpanded={isExpanded}
      isArchive={entry.kind === "archive"}
      isSymlink={entry.is_symlink}
      name={entry.name}
      extension={entry.extension}
      className={sizeClass}
    />
  );
}

export const TreePane: React.FC<TreePaneProps> = ({
  paneId,
  onOpenProperties,
  onOpenDiskMap,
  onShareLan,
  onRenameEntry,
  onBatchRename,
  onNewFolder,
  onNewTextFile,
  onCreateZip,
}) => {
  const isActive = useXolenStore((s) => s.activePane === paneId);
  const activeWorkspacePage = useXolenStore((s) => s.activeWorkspacePage);
  const pane = useXolenStore((s) => s.panes[paneId]);
  const config = useXolenStore((s) => s.config);
  const platform = useXolenStore((s) => s.platform);
  const drives = useXolenStore((s) => s.drives);
  const trashEntries = useXolenStore((s) => s.trashEntries);

  const setActivePane = useXolenStore((s) => s.setActivePane);
  const clearPaneError = useXolenStore((s) => s.clearPaneError);
  const navigateRoot = useXolenStore((s) => s.navigateRoot);
  const navigateBack = useXolenStore((s) => s.navigateBack);
  const navigateForward = useXolenStore((s) => s.navigateForward);
  const toggleExpand = useXolenStore((s) => s.toggleExpand);
  const setFocused = useXolenStore((s) => s.setFocused);
  const toggleSelect = useXolenStore((s) => s.toggleSelect);
  const selectSingle = useXolenStore((s) => s.selectSingle);
  const selectRange = useXolenStore((s) => s.selectRange);
  const setSelection = useXolenStore((s) => s.setSelection);
  const clearSelection = useXolenStore((s) => s.clearSelection);
  const openItem = useXolenStore((s) => s.openItem);
  const setViewMode = useXolenStore((s) => s.setViewMode);
  const unmountDrive = useXolenStore((s) => s.unmountDrive);
  const restoreTrash = useXolenStore((s) => s.restoreTrash);
  const purgeTrash = useXolenStore((s) => s.purgeTrash);

  const [showSidebar, setShowSidebar] = useState(true);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    entry: VfsEntry;
  } | null>(null);
  const [blankMenu, setBlankMenu] = useState<{ x: number; y: number } | null>(null);
  const [selectedTrashIds, setSelectedTrashIds] = useState<string[]>([]);
  const [hoverTip, setHoverTip] = useState<{
    entry: VfsEntry;
    x: number;
    y: number;
  } | null>(null);

  const parentRef = useRef<HTMLDivElement>(null);
  const longPressTimer = useRef<number | null>(null);
  const hoverTimer = useRef<number | null>(null);

  const clearHoverTip = () => {
    if (hoverTimer.current !== null) {
      window.clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
    }
    setHoverTip(null);
  };

  const scheduleHoverTip = (entry: VfsEntry, x: number, y: number) => {
    if (hoverTimer.current !== null) {
      window.clearTimeout(hoverTimer.current);
    }
    hoverTimer.current = window.setTimeout(() => {
      setHoverTip({ entry, x, y });
    }, 350);
  };

  const clearLongPress = () => {
    if (longPressTimer.current !== null) {
      window.clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const flatRows = useMemo<FlatTreeRow[]>(() => {
    const rows: FlatTreeRow[] = [];
    const expandedSet = new Set(pane.expandedPaths);

    const walk = (dirPath: string, depth: number) => {
      const children = pane.childrenMap[dirPath] ?? [];
      for (const entry of children) {
        const expandKey = entry.kind === "archive" ? `${entry.path}!` : entry.path;
        const isExpandable = entry.kind === "directory" || entry.kind === "archive";
        const isExpanded = isExpandable && expandedSet.has(expandKey);
        rows.push({ entry, depth, isExpanded });
        if (isExpanded) {
          walk(expandKey, depth + 1);
        }
      }
    };

    walk(pane.rootPath, 0);
    return rows;
  }, [pane.rootPath, pane.expandedPaths, pane.childrenMap]);

  const isMobileViewport = typeof window !== "undefined" && window.innerWidth < 768;
  const viewModeStyle = normalizeViewMode(config.view_mode);
  const groupByMode = normalizeGroupBy(config.group_by);
  const compactView = config.compact_view ?? false;
  const checkboxMode = config.checkbox_mode ?? "on_select";
  const hasSelection = pane.selectedPaths.length > 0;
  const showCheckboxes = checkboxMode !== "never";
  const showExtensions = config.show_extensions ?? true;

  const checkboxVisibilityClass = (isSelected: boolean) => {
    if (checkboxMode === "always" || isSelected || hasSelection) {
      return "opacity-100";
    }
    return "opacity-0 group-hover:opacity-100 focus:opacity-100";
  };

  const rootEntries = useMemo(
    () => pane.childrenMap[pane.rootPath] ?? [],
    [pane.childrenMap, pane.rootPath],
  );
  const groupedEntries = useMemo(
    () => groupEntries(rootEntries, groupByMode),
    [rootEntries, groupByMode],
  );

  const rowHeight = compactView ? 22 : isMobileViewport ? 38 : 28;
  const rowVirtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => rowHeight,
    overscan: 16,
  });

  const selectedSet = useMemo(() => new Set(pane.selectedPaths), [pane.selectedPaths]);

  const isVirtualizedDetails = viewModeStyle === "details" && groupByMode === "none";
  const orderedPaths = useMemo(
    () =>
      isVirtualizedDetails
        ? flatRows.map((r) => r.entry.path)
        : groupedEntries.flatMap((g) => g.entries.map((e) => e.path)),
    [isVirtualizedDetails, flatRows, groupedEntries],
  );

  const isGridView =
    viewModeStyle === "extra_large_icons" ||
    viewModeStyle === "large_icons" ||
    viewModeStyle === "medium_icons" ||
    viewModeStyle === "small_icons" ||
    viewModeStyle === "tiles";

  const scrollToItem = (path: string, idx: number) => {
    if (isVirtualizedDetails) {
      rowVirtualizer.scrollToIndex(idx, { align: "auto" });
      return;
    }
    const container = parentRef.current;
    if (!container) return;
    const escaped = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(path) : path.replace(/"/g, '\\"');
    const el = container.querySelector(`[data-entry-path="${escaped}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const isDesktopPlatform =
    platform.platform !== "android" && platform.platform !== "ios";

  const {
    overlayBox: marqueeBox,
    handlePointerDown: handleMarqueePointerDown,
    consumeJustDragged,
  } = useMarqueeSelection({
    containerRef: parentRef,
    enabled: isDesktopPlatform && pane.viewMode === "tree",
    isVirtualizedDetails,
    rowHeight,
    orderedPaths,
    currentSelectedPaths: pane.selectedPaths,
    onApplySelection: (paths) => {
      const last = paths.length > 0 ? paths[paths.length - 1] : null;
      setSelection(paneId, paths, last ?? pane.focusedPath, paths[0] ?? null);
    },
    onDragStart: () => {
      clearHoverTip();
      setContextMenu(null);
      setBlankMenu(null);
      setActivePane(paneId);
    },
  });

  const handleEntryClick = (
    e: React.MouseEvent,
    entry: VfsEntry,
    useTreeExpand: boolean,
  ) => {
    if (consumeJustDragged()) return;
    if (!isDesktopPlatform) {
      setFocused(paneId, entry.path);
      handleOpenEntry(entry, useTreeExpand);
      return;
    }
    if (e.shiftKey) {
      selectRange(paneId, orderedPaths, entry.path, e.ctrlKey || e.metaKey);
    } else if (e.ctrlKey || e.metaKey) {
      toggleSelect(paneId, entry.path, false);
    } else {
      selectSingle(paneId, entry.path);
    }
  };

  // Windows File Explorer-style keyboard multi-select & navigation
  useEffect(() => {
    if (!isActive || activeWorkspacePage !== "files" || pane.viewMode !== "tree") return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (
        contextMenu !== null ||
        blankMenu !== null ||
        useViewerStore.getState().activeViewer !== null
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"], [aria-modal="true"], .fixed.inset-0')) {
        return;
      }
      if (orderedPaths.length === 0) return;

      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      const key = e.key;
      const lower = key.toLowerCase();

      // Ctrl+A: Select all visible items
      if (ctrlOrMeta && lower === "a") {
        e.preventDefault();
        setSelection(
          paneId,
          orderedPaths,
          pane.focusedPath ?? orderedPaths[0],
          orderedPaths[0],
        );
        return;
      }

      // Escape: Clear selection
      if (key === "Escape") {
        if (pane.selectedPaths.length > 0) {
          e.preventDefault();
          clearSelection(paneId);
        }
        return;
      }

      // Ctrl+I: Invert selection
      if (ctrlOrMeta && lower === "i") {
        e.preventDefault();
        const inverted = computeInvertedSelection(orderedPaths, pane.selectedPaths);
        setSelection(paneId, inverted);
        return;
      }

      // Space / Ctrl+Space: Toggle focused item without clearing others
      if (key === " " || key === "Spacebar") {
        e.preventDefault();
        const currentPath = pane.focusedPath ?? orderedPaths[0];
        if (!currentPath) return;
        const nextSelected = computeToggleSelection(pane.selectedPaths, currentPath);
        setSelection(paneId, nextSelected, currentPath, currentPath);
        return;
      }

      // Arrow / Home / End navigation & Shift range selection & Ctrl focus movement
      const dirMap: Record<string, NavDirection> = {
        ArrowUp: "up",
        ArrowDown: "down",
        ArrowLeft: "left",
        ArrowRight: "right",
        Home: "home",
        End: "end",
      };
      const dir = dirMap[key];
      if (!dir) return;

      e.preventDefault();
      clearHoverTip();

      let columns = 1;
      if (isGridView && (dir === "up" || dir === "down") && parentRef.current) {
        const gridEl = parentRef.current.querySelector('[data-grid-group="true"]');
        if (gridEl) {
          const tpl = window.getComputedStyle(gridEl).gridTemplateColumns.trim();
          if (tpl && tpl !== "none") {
            columns = Math.max(1, tpl.split(/\s+/).length);
          }
        }
      }

      const currentIdx = pane.focusedPath ? orderedPaths.indexOf(pane.focusedPath) : -1;
      const nextIdx = computeNextIndex(currentIdx, orderedPaths.length, dir, columns);
      if (nextIdx < 0 || nextIdx >= orderedPaths.length) return;
      const nextPath = orderedPaths[nextIdx];

      if (e.shiftKey) {
        selectRange(paneId, orderedPaths, nextPath, ctrlOrMeta);
      } else if (ctrlOrMeta) {
        setFocused(paneId, nextPath);
      } else {
        selectSingle(paneId, nextPath);
      }
      scrollToItem(nextPath, nextIdx);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const handleOpenEntry = (entry: VfsEntry, useTreeExpand: boolean) => {
    if (!useTreeExpand && entry.kind === "directory") {
      void navigateRoot(paneId, entry.path);
      return;
    }
    const parentKey = entry.path.includes("!")
      ? entry.path.slice(
          0,
          Math.max(
            entry.path.lastIndexOf("/"),
            entry.path.lastIndexOf("\\"),
            entry.path.indexOf("!") + 1,
          ),
        )
      : parentPath(entry.path);
    const siblings = pane.childrenMap[parentKey] ?? pane.childrenMap[pane.rootPath] ?? [];
    void openItem(entry, siblings);
  };

  const handleBlankSpaceClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (consumeJustDragged()) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-entry-item="true"], button, input, a, [role="menu"]')) {
      return;
    }
    clearSelection(paneId);
    setFocused(paneId, null);
  };

  const handleBlankSpaceContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('[data-entry-item="true"], button, input, a, [role="menu"]')) {
      return;
    }
    e.preventDefault();
    clearHoverTip();
    setContextMenu(null);
    setActivePane(paneId);
    setBlankMenu({ x: e.clientX, y: e.clientY });
  };

  return (
    <section
      onMouseDown={() => {
        if (!isActive) setActivePane(paneId);
        if (contextMenu) setContextMenu(null);
      }}
      className={`relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden transition-opacity ${
        isActive ? "bg-zinc-950 opacity-100" : "bg-zinc-950/70 opacity-75"
      }`}
    >
      {/* Pane Header */}
      <div
        className={`flex items-center justify-between gap-2 border-b px-2.5 py-1 text-xs ${
          isActive
            ? "border-amber-500/50 bg-zinc-900 text-zinc-100"
            : "border-zinc-800 bg-zinc-900/60 text-zinc-400"
        }`}
      >
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={() => void navigateBack(paneId)}
            disabled={pane.historyIndex <= 0}
            className="shrink-0 rounded p-0.5 hover:bg-zinc-800 disabled:opacity-35 disabled:hover:bg-transparent"
            title="Back"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void navigateForward(paneId)}
            disabled={pane.historyIndex >= pane.history.length - 1}
            className="shrink-0 rounded p-0.5 hover:bg-zinc-800 disabled:opacity-35 disabled:hover:bg-transparent"
            title="Forward"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void navigateRoot(paneId, parentPath(pane.rootPath))}
            className="shrink-0 rounded p-0.5 hover:bg-zinc-800"
            title="Go up one level"
          >
            <CornerLeftUp className="h-3.5 w-3.5" />
          </button>
          {pane.viewMode === "trash" ? (
            <span className="truncate font-mono text-[11px]">Recycle Bin (Trash)</span>
          ) : (
            <div
              className="flex min-w-0 items-center overflow-x-auto font-mono text-[11px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              title={pane.rootPath}
            >
              {splitPathBreadcrumbs(pane.rootPath).map((crumb, idx, arr) => {
                const isLast = idx === arr.length - 1;
                return (
                  <React.Fragment key={crumb.path}>
                    <button
                      type="button"
                      onClick={() => void navigateRoot(paneId, crumb.path)}
                      className={`shrink-0 rounded px-1 py-0.5 transition-colors hover:bg-zinc-800 hover:text-amber-300 ${
                        isLast ? "font-semibold text-zinc-100" : "text-zinc-400"
                      }`}
                      title={`Go to ${crumb.path}`}
                    >
                      {crumb.label}
                    </button>
                    {idx > 0 && !isLast && (
                      <span className="shrink-0 text-zinc-600">/</span>
                    )}
                  </React.Fragment>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowSidebar((v) => !v)}
          className="shrink-0 rounded px-1.5 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
        >
          {showSidebar ? "Hide Roots" : "Show Roots"}
        </button>
      </div>

      {/* Collapsible Root Locations Strip (Favorites, Drives, Trash) */}
      {showSidebar && (
        <div className="flex shrink-0 flex-nowrap items-center gap-1 overflow-x-auto border-b border-zinc-800/80 bg-zinc-900/40 px-2 py-1 text-[11px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:flex-wrap md:overflow-x-visible">
          {config.favorites.map((fav) => (
            <button
              key={fav.path}
              type="button"
              onClick={() => void navigateRoot(paneId, fav.path)}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-zinc-800/80 px-2 py-1 text-zinc-200 hover:bg-zinc-700 md:py-0.5"
              title={fav.path}
            >
              {fav.label === "Home" ? (
                <Home className="h-3 w-3 text-amber-400" />
              ) : (
                <Star className="h-3 w-3 text-amber-400" />
              )}
              <span>{fav.label}</span>
            </button>
          ))}

          {drives.map((d) => (
            <div
              key={`${d.device_path}-${d.mount_point}`}
              className="flex shrink-0 items-center whitespace-nowrap rounded bg-zinc-800/60 text-zinc-300"
            >
              <button
                type="button"
                onClick={() => void navigateRoot(paneId, d.mount_point)}
                className="flex items-center gap-1 rounded-l px-2 py-1 hover:bg-zinc-700 md:py-0.5"
                title={`${d.device_path} (${d.fs_type ?? "?"}) — ${formatBytes(d.total_bytes)}`}
              >
                {d.is_removable ? (
                  <Usb className="h-3 w-3 text-emerald-400" />
                ) : (
                  <HardDrive className="h-3 w-3 text-sky-400" />
                )}
                <span>{d.label}</span>
              </button>
              {d.is_removable && platform.platform === "linux" && (
                <button
                  type="button"
                  onClick={() => void unmountDrive(d.device_path)}
                  className="rounded-r px-1 py-0.5 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300"
                  title={`Unmount ${d.device_path}`}
                >
                  <Unplug className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}

          {platform.supports_trash && (
            <button
              type="button"
              onClick={() => void setViewMode(paneId, pane.viewMode === "trash" ? "tree" : "trash")}
              className={`flex items-center gap-1 rounded px-2 py-0.5 ${
                pane.viewMode === "trash"
                  ? "bg-rose-500/20 text-rose-300"
                  : "bg-zinc-800/60 text-zinc-300 hover:bg-zinc-700"
              }`}
            >
              <Trash2 className="h-3 w-3 text-rose-400" />
              <span>Trash</span>
            </button>
          )}
        </div>
      )}

      {/* Trash View */}
      {pane.viewMode === "trash" ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-1.5 text-xs">
            <span className="text-zinc-400">{trashEntries.length} item(s) in Trash</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedTrashIds.length === 0}
                onClick={async () => {
                  await restoreTrash(selectedTrashIds);
                  setSelectedTrashIds([]);
                }}
                className="flex items-center gap-1 rounded bg-emerald-600/80 px-2 py-1 text-white disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restore
              </button>
              <button
                type="button"
                disabled={selectedTrashIds.length === 0}
                onClick={async () => {
                  await purgeTrash(selectedTrashIds);
                  setSelectedTrashIds([]);
                }}
                className="flex items-center gap-1 rounded bg-rose-600/80 px-2 py-1 text-white disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Purge
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-1">
            {trashEntries.map((item) => {
              const checked = selectedTrashIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  onClick={() =>
                    setSelectedTrashIds((prev) =>
                      checked ? prev.filter((i) => i !== item.id) : [...prev, item.id],
                    )
                  }
                  className={`flex cursor-pointer items-center justify-between rounded px-2 py-1 text-xs ${
                    checked ? "bg-amber-500/20 text-zinc-100" : "hover:bg-zinc-900 text-zinc-300"
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <input type="checkbox" checked={checked} readOnly className="accent-amber-500" />
                    <span className="font-medium">{item.name}</span>
                    <span className="truncate text-zinc-500">{item.original_parent}</span>
                  </div>
                  <span className="shrink-0 text-[11px] text-zinc-500">
                    {formatDate(item.deleted_at_secs * 1000)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : viewModeStyle === "details" && groupByMode === "none" ? (
        /* Virtualized Dual-Pane Collapsible Tree View */
        <div
          ref={parentRef}
          onClick={handleBlankSpaceClick}
          onContextMenu={handleBlankSpaceContextMenu}
          onPointerDown={handleMarqueePointerDown}
          onScroll={clearHoverTip}
          className="min-h-0 flex-1 select-none overflow-y-auto"
        >
          {pane.error && (
            <div className="m-2 flex items-start justify-between gap-2 rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <span className="break-all">{pane.error}</span>
              <button
                type="button"
                onClick={() => clearPaneError(paneId)}
                className="shrink-0 rounded p-0.5 text-rose-300 hover:bg-rose-500/20"
                title="Dismiss error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {flatRows.length === 0 && !pane.error ? (
            <div className="flex h-full items-center justify-center text-xs text-zinc-500">
              Empty folder
            </div>
          ) : (
            <div
              data-virtual-rows="true"
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: "100%",
                position: "relative",
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const { entry, depth, isExpanded } = flatRows[virtualRow.index];
                const isSelected = selectedSet.has(entry.path);
                const isFocused = pane.focusedPath === entry.path;
                const displayName = formatEntryDisplayName(entry, showExtensions);

                return (
                  <div
                    key={entry.path}
                    data-entry-item="true"
                    data-entry-path={entry.path}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                      paddingLeft: `${depth * (isMobileViewport ? 14 : 18) + 8}px`,
                    }}
                    onClick={(e) => handleEntryClick(e, entry, true)}
                    onDoubleClick={() => {
                      if (platform.platform !== "android" && platform.platform !== "ios") {
                        handleOpenEntry(entry, true);
                      }
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setFocused(paneId, entry.path);
                      setContextMenu({ x: e.clientX, y: e.clientY, entry });
                    }}
                    onTouchStart={(e) => {
                      const touch = e.touches[0];
                      if (!touch) return;
                      clearLongPress();
                      const tx = touch.clientX;
                      const ty = touch.clientY;
                      longPressTimer.current = window.setTimeout(() => {
                        setFocused(paneId, entry.path);
                        setContextMenu({ x: tx, y: ty, entry });
                      }, 500);
                    }}
                    onTouchMove={clearLongPress}
                    onMouseEnter={(e) => scheduleHoverTip(entry, e.clientX, e.clientY)}
                    onMouseMove={(e) => {
                      if (!hoverTip) scheduleHoverTip(entry, e.clientX, e.clientY);
                    }}
                    onMouseLeave={clearHoverTip}
                    onMouseDown={clearHoverTip}
                    onTouchEnd={clearLongPress}
                    onTouchCancel={clearLongPress}
                    className={`group flex cursor-pointer select-none items-center justify-between gap-2 pr-2 text-xs ${
                      isSelected
                        ? isFocused
                          ? "bg-amber-500/25 text-amber-100 ring-1 ring-inset ring-amber-400/75"
                          : "bg-amber-500/20 text-amber-100"
                        : isFocused
                          ? "bg-zinc-800/90 text-zinc-100 ring-1 ring-inset ring-amber-400/60"
                          : "text-zinc-300 hover:bg-zinc-900"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      {entry.kind === "directory" || entry.kind === "archive" ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const key = entry.kind === "archive" ? `${entry.path}!` : entry.path;
                            void toggleExpand(paneId, key);
                          }}
                          className="rounded p-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      ) : (
                        <span className="w-4 shrink-0" />
                      )}

                      {getEntryIcon(entry, isExpanded)}

                      <span
                        className={`truncate ${entry.is_hidden ? "opacity-60" : ""}`}
                        title={entry.symlink_target ? `${entry.name} → ${entry.symlink_target}` : entry.name}
                      >
                        {displayName}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-2 text-[11px] text-zinc-500 md:gap-3">
                      <span className="hidden w-28 truncate text-right 2xl:inline">
                        {getEntryTypeLabel(entry)}
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-right font-mono">
                        {entry.kind === "directory" ? "" : formatBytes(entry.size)}
                      </span>
                      <span className="hidden w-28 text-right xl:inline">
                        {formatDate(entry.modified_ms)}
                      </span>
                      {showCheckboxes && (
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() =>
                            toggleSelect(paneId, entry.path, entry.kind === "directory")
                          }
                          className={`h-4 w-4 cursor-pointer accent-amber-500 transition-opacity md:h-3.5 md:w-3.5 ${checkboxVisibilityClass(isSelected)}`}
                          title="Select item (folder checkbox selects all children)"
                        />
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setFocused(paneId, entry.path);
                          const rect = e.currentTarget.getBoundingClientRect();
                          setContextMenu({ x: rect.left, y: rect.bottom, entry });
                        }}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 md:hidden"
                        title="More actions"
                      >
                        <MoreVertical className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Icon Grid, List, Tiles, Content, and Grouped Details Views */
        <div
          ref={parentRef}
          onClick={handleBlankSpaceClick}
          onContextMenu={handleBlankSpaceContextMenu}
          onPointerDown={handleMarqueePointerDown}
          onScroll={clearHoverTip}
          className="min-h-0 flex-1 select-none overflow-y-auto p-2"
        >
          {pane.error && (
            <div className="mb-2 flex items-start justify-between gap-2 rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              <span className="break-all">{pane.error}</span>
              <button
                type="button"
                onClick={() => clearPaneError(paneId)}
                className="shrink-0 rounded p-0.5 text-rose-300 hover:bg-rose-500/20"
                title="Dismiss error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {rootEntries.length === 0 && !pane.error ? (
            <div className="flex h-full items-center justify-center text-xs text-zinc-500">
              Empty folder
            </div>
          ) : (
            <div className="space-y-3">
              {groupedEntries.map((group) => {
                const isIconGrid =
                  viewModeStyle === "extra_large_icons" ||
                  viewModeStyle === "large_icons" ||
                  viewModeStyle === "medium_icons" ||
                  viewModeStyle === "small_icons";

                const gridClass =
                  viewModeStyle === "extra_large_icons"
                    ? "grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2"
                    : viewModeStyle === "large_icons"
                      ? "grid grid-cols-[repeat(auto-fill,minmax(108px,1fr))] gap-2"
                      : viewModeStyle === "medium_icons"
                        ? "grid grid-cols-[repeat(auto-fill,minmax(88px,1fr))] gap-1.5"
                        : viewModeStyle === "small_icons"
                          ? "grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-1"
                          : viewModeStyle === "tiles"
                            ? "grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-1.5"
                            : "flex flex-col gap-0.5";

                const iconSize =
                  viewModeStyle === "extra_large_icons"
                    ? "h-14 w-14"
                    : viewModeStyle === "large_icons"
                      ? "h-10 w-10"
                      : viewModeStyle === "medium_icons"
                        ? "h-7 w-7"
                        : viewModeStyle === "tiles"
                          ? "h-8 w-8"
                          : viewModeStyle === "content"
                            ? "h-6 w-6"
                            : "h-4 w-4";

                const thumbBoxClass =
                  viewModeStyle === "extra_large_icons"
                    ? "h-24 w-full"
                    : viewModeStyle === "large_icons"
                      ? "h-20 w-full"
                      : viewModeStyle === "medium_icons"
                        ? "h-14 w-full"
                        : viewModeStyle === "tiles"
                          ? "h-9 w-9"
                          : viewModeStyle === "content"
                            ? "h-7 w-7"
                            : "h-4 w-4";

                const thumbMaxDim =
                  viewModeStyle === "extra_large_icons"
                    ? 256
                    : viewModeStyle === "large_icons"
                      ? 192
                      : viewModeStyle === "medium_icons"
                        ? 144
                        : 96;

                return (
                  <div key={group.key || "__all__"}>
                    {groupByMode !== "none" && (
                      <div className="mb-1.5 flex items-center gap-2 border-b border-zinc-800 px-1 pb-1 text-[11px] font-semibold text-amber-400">
                        <span>{group.key}</span>
                        <span className="font-normal text-zinc-500">({group.entries.length})</span>
                      </div>
                    )}

                    <div data-grid-group={isGridView ? "true" : undefined} className={gridClass}>
                      {group.entries.map((entry) => {
                        const isSelected = selectedSet.has(entry.path);
                        const isFocused = pane.focusedPath === entry.path;
                        const displayName = formatEntryDisplayName(entry, showExtensions);
                        const baseState = isSelected
                          ? isFocused
                            ? "border-amber-400 bg-amber-500/25 text-amber-100 ring-1 ring-inset ring-amber-400/75"
                            : "border-amber-500/50 bg-amber-500/20 text-amber-100"
                          : isFocused
                            ? "border-amber-400/60 bg-zinc-800/90 text-zinc-100"
                            : "border-transparent text-zinc-300 hover:bg-zinc-900";

                        const commonHandlers = {
                          "data-entry-item": "true",
                          "data-entry-path": entry.path,
                          onClick: (e: React.MouseEvent) => handleEntryClick(e, entry, false),
                          onDoubleClick: () => {
                            if (platform.platform !== "android" && platform.platform !== "ios") {
                              handleOpenEntry(entry, false);
                            }
                          },
                          onMouseEnter: (e: React.MouseEvent) =>
                            scheduleHoverTip(entry, e.clientX, e.clientY),
                          onMouseMove: (e: React.MouseEvent) => {
                            if (!hoverTip) scheduleHoverTip(entry, e.clientX, e.clientY);
                          },
                          onMouseLeave: clearHoverTip,
                          onMouseDown: clearHoverTip,
                          onContextMenu: (e: React.MouseEvent) => {
                            e.preventDefault();
                            clearHoverTip();
                            setFocused(paneId, entry.path);
                            setContextMenu({ x: e.clientX, y: e.clientY, entry });
                          },
                        };

                        if (isIconGrid && viewModeStyle !== "small_icons") {
                          return (
                            <div
                              key={entry.path}
                              {...commonHandlers}
                              className={`group relative flex cursor-pointer flex-col items-center gap-1.5 rounded-md border p-2 text-center text-xs ${baseState}`}
                            >
                              {showCheckboxes && (
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={() =>
                                    toggleSelect(paneId, entry.path, entry.kind === "directory")
                                  }
                                  className={`absolute left-1.5 top-1.5 z-10 h-3.5 w-3.5 cursor-pointer accent-amber-500 transition-opacity ${checkboxVisibilityClass(isSelected)}`}
                                />
                              )}
                              {getEntryIcon(entry, false, iconSize, thumbBoxClass, thumbMaxDim)}
                              <span
                                className={`line-clamp-2 w-full break-words text-[11px] leading-tight ${
                                  entry.is_hidden ? "opacity-60" : ""
                                }`}
                              >
                                {displayName}
                              </span>
                            </div>
                          );
                        }

                        if (viewModeStyle === "tiles") {
                          return (
                            <div
                              key={entry.path}
                              {...commonHandlers}
                              className={`group flex cursor-pointer items-center gap-2.5 rounded-md border px-2 py-1.5 text-xs ${baseState}`}
                              title={entry.name}
                            >
                              {showCheckboxes && (
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={() =>
                                    toggleSelect(paneId, entry.path, entry.kind === "directory")
                                  }
                                  className={`h-3.5 w-3.5 shrink-0 cursor-pointer accent-amber-500 transition-opacity ${checkboxVisibilityClass(isSelected)}`}
                                />
                              )}
                              {getEntryIcon(entry, false, iconSize, thumbBoxClass, thumbMaxDim)}
                              <div className="min-w-0 flex-1">
                                <div className={`truncate font-medium ${entry.is_hidden ? "opacity-60" : ""}`}>
                                  {displayName}
                                </div>
                                <div className="truncate text-[10px] text-zinc-500">
                                  {getEntryTypeLabel(entry)}
                                  {entry.kind !== "directory" ? ` · ${formatBytes(entry.size)}` : ""}
                                </div>
                              </div>
                            </div>
                          );
                        }

                        if (viewModeStyle === "content") {
                          return (
                            <div
                              key={entry.path}
                              {...commonHandlers}
                              className={`group flex cursor-pointer items-center justify-between gap-3 rounded-md border px-2.5 ${
                                compactView ? "py-1" : "py-2"
                              } text-xs ${baseState}`}
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                {showCheckboxes && (
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onClick={(e) => e.stopPropagation()}
                                    onChange={() =>
                                      toggleSelect(paneId, entry.path, entry.kind === "directory")
                                    }
                                    className={`h-3.5 w-3.5 shrink-0 cursor-pointer accent-amber-500 transition-opacity ${checkboxVisibilityClass(isSelected)}`}
                                  />
                                )}
                                {getEntryIcon(entry, false, iconSize, thumbBoxClass, thumbMaxDim)}
                                <div className="min-w-0 flex-1">
                                  <div className={`truncate font-medium ${entry.is_hidden ? "opacity-60" : ""}`}>
                                    {displayName}
                                  </div>
                                  <div className="truncate text-[10px] text-zinc-500">
                                    {getEntryTypeLabel(entry)}
                                  </div>
                                </div>
                              </div>
                              <div className="flex shrink-0 flex-col items-end text-[11px] text-zinc-500">
                                <span className="font-mono">
                                  {entry.kind === "directory" ? "" : formatBytes(entry.size)}
                                </span>
                                <span className="text-[10px]">{formatDate(entry.modified_ms)}</span>
                              </div>
                            </div>
                          );
                        }

                        // small_icons, list, and grouped details
                        return (
                          <div
                            key={entry.path}
                            {...commonHandlers}
                            className={`group flex cursor-pointer items-center justify-between gap-2 rounded border px-2 ${
                              compactView ? "py-0.5" : "py-1"
                            } text-xs ${baseState}`}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-1.5">
                              {showCheckboxes && (
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={() =>
                                    toggleSelect(paneId, entry.path, entry.kind === "directory")
                                  }
                                  className={`h-3.5 w-3.5 shrink-0 cursor-pointer accent-amber-500 transition-opacity ${checkboxVisibilityClass(isSelected)}`}
                                />
                              )}
                              {getEntryIcon(entry, false, "h-4 w-4")}
                              <span
                                className={`truncate ${entry.is_hidden ? "opacity-60" : ""}`}
                                title={entry.name}
                              >
                                {displayName}
                              </span>
                            </div>
                            {viewModeStyle === "details" && (
                              <div className="flex shrink-0 items-center gap-3 text-[11px] text-zinc-500">
                                <span className="hidden w-28 truncate text-right 2xl:inline">
                                  {getEntryTypeLabel(entry)}
                                </span>
                                <span className="font-mono">
                                  {entry.kind === "directory" ? "" : formatBytes(entry.size)}
                                </span>
                                <span className="hidden w-28 text-right xl:inline">
                                  {formatDate(entry.modified_ms)}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Click-and-Drag Marquee Selection Box */}
      {marqueeBox && (
        <div
          aria-hidden="true"
          style={{
            left: marqueeBox.left,
            top: marqueeBox.top,
            width: marqueeBox.width,
            height: marqueeBox.height,
          }}
          className="pointer-events-none fixed z-40 rounded-sm border border-amber-400/80 bg-amber-500/15"
        />
      )}

      {/* Hover File Details Tooltip */}
      {hoverTip && !contextMenu && !blankMenu && (
        <FileHoverTooltip
          entry={hoverTip.entry}
          x={hoverTip.x}
          y={hoverTip.y}
        />
      )}

      {/* Blank-Space Windows-Style Context Menu */}
      {blankMenu && (
        <BlankSpaceContextMenu
          paneId={paneId}
          x={blankMenu.x}
          y={blankMenu.y}
          onClose={() => setBlankMenu(null)}
          onNewFolder={onNewFolder}
          onNewTextFile={onNewTextFile}
          onOpenProperties={onOpenProperties}
        />
      )}

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <ContextMenu
          paneId={paneId}
          x={contextMenu.x}
          y={contextMenu.y}
          entry={contextMenu.entry}
          onClose={() => setContextMenu(null)}
          onOpenProperties={onOpenProperties}
          onOpenDiskMap={onOpenDiskMap}
          onShareLan={onShareLan}
          onRenameEntry={onRenameEntry}
          onBatchRename={onBatchRename}
          onNewFolder={onNewFolder}
          onNewTextFile={onNewTextFile}
          onCreateZip={onCreateZip}
        />
      )}
    </section>
  );
};
