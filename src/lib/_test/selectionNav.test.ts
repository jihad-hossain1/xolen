import { describe, expect, it } from "vitest";
import {
  computeInvertedSelection,
  computeNextIndex,
  computeRangeSelection,
  computeToggleSelection,
} from "../selectionNav";

describe("selectionNav helpers", () => {
  it("computes next index for vertical lists and multi-column grids", () => {
    expect(computeNextIndex(-1, 5, "down", 1)).toBe(0);
    expect(computeNextIndex(-1, 5, "up", 1)).toBe(4);
    expect(computeNextIndex(1, 5, "down", 1)).toBe(2);
    expect(computeNextIndex(1, 5, "up", 1)).toBe(0);
    expect(computeNextIndex(0, 5, "up", 1)).toBe(0);
    expect(computeNextIndex(4, 5, "down", 1)).toBe(4);
    expect(computeNextIndex(2, 5, "home", 1)).toBe(0);
    expect(computeNextIndex(2, 5, "end", 1)).toBe(4);

    // 4-column grid navigation
    expect(computeNextIndex(1, 10, "down", 4)).toBe(5);
    expect(computeNextIndex(5, 10, "up", 4)).toBe(1);
    expect(computeNextIndex(5, 10, "right", 4)).toBe(6);
    expect(computeNextIndex(5, 10, "left", 4)).toBe(4);
    expect(computeNextIndex(7, 10, "down", 4)).toBe(9);
  });

  it("computes contiguous Shift ranges forward, backward, and additively", () => {
    const items = ["/a", "/b", "/c", "/d", "/e"];

    // Forward range
    expect(computeRangeSelection(items, "/b", "/d")).toEqual(["/b", "/c", "/d"]);
    // Backward range
    expect(computeRangeSelection(items, "/d", "/b")).toEqual(["/b", "/c", "/d"]);
    // Additive (Ctrl+Shift) merges with existing selection
    expect(computeRangeSelection(items, "/d", "/e", ["/a"], true)).toEqual([
      "/a",
      "/d",
      "/e",
    ]);
    // Missing anchor selects only target
    expect(computeRangeSelection(items, null, "/c")).toEqual(["/c"]);
  });

  it("toggles and inverts selections cleanly", () => {
    const items = ["/a", "/b", "/c", "/d"];
    const afterAdd = computeToggleSelection(["/a"], "/c");
    expect(afterAdd).toEqual(["/a", "/c"]);

    const afterRemove = computeToggleSelection(afterAdd, "/a");
    expect(afterRemove).toEqual(["/c"]);

    expect(computeInvertedSelection(items, ["/a", "/c"])).toEqual(["/b", "/d"]);
  });
});
