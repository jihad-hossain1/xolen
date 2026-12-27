export interface BoxRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function normalizeRect(x1: number, y1: number, x2: number, y2: number): BoxRect {
  return {
    left: Math.min(x1, x2),
    top: Math.min(y1, y2),
    right: Math.max(x1, x2),
    bottom: Math.max(y1, y2),
  };
}

export function rectsIntersect(a: BoxRect, b: BoxRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

/**
 * Computes smooth vertical scroll speed (pixels per animation frame) when pointerY
 * approaches the top or bottom edge of a scroll container.
 */
export function computeAutoScrollDelta(
  pointerY: number,
  containerTop: number,
  containerBottom: number,
  edgePx = 36,
  maxSpeed = 16,
): number {
  if (pointerY < containerTop + edgePx) {
    const ratio = Math.min(1, Math.max(0, (containerTop + edgePx - pointerY) / edgePx));
    return -Math.ceil(ratio * maxSpeed);
  }
  if (pointerY > containerBottom - edgePx) {
    const ratio = Math.min(1, Math.max(0, (pointerY - (containerBottom - edgePx)) / edgePx));
    return Math.ceil(ratio * maxSpeed);
  }
  return 0;
}

/**
 * Computes the inclusive row index range intersecting `[rectTop, rectBottom]` in a
 * uniform-height virtualized list.
 */
export function computeVirtualizedRowRange(
  rectTop: number,
  rectBottom: number,
  rowHeight: number,
  totalRows: number,
): [number, number] | null {
  if (totalRows <= 0 || rowHeight <= 0 || rectBottom <= 0) return null;
  const maxContentY = totalRows * rowHeight;
  if (rectTop >= maxContentY) return null;

  const start = Math.max(0, Math.floor(rectTop / rowHeight));
  const end = Math.min(totalRows - 1, Math.floor(Math.max(0, rectBottom - 0.5) / rowHeight));
  if (start > end) return null;
  return [start, end];
}

/**
 * Merges marquee-hit paths with a base selection (when Ctrl/Shift additive drag is used).
 */
export function mergeMarqueeSelection(
  hitPaths: string[],
  basePaths: string[],
  additive: boolean,
): string[] {
  if (!additive) return hitPaths;
  const merged = new Set(basePaths);
  for (const p of hitPaths) {
    merged.add(p);
  }
  return Array.from(merged);
}
