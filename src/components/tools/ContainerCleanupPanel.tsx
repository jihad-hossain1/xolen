import React, { useEffect, useMemo, useState } from "react";
import {
  Box,
  CheckSquare,
  RefreshCw,
  Square,
  Trash2,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes } from "../../lib/format";
import { useXplorarStore } from "../../store/useXplorarStore";
import type { ContainerImageInfo, ContainerScanResult } from "../../types/vfs";

type RuntimeFilter = "all" | "docker" | "podman";

function imageKey(img: ContainerImageInfo): string {
  return `${img.runtime}:${img.id}`;
}

export const ContainerCleanupPanel: React.FC = () => {
  const pushToast = useXplorarStore((s) => s.pushToast);

  const [scan, setScan] = useState<ContainerScanResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runtimeFilter, setRuntimeFilter] = useState<RuntimeFilter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmRemove, setConfirmRemove] = useState(false);

  const loadImages = async () => {
    setLoading(true);
    setError(null);
    setConfirmRemove(false);
    try {
      const res = await ipc.containerListImages();
      setScan(res);
      setSelected(new Set());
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

  const visibleImages = useMemo(() => {
    const imgs = scan?.images ?? [];
    if (runtimeFilter === "all") return imgs;
    return imgs.filter((i) => i.runtime === runtimeFilter);
  }, [scan, runtimeFilter]);

  const selectedImages = useMemo(() => {
    const imgs = scan?.images ?? [];
    return imgs.filter((i) => selected.has(imageKey(i)));
  }, [scan, selected]);

  const selectedBytes = useMemo(
    () => selectedImages.reduce((sum, i) => sum + i.size_bytes, 0),
    [selectedImages],
  );

  const totalBytes = useMemo(
    () => visibleImages.reduce((sum, i) => sum + i.size_bytes, 0),
    [visibleImages],
  );

  const toggleImage = (img: ContainerImageInfo) => {
    setConfirmRemove(false);
    const key = imageKey(img);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleRemoveConfirmed = async () => {
    if (selectedImages.length === 0) return;
    setBusy(true);
    setConfirmRemove(false);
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
    if (removed > 0) {
      pushToast("success", `Removed ${removed} container image(s)`);
    }
    if (errors.length > 0) {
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
      <div className="min-h-0 flex-1 overflow-auto">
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
            <div className="flex items-center justify-between bg-zinc-950/50 px-4 py-1.5 text-[11px] text-zinc-400">
              <span>{visibleImages.length} image(s)</span>
              <span className="font-mono text-zinc-300">
                Total: <strong className="text-amber-300">{formatBytes(totalBytes)}</strong>
              </span>
            </div>

            {visibleImages.map((img) => {
              const key = imageKey(img);
              const isSelected = selected.has(key);
              return (
                <div
                  key={key}
                  onClick={() => toggleImage(img)}
                  className={`flex cursor-pointer items-center justify-between gap-3 px-4 py-2 text-xs transition ${
                    isSelected ? "bg-amber-500/10" : "hover:bg-zinc-800/50"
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
      </div>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-950/70 px-4 py-2.5 text-xs">
        <span className="text-zinc-400">
          Selected:{" "}
          <strong className="font-mono text-zinc-100">
            {selectedImages.length}
          </strong>{" "}
          image(s) ·{" "}
          <strong className="font-mono text-amber-300">
            {formatBytes(selectedBytes)}
          </strong>
        </span>

        <div className="flex items-center gap-2">
          {confirmRemove ? (
            <>
              <span className="text-[11px] text-amber-300">
                Remove {selectedImages.length} image(s) (never uses -f)?
              </span>
              <button
                type="button"
                onClick={() => setConfirmRemove(false)}
                className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-zinc-200 hover:bg-zinc-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRemoveConfirmed()}
                className="flex items-center gap-1 rounded bg-rose-500 px-3 py-1 font-semibold text-zinc-950 hover:bg-rose-400 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {busy ? "Removing..." : "Confirm"}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={selectedImages.length === 0 || busy}
              onClick={() => setConfirmRemove(true)}
              className="flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1 font-semibold text-zinc-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove Selected
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
