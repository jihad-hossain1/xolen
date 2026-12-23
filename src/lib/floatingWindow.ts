export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ResizeEdge = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

export const DEFAULT_MIN_WIDTH = 560;
export const DEFAULT_MIN_HEIGHT = 380;
const MIN_VISIBLE_X = 120;

export function getDefaultWindowRect(
  viewportW: number,
  viewportH: number,
  maxWidth = 1152,
): WindowRect {
  const safeVw = Math.max(320, viewportW);
  const safeVh = Math.max(320, viewportH);
  const width = Math.min(maxWidth, Math.max(DEFAULT_MIN_WIDTH, safeVw - 48));
  const height = Math.min(
    Math.round(safeVh * 0.86),
    Math.max(DEFAULT_MIN_HEIGHT, safeVh - 48),
  );
  const clampedW = Math.min(width, safeVw - 16);
  const clampedH = Math.min(height, safeVh - 16);
  return {
    x: Math.max(8, Math.round((safeVw - clampedW) / 2)),
    y: Math.max(8, Math.round((safeVh - clampedH) / 2)),
    width: clampedW,
    height: clampedH,
  };
}

export function clampWindowRect(
  rect: WindowRect,
  viewportW: number,
  viewportH: number,
  minW = DEFAULT_MIN_WIDTH,
  minH = DEFAULT_MIN_HEIGHT,
): WindowRect {
  const safeVw = Math.max(320, viewportW);
  const safeVh = Math.max(320, viewportH);
  const effMinW = Math.min(minW, safeVw - 16);
  const effMinH = Math.min(minH, safeVh - 16);

  const width = Math.max(effMinW, Math.min(safeVw, Math.round(rect.width)));
  const height = Math.max(effMinH, Math.min(safeVh, Math.round(rect.height)));

  const minX = -(width - MIN_VISIBLE_X);
  const maxX = safeVw - MIN_VISIBLE_X;
  const maxY = Math.max(0, safeVh - 44);

  const x = Math.max(minX, Math.min(maxX, Math.round(rect.x)));
  const y = Math.max(0, Math.min(maxY, Math.round(rect.y)));

  return { x, y, width, height };
}

export function applyWindowResize(
  startRect: WindowRect,
  edge: ResizeEdge,
  dx: number,
  dy: number,
  viewportW: number,
  viewportH: number,
  minW = DEFAULT_MIN_WIDTH,
  minH = DEFAULT_MIN_HEIGHT,
): WindowRect {
  const safeVw = Math.max(320, viewportW);
  const safeVh = Math.max(320, viewportH);
  const effMinW = Math.min(minW, safeVw - 16);
  const effMinH = Math.min(minH, safeVh - 16);

  let { x, y, width, height } = startRect;
  const right = startRect.x + startRect.width;
  const bottom = startRect.y + startRect.height;

  if (edge.includes("e")) {
    width = Math.max(effMinW, Math.min(safeVw - startRect.x, startRect.width + dx));
  }
  if (edge.includes("s")) {
    height = Math.max(effMinH, Math.min(safeVh - startRect.y, startRect.height + dy));
  }
  if (edge.includes("w")) {
    const rawW = startRect.width - dx;
    const clampedW = Math.max(effMinW, Math.min(right, rawW));
    width = clampedW;
    x = right - clampedW;
  }
  if (edge.includes("n")) {
    const rawH = startRect.height - dy;
    const clampedH = Math.max(effMinH, Math.min(bottom, rawH));
    height = clampedH;
    y = bottom - clampedH;
  }

  return clampWindowRect({ x, y, width, height }, safeVw, safeVh, minW, minH);
}

export function loadWindowRect(
  storageKey: string,
  viewportW: number,
  viewportH: number,
  legacyStorageKey?: string,
): WindowRect {
  try {
    const raw =
      window.localStorage.getItem(storageKey) ??
      (legacyStorageKey ? window.localStorage.getItem(legacyStorageKey) : null);
    if (!raw) return getDefaultWindowRect(viewportW, viewportH);
    const parsed = JSON.parse(raw) as Partial<WindowRect>;
    if (
      typeof parsed.x === "number" &&
      typeof parsed.y === "number" &&
      typeof parsed.width === "number" &&
      typeof parsed.height === "number" &&
      Number.isFinite(parsed.x) &&
      Number.isFinite(parsed.y) &&
      Number.isFinite(parsed.width) &&
      Number.isFinite(parsed.height)
    ) {
      return clampWindowRect(
        {
          x: parsed.x,
          y: parsed.y,
          width: parsed.width,
          height: parsed.height,
        },
        viewportW,
        viewportH,
      );
    }
  } catch {
    // Ignore storage errors
  }
  return getDefaultWindowRect(viewportW, viewportH);
}

export function saveWindowRect(storageKey: string, rect: WindowRect): void {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(rect));
  } catch {
    // Ignore storage errors
  }
}
