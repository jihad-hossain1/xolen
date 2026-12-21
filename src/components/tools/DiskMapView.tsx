import React, { useState } from "react";
import {
  Box,
  Check,
  Copy,
  CornerLeftUp,
  File,
  Folder,
  FolderOpen,
  HardDrive,
  Minus,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes, pathBaseName, splitPathBreadcrumbs } from "../../lib/format";
import { useXplorarStore, type DiskMapMode } from "../../store/useXplorarStore";
import { FolderPickerDialog } from "../dialogs/FolderPickerDialog";
import { DevCleanupPanel } from "./DevCleanupPanel";
import { ContainerCleanupPanel } from "./ContainerCleanupPanel";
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
  const activePane = useXplorarStore((s) => s.activePane);
  const panes = useXplorarStore((s) => s.panes);
  const platform = useXplorarStore((s) => s.platform);
  const navigateRoot = useXplorarStore((s) => s.navigateRoot);
  const refreshBothPanes = useXplorarStore((s) => s.refreshBothPanes);
  const pushToast = useXplorarStore((s) => s.pushToast);

  const diskMapTabs = useXplorarStore((s) => s.diskMapTabs);
  const activeDiskMapId = useXplorarStore((s) => s.activeDiskMapId);
  const openDiskMap = useXplorarStore((s) => s.openDiskMap);
  const selectDiskMapTab = useXplorarStore((s) => s.selectDiskMapTab);
  const setDiskMapPath = useXplorarStore((s) => s.setDiskMapPath);
  const runDiskMapScan = useXplorarStore((s) => s.runDiskMapScan);
  const setDiskMapStack = useXplorarStore((s) => s.setDiskMapStack);
  const setDiskMapMode = useXplorarStore((s) => s.setDiskMapMode);
  const minimizeDiskMap = useXplorarStore((s) => s.minimizeDiskMap);
  const closeDiskMapTab = useXplorarStore((s) => s.closeDiskMapTab);

  const [copiedPath, setCopiedPath] = useState(false);
  const [showPicker, setShowPicker] = useState(false);
  const [cleanupLoadingMap, setCleanupLoadingMap] = useState<Record<string, boolean>>({});

  const isVisible = activeDiskMapId !== null;
  const tab = diskMapTabs.find((t) => t.id === activeDiskMapId) ?? diskMapTabs[0];
  if (!tab) return null;

  const activeMode: DiskMapMode = platform.supports_dev_cleanup
    ? (tab.mode ?? "treemap")
    : "treemap";
  const setMode = (nextMode: DiskMapMode) => setDiskMapMode(tab.id, nextMode);

  const { scanPath, rootNode, stack, loading, error } = tab;
  const current = stack[stack.length - 1] ?? rootNode;
  const children = current?.children ?? [];
  const totalSize = Math.max(1, current?.size ?? 1);
  const displayPath = current?.path ?? scanPath ?? "";

  const handleCopyPath = async () => {
    if (!displayPath) return;
    try {
      await navigator.clipboard.writeText(displayPath);
      setCopiedPath(true);
      pushToast("success", "Copied path to clipboard");
      setTimeout(() => setCopiedPath(false), 1500);
    } catch {
      pushToast("error", "Could not access system clipboard");
    }
  };

  const drillInto = (node: DiskNode) => {
    if (!node.is_dir) return;
    if (node.children.length > 0) {
      setDiskMapStack(tab.id, [...stack, node]);
    } else {
      void runDiskMapScan(tab.id, node.path);
    }
  };

  const handleTrashNode = async (node: DiskNode) => {
    try {
      await ipc.deleteItems([`file://${node.path}`], false, false);
      pushToast("success", `Moved "${node.name}" to Trash`);
      await refreshBothPanes();
      void runDiskMapScan(tab.id, current?.path ?? scanPath ?? node.path);
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const handleBreadcrumbClick = (path: string) => {
    if (rootNode) {
      void runDiskMapScan(tab.id, path);
    } else {
      setDiskMapPath(tab.id, path);
    }
  };

  return (
    <div
      className={
        isVisible
          ? "fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          : "hidden"
      }
    >
      <div className="flex h-[88vh] w-[92vw] max-w-6xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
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

            <div
              className="flex min-w-0 items-center overflow-x-auto rounded border border-zinc-800 bg-zinc-950/70 px-1.5 py-0.5 font-mono text-[11px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              title={displayPath}
            >
              {splitPathBreadcrumbs(displayPath).map((crumb, idx, arr) => {
                const isLast = idx === arr.length - 1;
                return (
                  <React.Fragment key={crumb.path}>
                    <button
                      type="button"
                      onClick={() => handleBreadcrumbClick(crumb.path)}
                      className={`shrink-0 rounded px-1 py-0.5 hover:bg-zinc-800 hover:text-amber-300 ${
                        isLast ? "font-semibold text-zinc-100" : "text-zinc-400"
                      }`}
                      title={`Select ${crumb.path}`}
                    >
                      {crumb.label}
                    </button>
                    {idx > 0 && !isLast && <span className="shrink-0 text-zinc-600">/</span>}
                  </React.Fragment>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => void handleCopyPath()}
              className="shrink-0 rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700 hover:text-zinc-100"
              title="Copy path"
            >
              {copiedPath ? (
                <Check className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>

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
                  minimizeDiskMap();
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
              onClick={minimizeDiskMap}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Minimize to background (bottom bar)"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => closeDiskMapTab(tab.id)}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Close Disk Map"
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
                  onOpenFolder={(folderPath) => {
                    void navigateRoot(activePane, folderPath);
                    minimizeDiskMap();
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
              <ContainerCleanupPanel />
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
              onClick={minimizeDiskMap}
              className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-zinc-200 hover:bg-zinc-700"
            >
              <Minus className="h-3.5 w-3.5" />
              Run in Background
            </button>
          </div>
        ) : !rootNode ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center text-xs">
            <HardDrive className="h-10 w-10 text-amber-400" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-zinc-100">Ready to scan disk usage</h3>
              <p className="max-w-lg break-all font-mono text-zinc-400">{displayPath}</p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (displayPath) void runDiskMapScan(tab.id, displayPath);
                }}
                disabled={!displayPath}
                className="flex items-center gap-1.5 rounded bg-amber-500 px-4 py-2 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                <span>Start Disk Map</span>
              </button>
              <button
                type="button"
                onClick={() => setShowPicker(true)}
                className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-3 py-2 text-zinc-200 hover:bg-zinc-700"
              >
                <FolderOpen className="h-4 w-4 text-amber-400" />
                <span>Select Directory</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Visual Proportional Treemap Blocks */}
            <div className="flex h-56 shrink-0 flex-wrap gap-1 overflow-hidden border-b border-zinc-800 bg-zinc-950 p-2">
              {children.slice(0, 18).map((child, idx) => {
                const pct = (child.size / totalSize) * 100;
                const widthPct = Math.max(8, Math.min(100, pct * 1.4));
                return (
                  <button
                    key={child.path}
                    type="button"
                    onClick={() => drillInto(child)}
                    style={{ flexBasis: `${widthPct}%`, flexGrow: Math.max(1, Math.round(pct)) }}
                    className={`flex min-w-[90px] flex-col justify-between overflow-hidden rounded border p-2 text-left text-zinc-950 transition-transform hover:brightness-110 ${
                      TREEMAP_COLORS[idx % TREEMAP_COLORS.length]
                    }`}
                    title={`${child.name} — ${formatBytes(child.size)} (${pct.toFixed(1)}%)`}
                  >
                    <span className="truncate text-xs font-bold">{child.name}</span>
                    <span className="font-mono text-[11px] font-semibold opacity-90">
                      {formatBytes(child.size)} ({pct.toFixed(1)}%)
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Sorted Breakdown List */}
            <div className="flex-1 overflow-y-auto p-2">
              {children.map((child) => {
                const pct = (child.size / totalSize) * 100;
                return (
                  <div
                    key={child.path}
                    className="group flex items-center justify-between gap-3 rounded px-2.5 py-1.5 text-xs hover:bg-zinc-800/80"
                  >
                    <button
                      type="button"
                      onClick={() => drillInto(child)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      {child.is_dir ? (
                        <Folder className="h-4 w-4 shrink-0 text-amber-400" />
                      ) : (
                        <File className="h-4 w-4 shrink-0 text-zinc-400" />
                      )}
                      <span className="truncate font-medium text-zinc-200">{child.name}</span>
                    </button>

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

                    <div className="flex items-center gap-1 opacity-70 group-hover:opacity-100">
                      {child.is_dir && (
                        <button
                          type="button"
                          onClick={() => {
                            void navigateRoot(activePane, child.path);
                            minimizeDiskMap();
                          }}
                          className="rounded p-1 text-zinc-300 hover:bg-zinc-700"
                          title="Open in active pane"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleTrashNode(child)}
                        className="rounded p-1 text-rose-400 hover:bg-rose-500/20"
                        title="Move to Trash"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        </div>
      </div>

      {showPicker && (
        <FolderPickerDialog
          title="Select Directory for Disk Map"
          initialPath={displayPath}
          onSelect={(selected) => setDiskMapPath(tab.id, selected)}
          onClose={() => setShowPicker(false)}
        />
      )}
    </div>
  );
};
