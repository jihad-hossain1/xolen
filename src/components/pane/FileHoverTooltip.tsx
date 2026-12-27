import React, { useEffect, useState } from "react";
import { formatBytes, formatDate } from "../../lib/format";
import { clampTooltipPosition, isRasterPreviewImage } from "../../lib/imagePreview";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { getEntryTypeLabel } from "../../lib/viewModes";
import type { VfsEntry } from "../../types/vfs";

// In-memory cache for full-resolution image dimensions
const dimsCache = new Map<string, { width: number; height: number } | null>();

interface FileHoverTooltipProps {
  entry: VfsEntry;
  x: number;
  y: number;
}

export const FileHoverTooltip: React.FC<FileHoverTooltipProps> = ({ entry, x, y }) => {
  const isRaster = isRasterPreviewImage(entry);
  const dimKey = `${entry.path}|${entry.size}|${entry.modified_ms}`;
  const [dims, setDims] = useState<{ width: number; height: number } | null>(() =>
    isRaster ? (dimsCache.get(dimKey) ?? null) : null,
  );

  useEffect(() => {
    if (!isRaster || !isTauriRuntime()) {
      setDims(null);
      return;
    }
    if (dimsCache.has(dimKey)) {
      setDims(dimsCache.get(dimKey) ?? null);
      return;
    }
    let active = true;
    ipc
      .getImageDimensions(entry.path)
      .then((res) => {
        dimsCache.set(dimKey, res);
        if (active) setDims(res);
      })
      .catch(() => {
        dimsCache.set(dimKey, null);
        if (active) setDims(null);
      });
    return () => {
      active = false;
    };
  }, [isRaster, dimKey, entry.path]);

  const pos = clampTooltipPosition(
    x,
    y,
    260,
    130,
    window.innerWidth,
    window.innerHeight,
  );

  return (
    <div
      style={{ left: pos.left, top: pos.top }}
      className="pointer-events-none fixed z-50 w-64 rounded-lg border border-zinc-700 bg-zinc-900/95 p-2.5 text-[11px] text-zinc-200 shadow-2xl backdrop-blur-sm"
    >
      <div className="mb-1.5 break-all font-semibold text-zinc-100">
        {entry.name}
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[10px]">
        <span className="text-zinc-500">Type</span>
        <span className="truncate text-zinc-300">{getEntryTypeLabel(entry)}</span>

        {entry.kind !== "directory" && (
          <>
            <span className="text-zinc-500">Size</span>
            <span className="font-mono text-zinc-300">{formatBytes(entry.size)}</span>
          </>
        )}

        {dims && (
          <>
            <span className="text-zinc-500">Dimensions</span>
            <span className="font-mono text-amber-300">
              {dims.width} × {dims.height} px
            </span>
          </>
        )}

        <span className="text-zinc-500">Modified</span>
        <span className="text-zinc-300">{formatDate(entry.modified_ms)}</span>

        {entry.is_symlink && entry.symlink_target && (
          <>
            <span className="text-zinc-500">Target</span>
            <span className="truncate font-mono text-cyan-400">{entry.symlink_target}</span>
          </>
        )}
      </div>
    </div>
  );
};
