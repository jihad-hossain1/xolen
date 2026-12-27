import React, { useEffect, useMemo } from "react";
import {
  FolderOpen,
  HardDrive,
  Lock,
  Pause,
  Play,
  RefreshCw,
} from "lucide-react";
import { EntryIcon } from "../common/EntryIcon";
import { formatBytes } from "../../lib/format";
import {
  buildStackedSegments,
  computeDriveUsage,
  getUsageBarTone,
  sortOverviewItems,
} from "../../lib/diskOverview";
import { useXolenStore } from "../../store/useXolenStore";
import type { DiskUsageGroup, DiskUsageItem } from "../../types/vfs";

interface DiskMapOverviewProps {
  currentPath: string;
  onScanPath: (path: string) => void;
  onOpenFolderPicker: () => void;
  onOpenInFiles: (path: string) => void;
}

const GROUP_META: Record<DiskUsageGroup, { title: string; subtitle: string }> = {
  home: {
    title: "Home Directories",
    subtitle: "Your personal folders and local caches",
  },
  system: {
    title: "System Directories",
    subtitle: "Top-level filesystem directories (virtual mounts excluded)",
  },
  storage: {
    title: "Storage Directories",
    subtitle: "Top-level folders on device storage",
  },
  drive: {
    title: "Drives",
    subtitle: "Mounted volumes and partitions",
  },
};

