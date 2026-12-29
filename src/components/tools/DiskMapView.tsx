import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  CheckSquare,
  ChevronRight,
  CornerLeftUp,
  FolderOpen,
  HardDrive,
  LayoutGrid,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes, pathBaseName } from "../../lib/format";
import { useXolenStore, type DiskMapMode } from "../../store/useXolenStore";
import { useListMultiSelect } from "../../hooks/useListMultiSelect";
import { useMarqueeSelection } from "../../hooks/useMarqueeSelection";
import { FolderPickerDialog } from "../dialogs/FolderPickerDialog";
import {
  ConfirmDeleteDialog,
  type ConfirmDeleteItem,
} from "../dialogs/ConfirmDeleteDialog";
import { DevCleanupPanel } from "./DevCleanupPanel";
import { ContainerCleanupPanel } from "./ContainerCleanupPanel";
import { DiskMapOverview } from "./DiskMapOverview";
import { EntryIcon } from "../common/EntryIcon";
import { EditablePathBar } from "../common/EditablePathBar";
import type { DiskNode } from "../../types/vfs";

const TREEMAP_COLORS = [
  "bg-amber-500/80 border-amber-300/40",
  "bg-sky-500/80 border-sky-300/40",
  "bg-emerald-500/80 border-emerald-300/40",
  "bg-violet-500/80 border-violet-300/40",
  "bg-rose-500/80 border-rose-300/40",
  "bg-cyan-500/80 border-cyan-300/40",
  "bg-orange-500/80 border-orange-300/40",
  "bg-teal-500/80 border-teal-300/40",
];

