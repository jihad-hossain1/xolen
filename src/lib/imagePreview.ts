import type { VfsEntry } from "../types/vfs";

export const RASTER_PREVIEW_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "ico",
  "tif",
  "tiff",
]);

export const SVG_EXTENSIONS = new Set(["svg"]);

export function getNormalizedExtension(entry: Pick<VfsEntry, "extension" | "name">): string {
  if (entry.extension) return entry.extension.toLowerCase();
  const idx = entry.name.lastIndexOf(".");
  if (idx <= 0 || idx === entry.name.length - 1) return "";
  return entry.name.slice(idx + 1).toLowerCase();
}

export function isSvgImage(entry: Pick<VfsEntry, "extension" | "name" | "kind" | "uri">): boolean {
  if (entry.kind !== "file") return false;
  if (entry.uri.startsWith("archive://")) return false;
  return SVG_EXTENSIONS.has(getNormalizedExtension(entry));
}

export function isRasterPreviewImage(
  entry: Pick<VfsEntry, "extension" | "name" | "kind" | "uri">,
): boolean {
  if (entry.kind !== "file") return false;
  if (entry.uri.startsWith("archive://")) return false;
  return RASTER_PREVIEW_EXTENSIONS.has(getNormalizedExtension(entry));
}

export function isPreviewableImage(
  entry: Pick<VfsEntry, "extension" | "name" | "kind" | "uri">,
): boolean {
  return isRasterPreviewImage(entry) || isSvgImage(entry);
}

export function getThumbnailCacheKey(
  path: string,
  size: number,
  modifiedMs: number,
  maxDim: number,
): string {
  return `${path}|${size}|${modifiedMs}|${maxDim}`;
}

export function clampTooltipPosition(
  anchorX: number,
  anchorY: number,
  tooltipWidth: number,
  tooltipHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  offset = 14,
): { left: number; top: number } {
  const pad = 8;
  let left = anchorX + offset;
  let top = anchorY + offset;
  if (left + tooltipWidth + pad > viewportWidth) {
    left = Math.max(pad, anchorX - tooltipWidth - offset);
  }
  if (top + tooltipHeight + pad > viewportHeight) {
    top = Math.max(pad, anchorY - tooltipHeight - offset);
  }
  return { left, top };
}
