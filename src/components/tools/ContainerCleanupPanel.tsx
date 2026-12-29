import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Box,
  CheckSquare,
  RefreshCw,
  Square,
  Trash2,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes } from "../../lib/format";
import { useListMultiSelect } from "../../hooks/useListMultiSelect";
import { useMarqueeSelection } from "../../hooks/useMarqueeSelection";
import {
  ConfirmDeleteDialog,
  type ConfirmDeleteItem,
} from "../dialogs/ConfirmDeleteDialog";
import { useXolenStore } from "../../store/useXolenStore";
import type { ContainerImageInfo, ContainerScanResult } from "../../types/vfs";

type RuntimeFilter = "all" | "docker" | "podman";

function imageKey(img: ContainerImageInfo): string {
  return `${img.runtime}:${img.id}`;
}

interface ContainerCleanupPanelProps {
  shortcutsActive?: boolean;
}

export const ContainerCleanupPanel: React.FC<ContainerCleanupPanelProps> = ({
  shortcutsActive = false,
}) => {
  const pushToast = useXolenStore((s) => s.pushToast);

  const [scan, setScan] = useState<ContainerScanResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runtimeFilter, setRuntimeFilter] = useState<RuntimeFilter>("all");
  const [confirmRemove, setConfirmRemove] = useState(false);

  const listRef = useRef<HTMLDivElement | null>(null);

  const visibleImages = useMemo(() => {
    const imgs = scan?.images ?? [];
    if (runtimeFilter === "all") return imgs;
    return imgs.filter((i) => i.runtime === runtimeFilter);
  }, [scan, runtimeFilter]);

  const orderedKeys = useMemo(() => visibleImages.map(imageKey), [visibleImages]);

  const multi = useListMultiSelect({
    orderedKeys,
    shortcutsActive: shortcutsActive && !loading && !confirmRemove,
    onDeleteRequest: (keys) => {
      if (keys.length > 0) setConfirmRemove(true);
    },
  });

  const marquee = useMarqueeSelection({
    containerRef: listRef,
    enabled: !loading && visibleImages.length > 0,
    isVirtualizedDetails: false,
    rowHeight: 46,
    orderedPaths: orderedKeys,
    currentSelectedPaths: multi.selectedList,
    onApplySelection: multi.applySelection,
  });

  const loadImages = async () => {
    setLoading(true);
    setError(null);
    setConfirmRemove(false);
    try {
      const res = await ipc.containerListImages();
      setScan(res);
      multi.clearSelection();
    } catch (err) {
      setError(String(err));
      pushToast("error", String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadImages();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedImages = useMemo(() => {
    const imgs = scan?.images ?? [];
    return imgs.filter((i) => multi.selectedSet.has(imageKey(i)));
  }, [scan, multi.selectedSet]);

  const selectedBytes = useMemo(
    () => selectedImages.reduce((sum, i) => sum + i.size_bytes, 0),
    [selectedImages],
  );

  const totalBytes = useMemo(
    () => visibleImages.reduce((sum, i) => sum + i.size_bytes, 0),
    [visibleImages],
  );

  const handleRemoveConfirmed = async () => {
    if (selectedImages.length === 0) return;
    setBusy(true);
    let removed = 0;
    const errors: string[] = [];
    for (const img of selectedImages) {
      try {
        await ipc.containerRemoveImage(img.runtime, img.id);
        removed += 1;
      } catch (err) {
        errors.push(`${img.repository}:${img.tag} — ${String(err)}`);
      }
    }
    setConfirmRemove(false);
    if (removed > 0 && errors.length === 0) {
      pushToast("success", `Removed ${removed} container image(s)`);
    } else if (removed > 0 && errors.length > 0) {
      pushToast(
        "error",
        `Removed ${removed} of ${removed + errors.length} image(s); ${errors.length} failed (${errors[0]})`,
      );
    } else if (errors.length > 0) {
      pushToast("error", errors[0]);
    }
    setBusy(false);
    await loadImages();
  };

  const handlePruneDangling = async () => {
    if (!scan) return;
    const runtimes: string[] = [];
    if (runtimeFilter === "all") {
      if (scan.docker_available) runtimes.push("docker");
      if (scan.podman_available) runtimes.push("podman");
    } else if (
      (runtimeFilter === "docker" && scan.docker_available) ||
      (runtimeFilter === "podman" && scan.podman_available)
    ) {
      runtimes.push(runtimeFilter);
    }
    if (runtimes.length === 0) return;

    setBusy(true);
    for (const rt of runtimes) {
      try {
        const out = await ipc.containerPruneImages(rt);
        pushToast(
          "success",
          out ? `${rt}: ${out.split("\n").pop()}` : `Pruned dangling ${rt} images`,
        );
      } catch (err) {
        pushToast("error", `${rt} prune failed: ${String(err)}`);
      }
    }
    setBusy(false);
    await loadImages();
  };

  const hasAnyRuntime = Boolean(scan?.docker_available || scan?.podman_available);

  const confirmItems: ConfirmDeleteItem[] = selectedImages.map((img) => ({
    key: imageKey(img),
    label: `${img.repository}:${img.tag}`,
    sublabel: `${img.runtime.toUpperCase()} · ${img.id}`,
    sizeBytes: img.size_bytes,
  }));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/60 px-4 py-2.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          {(["all", "docker", "podman"] as RuntimeFilter[]).map((rt) => {
            const active = runtimeFilter === rt;
            const label =
              rt === "all" ? "All" : rt === "docker" ? "Docker" : "Podman";
            const available =
              rt === "all"
                ? hasAnyRuntime
                : rt === "docker"
                  ? scan?.docker_available
                  : scan?.podman_available;
            return (
              <button
                key={rt}
                type="button"
                onClick={() => {
                  setRuntimeFilter(rt);
                  setConfirmRemove(false);
                }}
                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                  active
                    ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                    : "border-zinc-700/80 bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                }`}
              >
                <span>{label}</span>
                {rt !== "all" && scan && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      available ? "bg-emerald-400" : "bg-zinc-600"
                    }`}
                    title={available ? `${label} detected` : `${label} not detected`}
                  />
                )}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!hasAnyRuntime || busy || loading}
            onClick={() => void handlePruneDangling()}
            className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
            title="Remove unused dangling images (safe — skips running containers)"
          >
            Prune Dangling
          </button>
          <button
            type="button"
            disabled={loading || busy}
            onClick={() => void loadImages()}
            className="flex items-center gap-1.5 rounded border border-amber-500/50 bg-amber-500/20 px-3 py-1 font-medium text-amber-300 hover:bg-amber-500/30 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Body */}
      <div
        ref={listRef}
        onPointerDown={marquee.handlePointerDown}
        className="relative min-h-0 flex-1 select-none overflow-auto"
      >
        {loading ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-zinc-400">
            <RefreshCw className="h-6 w-6 animate-spin text-amber-400" />
            <span>Querying Docker &amp; Podman images...</span>
          </div>
        ) : error ? (
          <div className="flex h-full items-center justify-center p-6 text-xs text-rose-400">
            {error}
          </div>
        ) : !hasAnyRuntime ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-zinc-400">
            <Box className="h-8 w-8 text-zinc-600" />
            <p className="font-semibold text-zinc-200">
              Neither Docker nor Podman CLI was detected
            </p>
            <p className="max-w-sm">
              Install Docker or Podman and ensure the daemon/service is running, then click Refresh.
            </p>
          </div>
        ) : visibleImages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 p-6 text-xs text-zinc-400">
            <Box className="h-6 w-6 text-zinc-600" />
            <span>No images found for the selected runtime.</span>
          </div>
        ) : (
          <div className="divide-y divide-zinc-800/80">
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
                    {multi.allVisibleSelected ? "Deselect all" : "Select all"} ({visibleImages.length})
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
                Total: <strong className="text-amber-300">{formatBytes(totalBytes)}</strong>
              </span>
            </div>

            {visibleImages.map((img) => {
              const key = imageKey(img);
              const isSelected = multi.selectedSet.has(key);
              const isFocused = multi.focusKey === key;
              return (
                <div
                  key={key}
                  data-entry-path={key}
                  onClick={(e) => {
                    if (marquee.consumeJustDragged()) return;
                    multi.handleItemClick(key, e);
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
                        multi.toggleKey(key);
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
                          {img.repository}:{img.tag}
                        </span>
                        <span className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.2 text-[10px] uppercase text-zinc-300">
                          {img.runtime}
                        </span>
                      </div>
                      <div className="truncate font-mono text-[11px] text-zinc-400">
                        {img.id}
                        {img.created_since ? ` · ${img.created_since}` : ""}
                      </div>
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-xs font-semibold text-zinc-200">
                    {img.size_display}
                  </span>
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
      {selectedImages.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-950/80 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-3">
            <span className="text-zinc-300">
              Selected:{" "}
              <strong className="font-mono text-zinc-100">
                {selectedImages.length}
              </strong>{" "}
              image(s) ·{" "}
              <strong className="font-mono text-amber-300">
                {formatBytes(selectedBytes)}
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

          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmRemove(true)}
            className="flex items-center gap-1.5 rounded bg-rose-500 px-3 py-1 font-semibold text-zinc-950 hover:bg-rose-400 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remove Selected ({selectedImages.length})
          </button>
        </div>
      )}

      {confirmRemove && selectedImages.length > 0 && (
        <ConfirmDeleteDialog
          title={`Remove ${selectedImages.length} container image(s)?`}
          description="Images are removed without -f, so images in use by running containers will be safely skipped."
          confirmLabel="Remove Selected"
          destructive
          items={confirmItems}
          totalBytes={selectedBytes}
          busy={busy}
          onConfirm={() => void handleRemoveConfirmed()}
          onCancel={() => setConfirmRemove(false)}
        />
      )}
    </div>
  );
};
