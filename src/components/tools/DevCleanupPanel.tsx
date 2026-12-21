import React, { useMemo, useState } from "react";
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
import { useXplorarStore } from "../../store/useXplorarStore";
import type { CleanupCategory, CleanupItem } from "../../types/vfs";

interface DevCleanupPanelProps {
  rootPath: string;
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
  onOpenFolder,
  onLoadingChange,
}) => {
  const pushToast = useXplorarStore((s) => s.pushToast);
  const refreshBothPanes = useXplorarStore((s) => s.refreshBothPanes);

  const [items, setItems] = useState<CleanupItem[]>([]);
  const [scanned, setScanned] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [category, setCategory] = useState<CleanupCategory | "all">("all");
  const [quickFilter, setQuickFilter] = useState<CleanupQuickFilterId | null>(null);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [permanent, setPermanent] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const handleScan = async () => {
    setLoading(true);
    onLoadingChange?.(true);
    setError(null);
    setConfirming(false);
    try {
      const results = await ipc.cleanupScan(rootPath);
      setItems(results);
      setSelected(new Set());
      setScanned(true);
    } catch (err) {
      setError(String(err));
      pushToast("error", String(err));
    } finally {
      setLoading(false);
      onLoadingChange?.(false);
    }
  };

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

  const visibleTotalBytes = useMemo(
    () => visibleItems.reduce((sum, i) => sum + i.size, 0),
    [visibleItems],
  );

  const selectedItems = useMemo(
    () => items.filter((i) => selected.has(i.path)),
    [items, selected],
  );

  const selectedTotalBytes = useMemo(
    () => selectedItems.reduce((sum, i) => sum + i.size, 0),
    [selectedItems],
  );

  const allVisibleSelected =
    visibleItems.length > 0 && visibleItems.every((i) => selected.has(i.path));

  const toggleItem = (path: string) => {
    setConfirming(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    setConfirming(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const item of visibleItems) next.delete(item.path);
      } else {
        for (const item of visibleItems) next.add(item.path);
      }
      return next;
    });
  };

  const handleDeleteConfirmed = async () => {
    if (selectedItems.length === 0) return;
    setDeleting(true);
    setConfirming(false);
    try {
      const uris = selectedItems.map((i) => `file://${i.path}`);
      await ipc.deleteItems(uris, permanent, false);
      const removedPaths = new Set(selectedItems.map((i) => i.path));
      setItems((prev) => prev.filter((i) => !removedPaths.has(i.path)));
      setSelected(new Set());
      pushToast(
        "success",
        permanent
          ? `Permanently deleted ${selectedItems.length} item(s) (${formatBytes(selectedTotalBytes)})`
          : `Moved ${selectedItems.length} item(s) to Trash (${formatBytes(selectedTotalBytes)})`,
      );
      await refreshBothPanes();
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setDeleting(false);
    }
  };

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

        {/* Quick Cache Filters (npm, bun, yarn, pnpm, etc.) */}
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
      <div className="min-h-0 flex-1 overflow-auto">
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
            <div className="flex items-center justify-between bg-zinc-950/50 px-4 py-1.5 text-[11px] text-zinc-400">
              <button
                type="button"
                onClick={toggleSelectAllVisible}
                className="flex items-center gap-1.5 hover:text-zinc-100"
              >
                {allVisibleSelected ? (
                  <CheckSquare className="h-3.5 w-3.5 text-amber-400" />
                ) : (
                  <Square className="h-3.5 w-3.5" />
                )}
                <span>
                  {allVisibleSelected ? "Deselect all visible" : "Select all visible"} ({visibleItems.length})
                </span>
              </button>
              <span className="font-mono text-zinc-300">
                Reclaimable: <strong className="text-amber-300">{formatBytes(visibleTotalBytes)}</strong>
              </span>
            </div>

            {visibleItems.map((item) => {
              const isSelected = selected.has(item.path);
              const meta = CATEGORY_META[item.category] ?? CATEGORY_META.cache;
              return (
                <div
                  key={item.path}
                  onClick={() => toggleItem(item.path)}
                  className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-2 text-xs transition ${
                    isSelected
                      ? "bg-amber-500/10"
                      : "hover:bg-zinc-800/50"
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    {isSelected ? (
                      <CheckSquare className="h-4 w-4 shrink-0 text-amber-400" />
                    ) : (
                      <Square className="h-4 w-4 shrink-0 text-zinc-500" />
                    )}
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
      </div>

      {/* Footer action bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-950/70 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-zinc-400">
            Selected:{" "}
            <strong className="font-mono text-zinc-100">
              {selectedItems.length}
            </strong>{" "}
            item(s) ·{" "}
            <strong className="font-mono text-amber-300">
              {formatBytes(selectedTotalBytes)}
            </strong>
          </span>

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

        <div className="flex items-center gap-2">
          {confirming ? (
            <>
              <span className="text-[11px] text-amber-300">
                {permanent ? "Permanently delete" : "Move to Trash"}{" "}
                {selectedItems.length} item(s) ({formatBytes(selectedTotalBytes)})?
              </span>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-zinc-200 hover:bg-zinc-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteConfirmed()}
                disabled={deleting}
                className={`flex items-center gap-1 rounded px-3 py-1 font-semibold text-zinc-950 disabled:opacity-50 ${
                  permanent
                    ? "bg-rose-500 hover:bg-rose-400"
                    : "bg-amber-500 hover:bg-amber-400"
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {deleting ? "Removing..." : "Confirm"}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={selectedItems.length === 0 || deleting}
              onClick={() => setConfirming(true)}
              className={`flex items-center gap-1.5 rounded px-3 py-1 font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                permanent
                  ? "bg-rose-500/90 text-zinc-950 hover:bg-rose-400"
                  : "bg-amber-500 text-zinc-950 hover:bg-amber-400"
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              {permanent ? "Delete Permanently" : "Move to Trash"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
