import React, { useEffect, useState } from "react";
import { CornerLeftUp, Folder, File, FolderOpen, HardDrive, RefreshCw, Trash2, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes } from "../../lib/format";
import { useXplorarStore } from "../../store/useXplorarStore";
import type { DiskNode } from "../../types/vfs";

interface DiskMapViewProps {
  initialPath: string;
  onClose: () => void;
}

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

export const DiskMapView: React.FC<DiskMapViewProps> = ({ initialPath, onClose }) => {
  const activePane = useXplorarStore((s) => s.activePane);
  const navigateRoot = useXplorarStore((s) => s.navigateRoot);
  const refreshBothPanes = useXplorarStore((s) => s.refreshBothPanes);
  const pushToast = useXplorarStore((s) => s.pushToast);

  const [scanPath, setScanPath] = useState(initialPath);
  const [rootNode, setRootNode] = useState<DiskNode | null>(null);
  const [stack, setStack] = useState<DiskNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runScan = async (target: string) => {
    setLoading(true);
    setError(null);
    try {
      const tree = await ipc.diskMap(target, 4);
      setRootNode(tree);
      setStack([tree]);
      setScanPath(target);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void runScan(initialPath);
  }, [initialPath]);

  const current = stack[stack.length - 1] ?? rootNode;
  const children = current?.children ?? [];
  const totalSize = Math.max(1, current?.size ?? 1);

  const drillInto = (node: DiskNode) => {
    if (!node.is_dir) return;
    if (node.children.length > 0) {
      setStack((prev) => [...prev, node]);
    } else {
      void runScan(node.path);
    }
  };

  const handleTrashNode = async (node: DiskNode) => {
    try {
      await ipc.deleteItems([`file://${node.path}`], false, false);
      pushToast("success", `Moved "${node.name}" to Trash`);
      await refreshBothPanes();
      void runScan(current?.path ?? scanPath);
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex h-[88vh] w-[92vw] max-w-6xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 truncate">
            <HardDrive className="h-4 w-4 text-amber-400" />
            <span className="font-semibold text-zinc-100">Disk Map</span>
            <span className="truncate font-mono text-zinc-400">{current?.path ?? scanPath}</span>
            {current && (
              <span className="rounded bg-amber-500/20 px-2 py-0.5 font-mono text-amber-300">
                {formatBytes(current.size)} · {current.file_count.toLocaleString()} files
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {stack.length > 1 && (
              <button
                type="button"
                onClick={() => setStack((s) => s.slice(0, -1))}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
              >
                <CornerLeftUp className="h-3.5 w-3.5" />
                Up
              </button>
            )}
            <button
              type="button"
              onClick={() => void runScan(current?.path ?? scanPath)}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Rescan
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {error && <div className="bg-rose-500/15 px-4 py-2 text-xs text-rose-300">{error}</div>}

        {loading ? (
          <div className="flex flex-1 items-center justify-center text-xs text-zinc-400">
            Scanning disk usage in parallel...
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {/* Visual Proportional Treemap Blocks */}
            <div className="flex h-56 shrink-0 flex-wrap gap-1 border-b border-zinc-800 bg-zinc-950 p-2 overflow-hidden">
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
                            onClose();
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
  );
};
