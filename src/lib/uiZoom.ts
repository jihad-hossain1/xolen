export const MIN_UI_ZOOM = 50;
export const MAX_UI_ZOOM = 200;
export const DEFAULT_UI_ZOOM = 100;
export const UI_ZOOM_STEP = 10;

export type ZoomAction = "in" | "out" | "reset";

export interface ZoomKeyEventLike {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey?: boolean;
  key: string;
  code?: string;
}

export interface WheelDeltaLike {
  deltaY: number;
  deltaMode?: number;
}

export function clampUiZoom(value?: number | null): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_UI_ZOOM;
  }
  const rounded = Math.round(value);
  return Math.max(MIN_UI_ZOOM, Math.min(MAX_UI_ZOOM, rounded));
}

export function stepUiZoom(current: number, direction: 1 | -1): number {
  const base = clampUiZoom(current);
  return clampUiZoom(base + direction * UI_ZOOM_STEP);
}

export function uiZoomToFactor(percent: number): number {
  return clampUiZoom(percent) / 100;
}

export function formatUiZoom(percent: number): string {
  return `${clampUiZoom(percent)}%`;
}

export function classifyZoomKeyEvent(e: ZoomKeyEventLike): ZoomAction | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;

  if (e.key === "+" || e.key === "=" || e.code === "Equal" || e.code === "NumpadAdd") {
    return "in";
  }
  if (e.key === "-" || e.key === "_" || e.code === "Minus" || e.code === "NumpadSubtract") {
    return "out";
  }
  if (e.key === "0" || (e.code === "Numpad0" && !e.shiftKey)) {
    return "reset";
  }
  return null;
}

export function isInsideLocalZoomScope(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false;
  return Boolean((target as Element).closest('[data-zoom-scope="local"]'));
}

export function isDesktopZoomSupported(platform?: string | null): boolean {
  return platform !== "android" && platform !== "ios";
}

/**
 * Normalizes both discrete mouse wheel notches and rapid fractional trackpad
 * pinch events (which emit small pixel deltas) into discrete zoom steps.
 */
export function createWheelStepAccumulator(threshold = 40, resetIdleMs = 200) {
  let accumulated = 0;
  let lastTime = 0;

  return (e: WheelDeltaLike, now = Date.now()): 1 | -1 | 0 => {
    const dy = e.deltaY;
    if (!Number.isFinite(dy) || dy === 0) return 0;

    if (now - lastTime > resetIdleMs) {
      accumulated = 0;
    }
    lastTime = now;

    // Non-pixel delta modes (lines/pages) or large discrete notches fire immediately.
    if ((e.deltaMode ?? 0) !== 0 || Math.abs(dy) >= threshold) {
      accumulated = 0;
      return dy < 0 ? 1 : -1;
    }

    // Reset if scroll direction flips mid-gesture.
    if (accumulated !== 0 && Math.sign(accumulated) !== Math.sign(dy)) {
      accumulated = 0;
    }

    accumulated += dy;
    if (Math.abs(accumulated) >= threshold) {
      const dir: 1 | -1 = accumulated < 0 ? 1 : -1;
      accumulated = 0;
      return dir;
    }
    return 0;
  };
}

export async function applyWebviewZoom(percent: number, platform?: string | null): Promise<void> {
  if (!isDesktopZoomSupported(platform)) return;
  if (typeof window === "undefined") return;
  const isTauri = "__TAURI_INTERNALS__" in window || "__TAURI__" in window;
  if (!isTauri) return;

  try {
    const { getCurrentWebview } = await import("@tauri-apps/api/webview");
    await getCurrentWebview().setZoom(uiZoomToFactor(percent));
  } catch {
    // Ignore on platforms/environments where native webview zoom is unavailable.
  }
}
