import React, { useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { EntryIcon } from "../common/EntryIcon";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import {
  getThumbnailCacheKey,
  isRasterPreviewImage,
  isSvgImage,
} from "../../lib/imagePreview";
import type { VfsEntry } from "../../types/vfs";

// Session-wide in-memory cache so scrolling/re-rendering never re-invokes IPC
const thumbnailCache = new Map<string, string>();
const MAX_CACHE_ENTRIES = 600;

function rememberThumbnail(key: string, dataUri: string) {
  if (thumbnailCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = thumbnailCache.keys().next().value;
    if (firstKey) thumbnailCache.delete(firstKey);
  }
  thumbnailCache.set(key, dataUri);
}

interface ImageThumbnailProps {
  entry: VfsEntry;
  boxClassName: string;
  fallbackIconClassName: string;
  maxDim?: number;
}

export const ImageThumbnail: React.FC<ImageThumbnailProps> = ({
  entry,
  boxClassName,
  fallbackIconClassName,
  maxDim = 160,
}) => {
  const isSvg = isSvgImage(entry);
  const isRaster = isRasterPreviewImage(entry);
  const cacheKey = getThumbnailCacheKey(entry.path, entry.size, entry.modified_ms ?? 0, maxDim);

  const [src, setSrc] = useState<string | null>(() => {
    if (!isTauriRuntime()) return null;
    if (isSvg) return convertFileSrc(entry.path);
    return thumbnailCache.get(cacheKey) ?? null;
  });
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(false);
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFailed(false);
    if (!isTauriRuntime()) {
      setSrc(null);
      return;
    }
    if (isSvg) {
      setSrc(convertFileSrc(entry.path));
      return;
    }
    setSrc(thumbnailCache.get(cacheKey) ?? null);
  }, [cacheKey, entry.path, isSvg]);

  useEffect(() => {
    if (!isRaster || src || failed || !isTauriRuntime()) return;
    const el = hostRef.current;
    if (!el) return;

    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [isRaster, src, failed]);

  useEffect(() => {
    if (!visible || !isRaster || src || failed || !isTauriRuntime()) return;
    let active = true;
    ipc
      .getThumbnail(entry.path, maxDim)
      .then((dataUri) => {
        rememberThumbnail(cacheKey, dataUri);
        if (active) setSrc(dataUri);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [visible, isRaster, src, failed, entry.path, maxDim, cacheKey]);

  if (!src || failed) {
    return (
      <div
        ref={hostRef}
        className={`flex shrink-0 items-center justify-center overflow-hidden rounded ${boxClassName}`}
      >
        <EntryIcon category="image" className={fallbackIconClassName} />
      </div>
    );
  }

  return (
    <div
      ref={hostRef}
      className={`shrink-0 overflow-hidden rounded border border-zinc-700/60 bg-zinc-950/60 ${boxClassName}`}
    >
      <img
        src={src}
        alt={entry.name}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
        className="h-full w-full object-cover"
      />
    </div>
  );
};