export const DiskMapOverview: React.FC<DiskMapOverviewProps> = ({
  currentPath,
  onScanPath,
  onOpenFolderPicker,
  onOpenInFiles,
}) => {
  const diskOverview = useXolenStore((s) => s.diskOverview);
  const loadDiskOverview = useXolenStore((s) => s.loadDiskOverview);
  const pauseDiskOverview = useXolenStore((s) => s.pauseDiskOverview);
  const resumeDiskOverview = useXolenStore((s) => s.resumeDiskOverview);
  const platform = useXolenStore((s) => s.platform);

  useEffect(() => {
    void loadDiskOverview(false);
  }, [loadDiskOverview]);

  const {
    drives,
    targets,
    itemsByPath,
    pendingPaths,
    loadingDrives,
    scanningDirs,
    paused,
    error,
  } = diskOverview;

  const scannedItems = useMemo(
    () => Object.values(itemsByPath),
    [itemsByPath],
  );

  const restrictedCount = useMemo(
    () => scannedItems.filter((item) => item.is_restricted).length,
    [scannedItems],
  );

  const { segments, totalSize: scannedTotal } = useMemo(
    () => buildStackedSegments(scannedItems, 7),
    [scannedItems],
  );

  const groupedTargets = useMemo(() => {
    const groups: Partial<Record<DiskUsageGroup, DiskUsageItem[]>> = {};
    for (const target of targets) {
      const resolved = itemsByPath[target.path];
      const item: DiskUsageItem = resolved ?? {
        name: target.name,
        path: target.path,
        group: target.group,
        size: 0,
        file_count: 0,
        is_restricted: target.is_restricted,
      };
      (groups[target.group] ??= []).push(item);
    }
    const order: DiskUsageGroup[] = ["home", "storage", "system", "drive"];
    return order
      .filter((g) => (groups[g]?.length ?? 0) > 0)
      .map((g) => ({
        group: g,
        items: sortOverviewItems(groups[g] ?? []),
      }));
  }, [targets, itemsByPath]);

  const pendingSet = useMemo(() => new Set(pendingPaths), [pendingPaths]);

  const platformLabel =
    platform.platform === "windows"
      ? "Windows Drives & Folders"
      : platform.platform === "android"
        ? "Android Storage"
        : platform.platform === "ios"
          ? "iOS Storage"
          : "Linux Drives & Directories";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-zinc-900 p-4 text-xs">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              Disk Usage Overview
            </h2>
            <p className="text-[11px] text-zinc-400">
              {platformLabel}
              {scanningDirs && pendingPaths.length > 0
                ? ` · Scanning ${pendingPaths.length} folder${pendingPaths.length === 1 ? "" : "s"}…`
                : paused && pendingPaths.length > 0
                  ? ` · Paused (${pendingPaths.length} left)`
                  : diskOverview.loaded && scannedTotal > 0
                    ? ` · ${formatBytes(scannedTotal)} indexed`
                    : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {scanningDirs && (
              <button
                type="button"
                onClick={pauseDiskOverview}
                className="flex items-center gap-1.5 rounded border border-amber-500/50 bg-amber-500/15 px-2.5 py-1.5 text-amber-300 hover:bg-amber-500/25"
                title="Pause background directory scanning"
              >
                <Pause className="h-3.5 w-3.5" />
                <span>Pause</span>
              </button>
            )}
            {paused && pendingPaths.length > 0 && (
              <button
                type="button"
                onClick={() => void resumeDiskOverview()}
                className="flex items-center gap-1.5 rounded border border-amber-500/50 bg-amber-500/15 px-2.5 py-1.5 text-amber-300 hover:bg-amber-500/25"
                title="Resume scanning remaining folders"
              >
                <Play className="h-3.5 w-3.5" />
                <span>Resume</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadDiskOverview(true)}
              disabled={loadingDrives}
              className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
              title="Refresh drives and directory usage"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${
                  loadingDrives || scanningDirs ? "animate-spin text-amber-400" : ""
                }`}
              />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onOpenFolderPicker}
              className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-700"
            >
              <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
              <span>Select Directory</span>
            </button>
            {currentPath && (
              <button
                type="button"
                onClick={() => onScanPath(currentPath)}
                className="flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
                title={`Open full Treemap for ${currentPath}`}
              >
                <Play className="h-3.5 w-3.5" />
                <span>Scan Current</span>
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300">
            {error}
          </div>
        )}

        {/* Drive / Volume Summary Cards */}
        <section className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Drives &amp; Volumes
            </h3>
            {drives.length > 0 && (
              <span className="text-[11px] text-zinc-500">
                Click a drive to explore its Treemap
              </span>
            )}
          </div>

          {loadingDrives && drives.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 text-zinc-400">
              <RefreshCw className="h-4 w-4 animate-spin text-amber-400" />
              <span>Loading drives and storage usage…</span>
            </div>
          ) : drives.length === 0 ? (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-4 text-zinc-400">
              No mounted drives detected. Use &ldquo;Select Directory&rdquo; to scan any folder.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {drives.map((drive) => {
                const summary = computeDriveUsage(drive);
                const barTone = getUsageBarTone(summary.percent);
                return (
                  <div
                    key={`${drive.device_path}-${drive.mount_point}`}
                    onClick={() => onScanPath(drive.mount_point)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onScanPath(drive.mount_point);
                      }
                    }}
                    className="group flex cursor-pointer flex-col gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3 text-left transition hover:border-amber-500/50 hover:bg-zinc-950"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <HardDrive className="h-4 w-4 shrink-0 text-amber-400" />
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-zinc-100">
                            {drive.label}
                          </div>
                          <div className="truncate font-mono text-[10px] text-zinc-500">
                            {drive.mount_point}
                            {drive.fs_type ? ` · ${drive.fs_type}` : ""}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenInFiles(drive.mount_point);
                        }}
                        className="shrink-0 rounded p-1 text-zinc-500 opacity-80 transition hover:bg-zinc-800 hover:text-amber-300 group-hover:opacity-100"
                        title="Open in Files"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barTone}`}
                        style={{
                          width: summary.hasUsageData
                            ? `${Math.max(2, summary.percent)}%`
                            : "0%",
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      {summary.hasUsageData ? (
                        <>
                          <span className="text-zinc-300">
                            <span className="font-mono font-medium">
                              {formatBytes(summary.used)}
                            </span>{" "}
                            <span className="text-zinc-500">
                              / {formatBytes(summary.total)}
                            </span>
                          </span>
                          <span className="font-mono text-zinc-400">
                            {summary.percent.toFixed(0)}% · {formatBytes(summary.free)} free
                          </span>
                        </>
                      ) : summary.total > 0 ? (
                        <>
                          <span className="font-mono text-zinc-300">
                            {formatBytes(summary.total)} total
                          </span>
                          <span className="text-zinc-500">Click to scan</span>
                        </>
                      ) : (
                        <span className="text-zinc-500">Click to scan usage</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Proportional Horizontal Stacked Bar */}
        {segments.length > 0 && (
          <section className="flex flex-col gap-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Top Directory Distribution
              </h3>
              <span className="font-mono text-[11px] text-zinc-400">
                {formatBytes(scannedTotal)} scanned
              </span>
            </div>

            <div className="flex h-5 w-full overflow-hidden rounded-md bg-zinc-800">
              {segments.map((seg) => (
                <button
                  key={seg.key}
                  type="button"
                  disabled={!seg.path}
                  onClick={() => {
                    if (seg.path) onScanPath(seg.path);
                  }}
                  style={{ width: `${Math.max(1.5, seg.percent)}%` }}
                  className={`${seg.colorClass} h-full border-r border-zinc-950/50 transition hover:brightness-110 last:border-r-0 disabled:cursor-default`}
                  title={`${seg.label}: ${formatBytes(seg.size)} (${seg.percent.toFixed(1)}%)`}
                />
              ))}
            </div>

            <div className="flex flex-wrap gap-x-3 gap-y-1.5 pt-1">
              {segments.map((seg) => (
                <button
                  key={`legend-${seg.key}`}
                  type="button"
                  disabled={!seg.path}
                  onClick={() => {
                    if (seg.path) onScanPath(seg.path);
                  }}
                  className="flex items-center gap-1.5 text-[11px] text-zinc-300 transition hover:text-zinc-100 disabled:cursor-default"
                >
                  <span
                    className={`h-2.5 w-2.5 shrink-0 rounded-sm ${seg.colorClass}`}
                  />
                  <span className="max-w-[160px] truncate">{seg.label}</span>
                  <span className="font-mono text-zinc-500">
                    {formatBytes(seg.size)}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Directory Breakdown Sections */}
        {groupedTargets.map(({ group, items }) => {
          const meta = GROUP_META[group];
          const groupTotal = items.reduce(
            (sum, item) => sum + (item.is_restricted ? 0 : item.size),
            0,
          );
          const maxSize = Math.max(
            1,
            ...items.map((item) => (item.is_restricted ? 0 : item.size)),
          );
          return (
            <section key={group} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    {meta.title}
                  </h3>
                  <p className="text-[10px] text-zinc-500">{meta.subtitle}</p>
                </div>
                {groupTotal > 0 && (
                  <span className="font-mono text-[11px] text-zinc-400">
                    {formatBytes(groupTotal)}
                  </span>
                )}
              </div>

              <div className="divide-y divide-zinc-800/80 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950/60">
                {items.map((item) => {
                  const isPending = pendingSet.has(item.path);
                  const barPct =
                    !item.is_restricted && item.size > 0
                      ? Math.max(2, (item.size / maxSize) * 100)
                      : 0;
                  const sharePct =
                    !item.is_restricted && groupTotal > 0
                      ? (item.size / groupTotal) * 100
                      : 0;

                  return (
                    <div
                      key={item.path}
                      onClick={() => {
                        if (!item.is_restricted) onScanPath(item.path);
                      }}
                      role={item.is_restricted ? undefined : "button"}
                      tabIndex={item.is_restricted ? undefined : 0}
                      onKeyDown={(e) => {
                        if (
                          !item.is_restricted &&
                          (e.key === "Enter" || e.key === " ")
                        ) {
                          e.preventDefault();
                          onScanPath(item.path);
                        }
                      }}
                      className={`flex items-center gap-3 px-3 py-2 transition ${
                        item.is_restricted
                          ? "opacity-65"
                          : "cursor-pointer hover:bg-zinc-800/50"
                      }`}
                    >
                      <div className="flex w-44 shrink-0 items-center gap-2 sm:w-56">
                        {item.is_restricted ? (
                          <Lock className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                        ) : (
                          <EntryIcon isDir className="h-3.5 w-3.5" />
                        )}
                        <span
                          className="truncate font-medium text-zinc-200"
                          title={item.path}
                        >
                          {item.name}
                        </span>
                        {item.is_restricted && (
                          <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[9px] font-medium text-zinc-400">
                            Restricted
                          </span>
                        )}
                      </div>

                      <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-zinc-800">
                        {isPending ? (
                          <div
                            className={`h-full w-1/3 rounded-full ${
                              paused ? "bg-zinc-700" : "animate-pulse bg-zinc-600"
                            }`}
                          />
                        ) : (
                          <div
                            className="h-full rounded-full bg-amber-500/85 transition-all duration-300"
                            style={{ width: `${barPct}%` }}
                          />
                        )}
                      </div>

                      <div className="flex w-28 shrink-0 items-center justify-end gap-2 font-mono text-[11px]">
                        {isPending ? (
                          <span className="text-zinc-500">
                            {paused ? "Paused" : "Scanning…"}
                          </span>
                        ) : item.is_restricted ? (
                          <span className="text-zinc-500">—</span>
                        ) : (
                          <>
                            <span className="text-zinc-200">
                              {formatBytes(item.size)}
                            </span>
                            <span className="w-9 text-right text-[10px] text-zinc-500">
                              {sharePct >= 0.1 ? `${sharePct.toFixed(0)}%` : ""}
                            </span>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenInFiles(item.path);
                        }}
                        className="shrink-0 rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-amber-300"
                        title="Open in Files"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}

        {restrictedCount > 0 && (
          <p className="text-[10px] text-zinc-500">
            {restrictedCount} restricted folder{restrictedCount === 1 ? "" : "s"} could not be read due to OS permissions (e.g. Scoped Storage or root-only directories) and {restrictedCount === 1 ? "was" : "were"} skipped automatically.
          </p>
        )}
      </div>
    </div>
  );
};
