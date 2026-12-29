import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  computeInvertedSelection,
  computeNextIndex,
  computeRangeSelection,
  computeToggleSelection,
  type NavDirection,
} from "../lib/selectionNav";

export interface UseListMultiSelectOptions {
  /** Ordered keys of the currently visible items. */
  orderedKeys: string[];
  /** Whether keyboard shortcuts (Ctrl+A, Ctrl+I, Escape, Shift+Arrows, Delete) are active. */
  shortcutsActive: boolean;
  /** Called when the user presses Delete (with current selected keys). */
  onDeleteRequest?: (selectedKeys: string[]) => void;
}

/**
 * Pure helper to compute the next selection + anchor after a pointer click with
 * Windows Explorer modifier semantics:
 * - plain click: select single
 * - Ctrl/Cmd+click: toggle item
 * - Shift+click: contiguous range from anchor
 * - Ctrl/Cmd+Shift+click: additive contiguous range from anchor
 */
export function computeClickSelection(
  orderedKeys: string[],
  currentSelected: string[],
  anchorKey: string | null,
  targetKey: string,
  modifiers: { ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean },
): { selected: string[]; anchor: string | null } {
  const ctrl = Boolean(modifiers.ctrlKey || modifiers.metaKey);
  const shift = Boolean(modifiers.shiftKey);

  if (shift && ctrl) {
    return {
      selected: computeRangeSelection(orderedKeys, anchorKey, targetKey, currentSelected, true),
      anchor: anchorKey ?? targetKey,
    };
  }
  if (shift) {
    return {
      selected: computeRangeSelection(orderedKeys, anchorKey, targetKey, currentSelected, false),
      anchor: anchorKey ?? targetKey,
    };
  }
  if (ctrl) {
    return {
      selected: computeToggleSelection(currentSelected, targetKey),
      anchor: targetKey,
    };
  }
  return {
    selected: [targetKey],
    anchor: targetKey,
  };
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return false;
}

export function useListMultiSelect({
  orderedKeys,
  shortcutsActive,
  onDeleteRequest,
}: UseListMultiSelectOptions) {
  const [selectedList, setSelectedList] = useState<string[]>([]);
  const [anchorKey, setAnchorKey] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);

  const selectedSet = useMemo(() => new Set(selectedList), [selectedList]);

  const clearSelection = useCallback(() => {
    setSelectedList([]);
    setAnchorKey(null);
    setFocusKey(null);
  }, []);

  const applySelection = useCallback((keys: string[]) => {
    setSelectedList(keys);
  }, []);

  const toggleKey = useCallback((key: string) => {
    setSelectedList((prev) => computeToggleSelection(prev, key));
    setAnchorKey(key);
    setFocusKey(key);
  }, []);

  const handleItemClick = useCallback(
    (
      key: string,
      e: Pick<React.MouseEvent, "ctrlKey" | "metaKey" | "shiftKey">,
    ) => {
      const next = computeClickSelection(
        orderedKeys,
        selectedList,
        anchorKey,
        key,
        e,
      );
      setSelectedList(next.selected);
      setAnchorKey(next.anchor);
      setFocusKey(key);
    },
    [orderedKeys, selectedList, anchorKey],
  );

  const allVisibleSelected = useMemo(
    () => orderedKeys.length > 0 && orderedKeys.every((k) => selectedSet.has(k)),
    [orderedKeys, selectedSet],
  );

  const toggleSelectAllVisible = useCallback(() => {
    if (allVisibleSelected) {
      const visible = new Set(orderedKeys);
      setSelectedList((prev) => prev.filter((k) => !visible.has(k)));
    } else {
      setSelectedList((prev) => {
        const merged = new Set(prev);
        for (const k of orderedKeys) merged.add(k);
        return Array.from(merged);
      });
    }
  }, [allVisibleSelected, orderedKeys]);

  const invertVisibleSelection = useCallback(() => {
    setSelectedList(computeInvertedSelection(orderedKeys, selectedList));
  }, [orderedKeys, selectedList]);

  // Keep latest values in a ref so the window keydown listener stays lightweight
  const latestRef = useRef({
    orderedKeys,
    selectedList,
    anchorKey,
    focusKey,
    onDeleteRequest,
  });
  latestRef.current = {
    orderedKeys,
    selectedList,
    anchorKey,
    focusKey,
    onDeleteRequest,
  };

  useEffect(() => {
    if (!shortcutsActive) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      const {
        orderedKeys: keys,
        selectedList: sel,
        anchorKey: anchor,
        focusKey: focus,
        onDeleteRequest: delCb,
      } = latestRef.current;

      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      if (ctrl && key === "a") {
        if (keys.length === 0) return;
        e.preventDefault();
        setSelectedList([...keys]);
        if (!anchor) setAnchorKey(keys[0]);
        return;
      }

      if (ctrl && key === "i") {
        if (keys.length === 0) return;
        e.preventDefault();
        setSelectedList(computeInvertedSelection(keys, sel));
        return;
      }

      if (e.key === "Escape") {
        if (sel.length > 0) {
          e.preventDefault();
          clearSelection();
        }
        return;
      }

      if (e.key === "Delete" && sel.length > 0 && delCb) {
        e.preventDefault();
        delCb(sel);
        return;
      }

      let dir: NavDirection | null = null;
      if (e.key === "ArrowDown") dir = "down";
      else if (e.key === "ArrowUp") dir = "up";
      else if (e.key === "Home") dir = "home";
      else if (e.key === "End") dir = "end";

      if (dir && keys.length > 0) {
        e.preventDefault();
        const curIdx = focus
          ? keys.indexOf(focus)
          : sel.length > 0
            ? keys.indexOf(sel[sel.length - 1])
            : -1;
        const nextIdx = computeNextIndex(curIdx, keys.length, dir, 1);
        if (nextIdx < 0) return;
        const nextKey = keys[nextIdx];
        setFocusKey(nextKey);

        if (e.shiftKey) {
          const effAnchor = anchor ?? (curIdx >= 0 ? keys[curIdx] : nextKey);
          setAnchorKey(effAnchor);
          setSelectedList(
            computeRangeSelection(keys, effAnchor, nextKey, sel, ctrl),
          );
        } else if (ctrl) {
          // Ctrl+Arrow moves focus cursor without changing selection
          if (!anchor) setAnchorKey(nextKey);
        } else {
          setAnchorKey(nextKey);
          setSelectedList([nextKey]);
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [shortcutsActive, clearSelection]);

  return {
    selectedList,
    selectedSet,
    anchorKey,
    focusKey,
    allVisibleSelected,
    clearSelection,
    applySelection,
    toggleKey,
    handleItemClick,
    toggleSelectAllVisible,
    invertVisibleSelection,
  };
}
