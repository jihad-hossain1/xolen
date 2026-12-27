export type NavDirection = "up" | "down" | "left" | "right" | "home" | "end";

/**
 * Computes the next item index given current index, total items, direction,
 * and visual grid column count (1 for vertical list/details views).
 */
export function computeNextIndex(
  currentIndex: number,
  total: number,
  direction: NavDirection,
  columns = 1,
): number {
  if (total <= 0) return -1;
  const cols = Math.max(1, columns);

  if (direction === "home") return 0;
  if (direction === "end") return total - 1;

  if (currentIndex < 0 || currentIndex >= total) {
    return direction === "up" || direction === "left" ? total - 1 : 0;
  }

  switch (direction) {
    case "left":
      return Math.max(0, currentIndex - 1);
    case "right":
      return Math.min(total - 1, currentIndex + 1);
    case "up":
      return Math.max(0, currentIndex - cols);
    case "down":
      return Math.min(total - 1, currentIndex + cols);
  }
}

/**
 * Computes a contiguous selection slice between `anchorPath` and `targetPath`
 * along the ordered visible paths. When `additive` is true (Ctrl+Shift),
 * merges the range into `existingSelected`.
 */
export function computeRangeSelection(
  orderedPaths: string[],
  anchorPath: string | null,
  targetPath: string,
  existingSelected: string[] = [],
  additive = false,
): string[] {
  const targetIdx = orderedPaths.indexOf(targetPath);
  if (targetIdx < 0) return existingSelected;

  const anchorIdx = anchorPath ? orderedPaths.indexOf(anchorPath) : -1;
  const start = anchorIdx >= 0 ? Math.min(anchorIdx, targetIdx) : targetIdx;
  const end = anchorIdx >= 0 ? Math.max(anchorIdx, targetIdx) : targetIdx;
  const range = orderedPaths.slice(start, end + 1);

  if (!additive) {
    return range;
  }

  const merged = new Set(existingSelected);
  for (const p of range) {
    merged.add(p);
  }
  return Array.from(merged);
}

/**
 * Toggles a single path inside `selectedPaths` while preserving order.
 */
export function computeToggleSelection(
  selectedPaths: string[],
  targetPath: string,
): string[] {
  if (selectedPaths.includes(targetPath)) {
    return selectedPaths.filter((p) => p !== targetPath);
  }
  return [...selectedPaths, targetPath];
}

/**
 * Returns all items from `orderedPaths` that are not currently selected.
 */
export function computeInvertedSelection(
  orderedPaths: string[],
  selectedPaths: string[],
): string[] {
  const selected = new Set(selectedPaths);
  return orderedPaths.filter((p) => !selected.has(p));
}
