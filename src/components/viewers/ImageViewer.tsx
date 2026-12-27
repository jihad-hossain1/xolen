import React, { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, RotateCw, ZoomIn, ZoomOut, Maximize2 } from "lucide-react";
import { ipc } from "../../lib/ipc";
import { classifyZoomKeyEvent } from "../../lib/uiZoom";
import type { VfsEntry } from "../../types/vfs";

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico"]);

interface ImageViewerProps {
  entry: VfsEntry;
  siblings: VfsEntry[];
  onSelectEntry: (entry: VfsEntry) => void;
}

export const ImageViewer: React.FC<ImageViewerProps> = ({
  entry,
  siblings,
  onSelectEntry,
}) => {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [srcUrl, setSrcUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  const images = useMemo(() => {
    const list = siblings.filter((s) => IMAGE_EXTS.has((s.extension ?? "").toLowerCase()));
    return list.length > 0 ? list : [entry];
  }, [siblings, entry]);

  const currentIdx = images.findIndex((i) => i.uri === entry.uri);

  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setError(null);

    if (entry.uri.startsWith("archive://")) {
      setSrcUrl(null);
      ipc
        .readBase64(entry.uri, 25 * 1024 * 1024)
        .then((b64) => {
          const ext = (entry.extension ?? "png").toLowerCase();
          const mime = ext === "svg" ? "image/svg+xml" : `image/${ext === "jpg" ? "jpeg" : ext}`;
          setSrcUrl(`data:${mime};base64,${b64}`);
        })
        .catch((err) => setError(String(err)));
    } else {
      setSrcUrl(ipc.assetUrl(entry.path));
    }
  }, [entry]);

  const goDelta = (delta: number) => {
    if (images.length <= 1) return;
    const next = (currentIdx + delta + images.length) % images.length;
    onSelectEntry(images[next]);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const zoomAction = classifyZoomKeyEvent(e);
      if (zoomAction) {
        e.preventDefault();
        e.stopPropagation();
        if (zoomAction === "in") setZoom((z) => Math.min(8, z * 1.25));
        else if (zoomAction === "out") setZoom((z) => Math.max(0.1, z / 1.25));
        else setZoom(1);
        return;
      }

      if (e.key === "ArrowLeft") goDelta(-1);
      else if (e.key === "ArrowRight") goDelta(1);
      else if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(8, z * 1.25));
      else if (e.key === "-") setZoom((z) => Math.max(0.1, z / 1.25));
      else if (e.key.toLowerCase() === "r") setRotation((r) => (r + 90) % 360);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setZoom((z) => (e.deltaY < 0 ? Math.min(8, z * 1.12) : Math.max(0.1, z / 1.12)));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.1, z / 1.25))}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 hover:bg-zinc-700"
            title="Zoom out (-)"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-12 text-center font-mono text-zinc-300">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(8, z * 1.25))}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 hover:bg-zinc-700"
            title="Zoom in (+)"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setRotation(0);
            }}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 hover:bg-zinc-700"
            title="Reset zoom"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setRotation((r) => (r + 90) % 360)}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 hover:bg-zinc-700"
            title="Rotate 90° (R)"
          >
            <RotateCw className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-2 text-zinc-400">
          <span>
            {currentIdx + 1} / {images.length}
          </span>
          <button
            type="button"
            disabled={images.length <= 1}
            onClick={() => goDelta(-1)}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 hover:bg-zinc-700 disabled:opacity-40"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={images.length <= 1}
            onClick={() => goDelta(1)}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 hover:bg-zinc-700 disabled:opacity-40"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div
        ref={viewportRef}
        data-zoom-scope="local"
        className="relative flex flex-1 items-center justify-center overflow-auto bg-zinc-950 p-4"
      >
        {error ? (
          <div className="text-xs text-rose-400">{error}</div>
        ) : srcUrl ? (
          <img
            src={srcUrl}
            alt={entry.name}
            style={{
              transform: `scale(${zoom}) rotate(${rotation}deg)`,
              transition: "transform 80ms ease-out",
            }}
            className="max-h-full max-w-full object-contain select-none"
          />
        ) : (
          <div className="text-xs text-zinc-500">Loading image...</div>
        )}
      </div>
    </div>
  );
};
