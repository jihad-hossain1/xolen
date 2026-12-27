import { useCallback, useEffect, useRef, useState } from "react";
import {
  computeAutoScrollDelta,
  computeVirtualizedRowRange,
  mergeMarqueeSelection,
  normalizeRect,
  rectsIntersect,
} from "../lib/marqueeSelection";

export interface MarqueeOverlayBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface UseMarqueeSelectionOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  enabled: boolean;
  isVirtualizedDetails: boolean;
  rowHeight: number;
  orderedPaths: string[];
  currentSelectedPaths: string[];
  onApplySelection: (paths: string[]) => void;
  onDragStart?: () => void;
}

const DRAG_THRESHOLD_PX = 5;

export function useMarqueeSelection({
  containerRef,
  enabled,
  isVirtualizedDetails,
  rowHeight,
  orderedPaths,
  currentSelectedPaths,
  onApplySelection,
  onDragStart,
}: UseMarqueeSelectionOptions) {
  const [overlayBox, setOverlayBox] = useState<MarqueeOverlayBox | null>(null);
  const justDraggedRef = useRef(false);

  // Keep latest values accessible inside window listeners without re-binding mid-drag
  const latestRef = useRef({
    isVirtualizedDetails,
    rowHeight,
    orderedPaths,
    currentSelectedPaths,
    onApplySelection,
    onDragStart,
  });
  latestRef.current = {
    isVirtualizedDetails,
    rowHeight,
    orderedPaths,
    currentSelectedPaths,
    onApplySelection,
    onDragStart,
  };

  const dragRef = useRef<{
    active: boolean;
    dragging: boolean;
    additive: boolean;
    baseSelected: string[];
    startClientX: number;
    startClientY: number;
    startContentX: number;
    startContentY: number;
    pointerX: number;
    pointerY: number;
    rafId: number | null;
    lastAppliedKey: string;
  } | null>(null);

  const evaluateDrag = useCallback(() => {
    const drag = dragRef.current;
    const container = containerRef.current;
    if (!drag || !drag.dragging || !container) return;

    const cRect = container.getBoundingClientRect();
    const curContentX = drag.pointerX - cRect.left + container.scrollLeft;
    const curContentY = drag.pointerY - cRect.top + container.scrollTop;

    const contentRect = normalizeRect(
      drag.startContentX,
      drag.startContentY,
      curContentX,
      curContentY,
    );

    // Clamp visual overlay box to the visible scroll container viewport
    const startViewX = drag.startContentX - container.scrollLeft + cRect.left;
    const startViewY = drag.startContentY - container.scrollTop + cRect.top;
    const viewRect = normalizeRect(startViewX, startViewY, drag.pointerX, drag.pointerY);
    const clampedLeft = Math.max(cRect.left, Math.min(cRect.right, viewRect.left));
    const clampedRight = Math.max(cRect.left, Math.min(cRect.right, viewRect.right));
    const clampedTop = Math.max(cRect.top, Math.min(cRect.bottom, viewRect.top));
    const clampedBottom = Math.max(cRect.top, Math.min(cRect.bottom, viewRect.bottom));

    setOverlayBox({
      left: clampedLeft,
      top: clampedTop,
      width: Math.max(0, clampedRight - clampedLeft),
      height: Math.max(0, clampedBottom - clampedTop),
    });

    const { isVirtualizedDetails: isVirt, rowHeight: rh, orderedPaths: paths } =
      latestRef.current;

    let hitPaths: string[] = [];
    if (isVirt) {
      // Subtract any error banner offset above the virtualized rows container
      const rowsHost = container.querySelector('[data-virtual-rows="true"]') as HTMLElement | null;
      const offsetTop = rowsHost
        ? rowsHost.getBoundingClientRect().top - cRect.top + container.scrollTop
        : 0;
      const range = computeVirtualizedRowRange(
        contentRect.top - offsetTop,
        contentRect.bottom - offsetTop,
        rh,
        paths.length,
      );
      if (range) {
        hitPaths = paths.slice(range[0], range[1] + 1);
      }
    } else {
      const items = container.querySelectorAll<HTMLElement>("[data-entry-path]");
      for (const el of items) {
        const path = el.dataset.entryPath;
        if (!path) continue;
        const r = el.getBoundingClientRect();
        const itemContentRect = {
          left: r.left - cRect.left + container.scrollLeft,
          top: r.top - cRect.top + container.scrollTop,
          right: r.right - cRect.left + container.scrollLeft,
          bottom: r.bottom - cRect.top + container.scrollTop,
        };
        if (rectsIntersect(contentRect, itemContentRect)) {
          hitPaths.push(path);
        }
      }
    }

    const nextSelected = mergeMarqueeSelection(hitPaths, drag.baseSelected, drag.additive);
    const key = nextSelected.join("\0");
    if (key !== drag.lastAppliedKey) {
      drag.lastAppliedKey = key;
      latestRef.current.onApplySelection(nextSelected);
    }
  }, [containerRef]);

  const stopDrag = useCallback(() => {
    const drag = dragRef.current;
    if (!drag) return;
    if (drag.rafId !== null) {
      window.cancelAnimationFrame(drag.rafId);
    }
    const wasDragging = drag.dragging;
    dragRef.current = null;
    setOverlayBox(null);
    if (wasDragging) {
      justDraggedRef.current = true;
      window.setTimeout(() => {
        justDraggedRef.current = false;
      }, 60);
    }
  }, []);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || !drag.active) return;

      drag.pointerX = e.clientX;
      drag.pointerY = e.clientY;

      if (!drag.dragging) {
        const dx = e.clientX - drag.startClientX;
        const dy = e.clientY - drag.startClientY;
        if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
        drag.dragging = true;
        latestRef.current.onDragStart?.();

        const step = () => {
          const cur = dragRef.current;
          const container = containerRef.current;
          if (!cur || !cur.dragging || !container) return;
          const cRect = container.getBoundingClientRect();
          const delta = computeAutoScrollDelta(cur.pointerY, cRect.top, cRect.bottom);
          if (delta !== 0) {
            const before = container.scrollTop;
            container.scrollTop += delta;
            if (container.scrollTop !== before) {
              evaluateDrag();
            }
          }
          cur.rafId = window.requestAnimationFrame(step);
        };
        drag.rafId = window.requestAnimationFrame(step);
      }

      evaluateDrag();
    };

    const onPointerUp = () => {
      if (dragRef.current) stopDrag();
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [containerRef, evaluateDrag, stopDrag]);

  useEffect(() => () => stopDrag(), [stopDrag]);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!enabled) return;
      if (e.button !== 0 || e.pointerType === "touch") return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("button, input, a, select, textarea, [role='menu']")) {
        return;
      }
      const container = containerRef.current;
      if (!container) return;

      const cRect = container.getBoundingClientRect();
      // Ignore pointer down on native scrollbar gutter
      if (e.clientX >= cRect.right - 10 || e.clientY >= cRect.bottom - 10) {
        return;
      }

      const additive = e.ctrlKey || e.metaKey || e.shiftKey;
      dragRef.current = {
        active: true,
        dragging: false,
        additive,
        baseSelected: additive ? [...latestRef.current.currentSelectedPaths] : [],
        startClientX: e.clientX,
        startClientY: e.clientY,
        startContentX: e.clientX - cRect.left + container.scrollLeft,
        startContentY: e.clientY - cRect.top + container.scrollTop,
        pointerX: e.clientX,
        pointerY: e.clientY,
        rafId: null,
        lastAppliedKey: "",
      };
    },
    [enabled, containerRef],
  );

  const consumeJustDragged = useCallback(() => {
    if (justDraggedRef.current) {
      justDraggedRef.current = false;
      return true;
    }
    return false;
  }, []);

  return {
    overlayBox,
    handlePointerDown,
    consumeJustDragged,
  };
}
