import React, { useMemo, useRef, useState } from "react";
import {
  CheckSquare,
  FolderOpen,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes } from "../../lib/format";
import {
  CLEANUP_QUICK_FILTERS,
  matchesQuickFilter,
  type CleanupQuickFilterId,
} from "../../lib/cleanupFilters";
import { useListMultiSelect } from "../../hooks/useListMultiSelect";
import { useMarqueeSelection } from "../../hooks/useMarqueeSelection";
import {
  ConfirmDeleteDialog,
  type ConfirmDeleteItem,
} from "../dialogs/ConfirmDeleteDialog";
import { useXolenStore } from "../../store/useXolenStore";
import type { CleanupCategory, CleanupItem } from "../../types/vfs";

interface DevCleanupPanelProps {
  rootPath: string;
  shortcutsActive?: boolean;
  onOpenFolder: (path: string) => void;
  onLoadingChange?: (loading: boolean) => void;
}

const CATEGORY_META: Record<
  CleanupCategory | "all",
  { label: string; badgeClass: string }
> = {
  all: { label: "All", badgeClass: "bg-zinc-800 text-zinc-200 border-zinc-700" },
  node: {
    label: "Node / JS",
    badgeClass: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  },
  rust: {
    label: "Rust",
    badgeClass: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  },
  android: {
    label: "Android / Gradle",
    badgeClass: "bg-sky-500/15 text-sky-400 border-sky-500/30",
  },
  python: {
    label: "Python",
    badgeClass: "bg-violet-500/15 text-violet-400 border-violet-500/30",
  },
  other_dev: {
    label: "Other Dev",
    badgeClass: "bg-cyan-500/15 text-cyan-400 border-cyan-500/30",
  },
  cache: {
    label: "System Cache",
    badgeClass: "bg-zinc-700/60 text-zinc-300 border-zinc-600/60",
  },
};

const FILTER_ORDER: Array<CleanupCategory | "all"> = [
  "all",
  "node",
  "rust",
  "android",
  "python",
  "other_dev",
  "cache",
];