export const DiskMapView: React.FC = () => {
  const activePane = useXolenStore((s) => s.activePane);
  const panes = useXolenStore((s) => s.panes);
  const platform = useXolenStore((s) => s.platform);
  const navigateRoot = useXolenStore((s) => s.navigateRoot);
  const refreshBothPanes = useXolenStore((s) => s.refreshBothPanes);
  const pushToast = useXolenStore((s) => s.pushToast);

  const diskMapTabs = useXolenStore((s) => s.diskMapTabs);
  const activeDiskMapId = useXolenStore((s) => s.activeDiskMapId);
  const openDiskMap = useXolenStore((s) => s.openDiskMap);
  const selectDiskMapTab = useXolenStore((s) => s.selectDiskMapTab);
  const setDiskMapPath = useXolenStore((s) => s.setDiskMapPath);
  const runDiskMapScan = useXolenStore((s) => s.runDiskMapScan);
  const setDiskMapStack = useXolenStore((s) => s.setDiskMapStack);
  const setDiskMapMode = useXolenStore((s) => s.setDiskMapMode);
  const resetDiskMapTabToOverview = useXolenStore((s) => s.resetDiskMapTabToOverview);
  const activeWorkspacePage = useXolenStore((s) => s.activeWorkspacePage);
  const selectWorkspacePage = useXolenStore((s) => s.selectWorkspacePage);
  const closeDiskMapTab = useXolenStore((s) => s.closeDiskMapTab);

  const [showPicker, setShowPicker] = useState(false);
  const [cleanupLoadingMap, setCleanupLoadingMap] = useState<Record<string, boolean>>({});
  const [pendingTrashNodes, setPendingTrashNodes] = useState<DiskNode[] | null>(null);
  const [trashing, setTrashing] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);

  const tab = diskMapTabs.find((t) => t.id === activeDiskMapId) ?? diskMapTabs[0];

  const activeMode: DiskMapMode = platform.supports_dev_cleanup
    ? (tab?.mode ?? "treemap")
    : "treemap";

  const scanPath = tab?.scanPath ?? "";
  const rootNode = tab?.rootNode ?? null;
  const stack = tab?.stack ?? [];
  const loading = tab?.loading ?? false;
  const error = tab?.error ?? null;
  const current = stack[stack.length - 1] ?? rootNode;
  const children = current?.children ?? [];
  const totalSize = Math.max(1, current?.size ?? 1);
  const displayPath = current?.path ?? scanPath;

  const orderedPaths = useMemo(() => children.map((c) => c.path), [children]);

  const nodeByPath = useMemo(() => {
    const map = new Map<string, DiskNode>();
    for (const c of children) map.set(c.path, c);
    return map;
  }, [children]);

  const isTreemapActive =
    activeWorkspacePage === "disk-map" &&
    activeMode === "treemap" &&
    Boolean(rootNode) &&
    !loading &&
    !showPicker &&
    !pendingTrashNodes;

  const multi = useListMultiSelect({
    orderedKeys: orderedPaths,
    shortcutsActive: isTreemapActive,
    onDeleteRequest: (keys) => {
      const nodes = keys
        .map((k) => nodeByPath.get(k))
        .filter((n): n is DiskNode => Boolean(n));
      if (nodes.length > 0) setPendingTrashNodes(nodes);
    },
  });

  const marquee = useMarqueeSelection({
    containerRef: listRef,
    enabled: Boolean(rootNode) && !loading,
    isVirtualizedDetails: false,
    rowHeight: 34,
    orderedPaths,
    currentSelectedPaths: multi.selectedList,
    onApplySelection: multi.applySelection,
  });

  // Reset selection when navigating folders or switching tabs
  useEffect(() => {
    multi.clearSelection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab?.id, displayPath]);

  if (!tab) return null;

  const setMode = (nextMode: DiskMapMode) => setDiskMapMode(tab.id, nextMode);

  const selectedNodes = multi.selectedList
    .map((p) => nodeByPath.get(p))
    .filter((n): n is DiskNode => Boolean(n));
  const selectedTotalBytes = selectedNodes.reduce((sum, n) => sum + n.size, 0);
  const firstSelectedDir = selectedNodes.find((n) => n.is_dir);

  const drillInto = (node: DiskNode) => {
    if (!node.is_dir) return;
    if (node.children.length > 0) {
      setDiskMapStack(tab.id, [...stack, node]);
    } else {
      void runDiskMapScan(tab.id, node.path);
    }
  };

  const confirmTrash = async () => {
    if (!pendingTrashNodes || pendingTrashNodes.length === 0) return;
    setTrashing(true);
    try {
      const uris = pendingTrashNodes.map((n) => `file://${n.path}`);
      const res = await ipc.deleteItemsBatch(uris, false, false);
      const okCount = res.succeeded.length;
      const failCount = res.failed.length;
      if (okCount > 0 && failCount === 0) {
        pushToast(
          "success",
          okCount === 1
            ? `Moved "${pendingTrashNodes[0].name}" to Trash`
            : `Moved ${okCount} item(s) to Trash`,
        );
      } else if (okCount > 0 && failCount > 0) {
        pushToast(
          "error",
          `Moved ${okCount} of ${okCount + failCount} to Trash; ${failCount} failed (${res.failed[0].error})`,
        );
      } else if (failCount > 0) {
        pushToast("error", `Trash failed: ${res.failed[0].error}`);
      }
      setPendingTrashNodes(null);
      if (okCount > 0) {
        multi.clearSelection();
        await refreshBothPanes();
        void runDiskMapScan(tab.id, current?.path ?? scanPath);
      }
    } catch (err) {
      pushToast("error", String(err));
      setPendingTrashNodes(null);
    } finally {
      setTrashing(false);
    }
  };

  const handleBreadcrumbClick = (path: string) => {
    if (rootNode) {
      void runDiskMapScan(tab.id, path);
    } else {
      setDiskMapPath(tab.id, path);
    }
  };

  const confirmItems: ConfirmDeleteItem[] = (pendingTrashNodes ?? []).map((n) => ({
    key: n.path,
    label: n.name,
    sublabel: n.path,
    sizeBytes: n.size,
  }));
  const confirmTotalBytes = (pendingTrashNodes ?? []).reduce(
    (sum, n) => sum + n.size,
    0,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-900">
      {/* Multi-Disk-Map tab strip */}
      {diskMapTabs.length > 1 && (
        <div className="flex items-center gap-1 overflow-x-auto border-b border-zinc-800 bg-zinc-950/80 px-2 pt-1.5 text-[11px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {diskMapTabs.map((t) => {
            const isAct = t.id === tab.id;
            return (
              <div
                key={t.id}
                className={`flex shrink-0 items-center gap-1.5 rounded-t border border-b-0 px-2.5 py-1 ${
                  isAct
                    ? "border-zinc-700 bg-zinc-900 font-semibold text-zinc-100"
                    : "border-transparent bg-zinc-900/40 text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200"
                }`}
              >
                <button
                  type="button"
                  onClick={() => selectDiskMapTab(t.id)}
                  className="flex items-center gap-1"
                  title={t.scanPath}
                >
                  <HardDrive
                    className={`h-3 w-3 shrink-0 ${
                      t.loading ? "animate-pulse text-amber-400" : "text-amber-400"
                    }`}
                  />
                  <span className="max-w-[140px] truncate">{pathBaseName(t.scanPath)}</span>
                </button>
                <button
                  type="button"
                  onClick={() => closeDiskMapTab(t.id)}
                  className="rounded p-0.5 text-zinc-500 hover:bg-zinc-700 hover:text-rose-400"
                  title="Close tab"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            onClick={() => openDiskMap(panes[activePane].rootPath)}
            className="mb-1 ml-1 shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Open new Disk Map window"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <HardDrive className="h-4 w-4 shrink-0 text-amber-400" />
          <span className="shrink-0 font-semibold text-zinc-100">Disk Map</span>

          <EditablePathBar
            path={displayPath}
            onNavigate={handleBreadcrumbClick}
            listenCtrlL={activeWorkspacePage === "disk-map"}
            className="max-w-xl"
          />

          <button
            type="button"
            onClick={() => setShowPicker(true)}
            className="shrink-0 rounded border border-zinc-700 bg-zinc-800 p-1 text-amber-400 hover:bg-zinc-700"
            title="Choose directory"
          >
            <FolderOpen className="h-3.5 w-3.5" />
          </button>

          {current && (
            <span className="hidden shrink-0 rounded bg-amber-500/20 px-2 py-0.5 font-mono text-amber-300 lg:inline">
              {formatBytes(current.size)} · {current.file_count.toLocaleString()} files
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {rootNode && (
            <button
              type="button"
              onClick={() => resetDiskMapTabToOverview(tab.id)}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
              title="Back to Disk Usage Overview"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden sm:inline">Overview</span>
            </button>
          )}
          {stack.length > 1 && (
            <button
              type="button"
              onClick={() => setDiskMapStack(tab.id, stack.slice(0, -1))}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            >
              <CornerLeftUp className="h-3.5 w-3.5" />
              Up
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (displayPath) {
                void navigateRoot(activePane, displayPath);
                selectWorkspacePage("files");
              }
            }}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            title="Open this directory in active pane"
          >
            <FolderOpen className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Go</span>
          </button>
          {rootNode && (
            <button
              type="button"
              onClick={() => {
                if (displayPath) void runDiskMapScan(tab.id, displayPath);
              }}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Rescan
            </button>
          )}
          <button
            type="button"
            onClick={() => openDiskMap(panes[activePane].rootPath)}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Open new Disk Map scan tab"
          >
            <Plus className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => closeDiskMapTab(tab.id)}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Close Disk Map tab"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Mode switcher (Windows & Linux desktop only for Dev Cleanup & Containers) */}
      {platform.supports_dev_cleanup && (
        <div className="flex items-center gap-1 border-b border-zinc-800 bg-zinc-950/60 px-4 pt-1.5 text-xs">
          <button
            type="button"
            onClick={() => setMode("treemap")}
            className={`flex items-center gap-1.5 rounded-t border border-b-0 px-3 py-1.5 font-medium transition ${
              activeMode === "treemap"
                ? "border-zinc-700 bg-zinc-900 text-amber-300"
                : "border-transparent text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
            }`}
          >
            <HardDrive
              className={`h-3.5 w-3.5 ${tab.loading ? "animate-pulse text-amber-400" : ""}`}
            />
            Treemap
          </button>
          <button
            type="button"
            onClick={() => setMode("dev_cleanup")}
            className={`flex items-center gap-1.5 rounded-t border border-b-0 px-3 py-1.5 font-medium transition ${
              activeMode === "dev_cleanup"
                ? "border-zinc-700 bg-zinc-900 text-amber-300"
                : "border-transparent text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
            }`}
          >
            <Sparkles
              className={`h-3.5 w-3.5 ${
                cleanupLoadingMap[tab.id] ? "animate-spin text-amber-400" : ""
              }`}
            />
            Dev &amp; Cache
          </button>
          <button
            type="button"
            onClick={() => setMode("containers")}
            className={`flex items-center gap-1.5 rounded-t border border-b-0 px-3 py-1.5 font-medium transition ${
              activeMode === "containers"
                ? "border-zinc-700 bg-zinc-900 text-amber-300"
                : "border-transparent text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
            }`}
          >
            <Box className="h-3.5 w-3.5" />
            Docker / Podman
          </button>
        </div>
      )}

      {platform.supports_dev_cleanup && (
        <>
          {diskMapTabs.map((t) => (
            <div
              key={`cleanup-${t.id}`}
              className={
                t.id === tab.id && activeMode === "dev_cleanup"
                  ? "flex min-h-0 flex-1 flex-col"
                  : "hidden"
              }
            >
              <DevCleanupPanel
                rootPath={t.scanPath || displayPath}
                shortcutsActive={
                  activeWorkspacePage === "disk-map" &&
                  t.id === tab.id &&
                  activeMode === "dev_cleanup" &&
                  !showPicker
                }
                onOpenFolder={(folderPath) => {
                  void navigateRoot(activePane, folderPath);
                  selectWorkspacePage("files");
                }}
                onLoadingChange={(isLoading) =>
                  setCleanupLoadingMap((prev) =>
                    prev[t.id] === isLoading ? prev : { ...prev, [t.id]: isLoading },
                  )
                }
              />
            </div>
          ))}

          <div
            className={
              activeMode === "containers" ? "flex min-h-0 flex-1 flex-col" : "hidden"
            }
          >
            <ContainerCleanupPanel
              shortcutsActive={
                activeWorkspacePage === "disk-map" &&
                activeMode === "containers" &&
                !showPicker
              }
            />
          </div>
        </>
      )}

      <div
        className={
          activeMode === "treemap" ? "flex min-h-0 flex-1 flex-col" : "hidden"
        }
      >
        {error && <div className="bg-rose-500/15 px-4 py-2 text-xs text-rose-300">{error}</div>}

        {loading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-xs text-zinc-400">
            <RefreshCw className="h-5 w-5 animate-spin text-amber-400" />
            <span>Scanning disk usage in parallel...</span>
            <button
              type="button"
              onClick={() => selectWorkspacePage("files")}
              className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-zinc-200 hover:bg-zinc-700"
            >
              <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
              Back to Files (Run in Background)
            </button>
          </div>
        ) : !rootNode ? (
          <DiskMapOverview
            currentPath={displayPath}
            onScanPath={(path) => void runDiskMapScan(tab.id, path)}
            onOpenFolderPicker={() => setShowPicker(true)}
            onOpenInFiles={(path) => {
              void navigateRoot(activePane, path);
              selectWorkspacePage("files");
            }}
          />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Visual Proportional Treemap Blocks */}
            <div className="flex h-56 shrink-0 flex-wrap gap-1 overflow-hidden border-b border-zinc-800 bg-zinc-950 p-2">
              {children.slice(0, 18).map((child, idx) => {
                const pct = (child.size / totalSize) * 100;
                const widthPct = Math.max(8, Math.min(100, pct * 1.4));
                const isSelected = multi.selectedSet.has(child.path);
                return (
                  <button
                    key={child.path}
                    type="button"
                    onClick={(e) => multi.handleItemClick(child.path, e)}
                    onDoubleClick={() => drillInto(child)}
                    style={{ flexBasis: `${widthPct}%`, flexGrow: Math.max(1, Math.round(pct)) }}
                    className={`flex min-w-[90px] flex-col justify-between overflow-hidden rounded border p-2 text-left text-zinc-950 transition ${
                      TREEMAP_COLORS[idx % TREEMAP_COLORS.length]
                    } ${
                      isSelected
                        ? "ring-2 ring-zinc-100 ring-offset-1 ring-offset-zinc-950 brightness-110"
                        : "hover:brightness-110"
                    }`}
                    title={`${child.name} — ${formatBytes(child.size)} (${pct.toFixed(1)}%)\nClick to select · Double-click to open`}
                  >
                    <span className="truncate text-xs font-bold">{child.name}</span>
                    <span className="font-mono text-[11px] font-semibold opacity-90">
                      {formatBytes(child.size)} ({pct.toFixed(1)}%)
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Selection header */}
            {children.length > 0 && (
              <div className="flex items-center justify-between border-b border-zinc-800/80 bg-zinc-950/50 px-3 py-1.5 text-[11px] text-zinc-400">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={multi.toggleSelectAllVisible}
                    className="flex items-center gap-1.5 hover:text-zinc-100"
                  >
                    {multi.allVisibleSelected ? (
                      <CheckSquare className="h-3.5 w-3.5 text-amber-400" />
                    ) : (
                      <Square className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {multi.allVisibleSelected ? "Deselect all" : "Select all"} ({children.length})
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={multi.invertVisibleSelection}
                    className="hover:text-zinc-100"
                    title="Invert selection (Ctrl+I)"
                  >
                    Invert
                  </button>
                </div>
                <span className="hidden text-[10px] text-zinc-500 sm:inline">
                  Click: select · Ctrl/Shift: multi-select · Double-click: open folder · Drag: box-select
                </span>
              </div>
            )}

            {/* Sorted Breakdown List (with marquee drag-select) */}
            <div
              ref={listRef}
              onPointerDown={marquee.handlePointerDown}
              className="relative flex-1 select-none overflow-y-auto p-2"
            >
              {children.map((child) => {
                const pct = (child.size / totalSize) * 100;
                const isSelected = multi.selectedSet.has(child.path);
                const isFocused = multi.focusKey === child.path;
                return (
                  <div
                    key={child.path}
                    data-entry-path={child.path}
                    onClick={(e) => {
                      if (marquee.consumeJustDragged()) return;
                      multi.handleItemClick(child.path, e);
                    }}
                    onDoubleClick={() => drillInto(child)}
                    className={`group flex cursor-pointer items-center justify-between gap-3 rounded px-2.5 py-1.5 text-xs transition ${
                      isSelected
                        ? "bg-amber-500/15 text-zinc-100"
                        : "hover:bg-zinc-800/80"
                    } ${isFocused ? "ring-1 ring-inset ring-amber-400/50" : ""}`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2 text-left">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          multi.toggleKey(child.path);
                        }}
                        className="shrink-0 text-zinc-400 hover:text-amber-300"
                        title={isSelected ? "Unselect" : "Select"}
                      >
                        {isSelected ? (
                          <CheckSquare className="h-3.5 w-3.5 text-amber-400" />
                        ) : (
                          <Square className="h-3.5 w-3.5 text-zinc-500" />
                        )}
                      </button>
                      <EntryIcon
                        isDir={child.is_dir}
                        name={child.name}
                        className="h-4 w-4 shrink-0"
                      />
                      <span className="truncate font-medium text-zinc-200">{child.name}</span>
                    </div>

                    <div className="hidden w-40 items-center gap-2 sm:flex">
                      <div className="h-2 flex-1 overflow-hidden rounded bg-zinc-800">
                        <div
                          className="h-full bg-amber-400"
                          style={{ width: `${Math.max(1, pct)}%` }}
                        />
                      </div>
                      <span className="w-10 text-right font-mono text-[11px] text-zinc-400">
                        {pct.toFixed(1)}%
                      </span>
                    </div>

                    <span className="w-20 text-right font-mono text-zinc-200">
                      {formatBytes(child.size)}
                    </span>

                    <div className="flex items-center gap-1 opacity-75 group-hover:opacity-100">
                      {child.is_dir && (
                        <>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              drillInto(child);
                            }}
                            className="rounded p-1 text-zinc-300 hover:bg-zinc-700"
                            title="Drill into folder"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void navigateRoot(activePane, child.path);
                              selectWorkspacePage("files");
                            }}
                            className="rounded p-1 text-zinc-300 hover:bg-zinc-700"
                            title="Open in active pane"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPendingTrashNodes([child]);
                        }}
                        className="rounded p-1 text-rose-400 hover:bg-rose-500/20"
                        title="Move to Trash"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {marquee.overlayBox && (
                <div
                  className="pointer-events-none fixed z-40 rounded-xs border border-amber-400/80 bg-amber-400/15"
                  style={{
                    left: marquee.overlayBox.left,
                    top: marquee.overlayBox.top,
                    width: marquee.overlayBox.width,
                    height: marquee.overlayBox.height,
                  }}
                />
              )}
            </div>

            {/* Bulk Action Bar (shown when 1+ items selected) */}
            {selectedNodes.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-950/80 px-4 py-2 text-xs">
                <div className="flex items-center gap-3">
                  <span className="text-zinc-300">
                    Selected:{" "}
                    <strong className="font-mono text-zinc-100">
                      {selectedNodes.length}
                    </strong>{" "}
                    item(s) ·{" "}
                    <strong className="font-mono text-amber-300">
                      {formatBytes(selectedTotalBytes)}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={multi.clearSelection}
                    className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-700 hover:text-zinc-100"
                  >
                    Clear
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  {firstSelectedDir && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigateRoot(activePane, firstSelectedDir.path);
                        selectWorkspacePage("files");
                      }}
                      className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-zinc-200 hover:bg-zinc-700"
                    >
                      <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                      Open in Files
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPendingTrashNodes(selectedNodes)}
                    className="flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1 font-semibold text-zinc-950 hover:bg-amber-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Move to Trash ({selectedNodes.length})
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {showPicker && (
        <FolderPickerDialog
          title="Select Directory for Disk Map"
          initialPath={displayPath}
          onSelect={(selected) => setDiskMapPath(tab.id, selected)}
          onClose={() => setShowPicker(false)}
        />
      )}

      {pendingTrashNodes && pendingTrashNodes.length > 0 && (
        <ConfirmDeleteDialog
          title={`Move ${pendingTrashNodes.length} item(s) to Trash?`}
          description="Selected items will be moved to your system Trash / Recycle Bin where they can be restored if needed."
          confirmLabel="Move to Trash"
          items={confirmItems}
          totalBytes={confirmTotalBytes}
          busy={trashing}
          onConfirm={() => void confirmTrash()}
          onCancel={() => setPendingTrashNodes(null)}
        />
      )}
    </div>
  );
};