export const DevCleanupPanel: React.FC<DevCleanupPanelProps> = ({
  rootPath,
  shortcutsActive = false,
  onOpenFolder,
  onLoadingChange,
}) => {
  const pushToast = useXolenStore((s) => s.pushToast);
  const refreshBothPanes = useXolenStore((s) => s.refreshBothPanes);

  const [items, setItems] = useState<CleanupItem[]>([]);
  const [scanned, setScanned] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [category, setCategory] = useState<CleanupCategory | "all">("all");
  const [quickFilter, setQuickFilter] = useState<CleanupQuickFilterId | null>(null);
  const [query, setQuery] = useState("");
  const [permanent, setPermanent] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);

  const categoryTotals = useMemo(() => {
    const totals: Record<string, { count: number; bytes: number }> = {
      all: { count: 0, bytes: 0 },
    };
    for (const item of items) {
      totals.all.count += 1;
      totals.all.bytes += item.size;
      const cur = totals[item.category] ?? { count: 0, bytes: 0 };
      cur.count += 1;
      cur.bytes += item.size;
      totals[item.category] = cur;
    }
    return totals;
  }, [items]);

  const quickFilterTotals = useMemo(() => {
    const totals: Partial<Record<CleanupQuickFilterId, { count: number; bytes: number }>> = {};
    for (const f of CLEANUP_QUICK_FILTERS) {
      let count = 0;
      let bytes = 0;
      for (const item of items) {
        if (matchesQuickFilter(item, f.id)) {
          count += 1;
          bytes += item.size;
        }
      }
      totals[f.id] = { count, bytes };
    }
    return totals;
  }, [items]);

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (quickFilter && !matchesQuickFilter(item, quickFilter)) return false;
      if (
        q &&
        !item.path.toLowerCase().includes(q) &&
        !item.name.toLowerCase().includes(q) &&
        !item.reason.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [items, category, quickFilter, query]);

  const orderedPaths = useMemo(() => visibleItems.map((i) => i.path), [visibleItems]);

  const multi = useListMultiSelect({
    orderedKeys: orderedPaths,
    shortcutsActive: shortcutsActive && scanned && !loading && !confirming,
    onDeleteRequest: (keys) => {
      if (keys.length > 0) setConfirming(true);
    },
  });

  const marquee = useMarqueeSelection({
    containerRef: listRef,
    enabled: scanned && !loading && visibleItems.length > 0,
    isVirtualizedDetails: false,
    rowHeight: 48,
    orderedPaths,
    currentSelectedPaths: multi.selectedList,
    onApplySelection: multi.applySelection,
  });

  const visibleTotalBytes = useMemo(
    () => visibleItems.reduce((sum, i) => sum + i.size, 0),
    [visibleItems],
  );

  const selectedItems = useMemo(
    () => items.filter((i) => multi.selectedSet.has(i.path)),
    [items, multi.selectedSet],
  );

  const selectedTotalBytes = useMemo(
    () => selectedItems.reduce((sum, i) => sum + i.size, 0),
    [selectedItems],
  );

  const handleScan = async () => {
    setLoading(true);
    onLoadingChange?.(true);
    setError(null);
    setConfirming(false);
    try {
      const results = await ipc.cleanupScan(rootPath);
      setItems(results);
      multi.clearSelection();
      setScanned(true);
    } catch (err) {
      setError(String(err));
      pushToast("error", String(err));
    } finally {
      setLoading(false);
      onLoadingChange?.(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (selectedItems.length === 0) return;
    setDeleting(true);
    try {
      const uris = selectedItems.map((i) => `file://${i.path}`);
      const res = await ipc.deleteItemsBatch(uris, permanent, false);
      const succeededSet = new Set(
        res.succeeded.map((u) => (u.startsWith("file://") ? u.slice(7) : u)),
      );
      const okCount = res.succeeded.length;
      const failCount = res.failed.length;
      const reclaimedBytes = selectedItems
        .filter((i) => succeededSet.has(i.path))
        .reduce((sum, i) => sum + i.size, 0);

      if (okCount > 0) {
        setItems((prev) => prev.filter((i) => !succeededSet.has(i.path)));
        multi.clearSelection();
      }
      setConfirming(false);

      if (okCount > 0 && failCount === 0) {
        pushToast(
          "success",
          permanent
            ? `Permanently deleted ${okCount} item(s) (${formatBytes(reclaimedBytes)})`
            : `Moved ${okCount} item(s) to Trash (${formatBytes(reclaimedBytes)})`,
        );
      } else if (okCount > 0 && failCount > 0) {
        pushToast(
          "error",
          `${permanent ? "Deleted" : "Moved"} ${okCount} of ${okCount + failCount} (${formatBytes(reclaimedBytes)}); ${failCount} failed (${res.failed[0].error})`,
        );
      } else if (failCount > 0) {
        pushToast("error", `Cleanup failed: ${res.failed[0].error}`);
      }

      if (okCount > 0) {
        await refreshBothPanes();
      }
    } catch (err) {
      pushToast("error", String(err));
      setConfirming(false);
    } finally {
      setDeleting(false);
    }
  };

  const confirmItems: ConfirmDeleteItem[] = selectedItems.map((i) => ({
    key: i.path,
    label: i.name,
    sublabel: i.path,
    sizeBytes: i.size,
  }));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Toolbar */}
      <div className="flex flex-col gap-2 border-b border-zinc-800 bg-zinc-900/60 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_ORDER.map((cat) => {
              const meta = CATEGORY_META[cat];
              const stat = categoryTotals[cat];
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setCategory(cat);
                    setQuickFilter(null);
                    setConfirming(false);
                  }}
                  className={`flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                    active
                      ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                      : "border-zinc-700/80 bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                  }`}
                >
                  <span>{meta.label}</span>
                  {stat && stat.count > 0 && (
                    <span className="font-mono text-[10px] opacity-80">
                      {stat.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter path or name..."
                className="w-48 rounded border border-zinc-700 bg-zinc-950/70 py-1 pr-2.5 pl-7 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => void handleScan()}
              disabled={loading}
              className="flex items-center gap-1.5 rounded border border-amber-500/50 bg-amber-500/20 px-3 py-1 font-medium text-amber-300 hover:bg-amber-500/30 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              {scanned ? "Rescan" : "Scan"}
            </button>
          </div>
        </div>

        {/* Quick Cache Filters */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
            Caches:
          </span>
          {CLEANUP_QUICK_FILTERS.map((f) => {
            const stat = quickFilterTotals[f.id];
            const active = quickFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  if (active) {
                    setQuickFilter(null);
                  } else {
                    setCategory("all");
                    setQuickFilter(f.id);
                  }
                  setConfirming(false);
                }}
                className={`flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] transition ${
                  active
                    ? "border-amber-500/60 bg-amber-500/20 font-medium text-amber-300"
                    : "border-zinc-700/70 bg-zinc-950/40 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                }`}
              >
                <span>{f.label}</span>
                {stat && stat.count > 0 && (
                  <span className="font-mono text-[10px] opacity-80">
                    {stat.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Body */}
      <div
        ref={listRef}
        onPointerDown={marquee.handlePointerDown}
        className="relative min-h-0 flex-1 select-none overflow-auto"
      >
        {!scanned && !loading ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="rounded-full border border-zinc-800 bg-zinc-950/70 p-4 text-amber-400">
              <Sparkles className="h-8 w-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-zinc-100">
                Dev &amp; Cache Cleaner
              </h3>
              <p className="max-w-md text-xs text-zinc-400">
                Finds regenerable build outputs and caches (<code className="text-zinc-200">node_modules</code>, Rust{" "}
                <code className="text-zinc-200">target</code>, Gradle / Android caches, Python{" "}
                <code className="text-zinc-200">__pycache__</code>, and browser/OS caches) under{" "}
                <span className="font-mono text-zinc-300">{rootPath}</span>.
              </p>
              <p className="flex items-center justify-center gap-1 text-[11px] text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                Items move to Trash / Recycle Bin by default so you never lose data.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleScan()}
              className="mt-1 flex items-center gap-1.5 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
            >
              <Sparkles className="h-4 w-4" />
              Scan Dev &amp; Cache Folders
            </button>
          </div>
        ) : loading ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-zinc-400">
            <RefreshCw className="h-6 w-6 animate-spin text-amber-400" />
            <span>Scanning development folders &amp; caches under {rootPath}...</span>
          </div>
        ) : error ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-xs text-rose-400">
            <span>{error}</span>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 p-6 text-xs text-zinc-400">
            <ShieldCheck className="h-6 w-6 text-emerald-400" />
            <span>No matching cleanup candidates found.</span>
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/80">
            {/* Sub-header */}
            <div className="sticky top-0 z-10 flex items-center justify-between bg-zinc-950/90 px-4 py-1.5 text-[11px] text-zinc-400 backdrop-blur-xs">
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
                    {multi.allVisibleSelected ? "Deselect all" : "Select all"} ({visibleItems.length})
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
              <span className="font-mono text-zinc-300">
                Reclaimable: <strong className="text-amber-300">{formatBytes(visibleTotalBytes)}</strong>
              </span>
            </div>

            {visibleItems.map((item) => {
              const isSelected = multi.selectedSet.has(item.path);
              const isFocused = multi.focusKey === item.path;
              const meta = CATEGORY_META[item.category] ?? CATEGORY_META.cache;
              return (
                <div
                  key={item.path}
                  data-entry-path={item.path}
                  onClick={(e) => {
                    if (marquee.consumeJustDragged()) return;
                    multi.handleItemClick(item.path, e);
                  }}
                  className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-2 text-xs transition ${
                    isSelected ? "bg-amber-500/10" : "hover:bg-zinc-800/50"
                  } ${isFocused ? "ring-1 ring-inset ring-amber-400/50" : ""}`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        multi.toggleKey(item.path);
                      }}
                      className="shrink-0 text-zinc-400 hover:text-amber-300"
                      title={isSelected ? "Unselect" : "Select"}
                    >
                      {isSelected ? (
                        <CheckSquare className="h-4 w-4 text-amber-400" />
                      ) : (
                        <Square className="h-4 w-4 text-zinc-500" />
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate font-semibold text-zinc-100">
                          {item.name}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.2 text-[10px] font-medium ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.2 text-[10px] ${
                            item.safety === "safe"
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
                              : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                          }`}
                          title={item.reason}
                        >
                          {item.safety}
                        </span>
                      </div>
                      <div
                        className="truncate font-mono text-[11px] text-zinc-400"
                        title={item.path}
                      >
                        {item.path}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-zinc-200">
                      {formatBytes(item.size)}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenFolder(item.path);
                      }}
                      className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700 hover:text-amber-300"
                      title="Open folder in active pane"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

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
      {selectedItems.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-950/80 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-zinc-300">
              Selected:{" "}
              <strong className="font-mono text-zinc-100">
                {selectedItems.length}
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
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300">
              <input
                type="checkbox"
                checked={permanent}
                onChange={(e) => {
                  setPermanent(e.target.checked);
                  setConfirming(false);
                }}
                className="accent-rose-500"
              />
              <span className={permanent ? "font-semibold text-rose-400" : ""}>
                Permanent delete (skip Trash)
              </span>
            </label>
          </div>

          <button
            type="button"
            disabled={deleting}
            onClick={() => setConfirming(true)}
            className={`flex items-center gap-1.5 rounded px-3 py-1 font-semibold text-zinc-950 transition disabled:opacity-40 ${
              permanent
                ? "bg-rose-500/90 hover:bg-rose-400"
                : "bg-amber-500 hover:bg-amber-400"
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {permanent ? "Delete Selected" : "Clean Selected"} ({selectedItems.length})
          </button>
        </div>
      )}

      {confirming && selectedItems.length > 0 && (
        <ConfirmDeleteDialog
          title={
            permanent
              ? `Permanently delete ${selectedItems.length} item(s)?`
              : `Move ${selectedItems.length} item(s) to Trash?`
          }
          description={
            permanent
              ? "This action skips Trash and cannot be undone."
              : "Selected folders will be moved to Trash / Recycle Bin where they can be restored if needed."
          }
          confirmLabel={permanent ? "Delete Permanently" : "Move to Trash"}
          destructive={permanent}
          items={confirmItems}
          totalBytes={selectedTotalBytes}
          busy={deleting}
          onConfirm={() => void handleDeleteConfirmed()}
          onCancel={() => setConfirming(false)}
        />
      )}
    </div>
  );
};
