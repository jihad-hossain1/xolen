import { describe, expect, it } from "vitest";
import {
  computeAutoScrollDelta,
  computeVirtualizedRowRange,
  mergeMarqueeSelection,
  normalizeRect,
  rectsIntersect,
} from "../marqueeSelection";

describe("marqueeSelection helpers", () => {
  it("normalizes rectangles regardless of drag direction", () => {
    expect(normalizeRect(200, 150, 50, 20)).toEqual({
      left: 50,
      top: 20,
      right: 200,
      bottom: 150,
    });
  });

  it("checks rectangle intersection accurately", () => {
    const box = { left: 10, top: 10, right: 100, bottom: 100 };
    expect(rectsIntersect(box, { left: 50, top: 50, right: 120, bottom: 120 })).toBe(true);
    expect(rectsIntersect(box, { left: 100, top: 10, right: 150, bottom: 50 })).toBe(false);
    expect(rectsIntersect(box, { left: 110, top: 110, right: 140, bottom: 140 })).toBe(false);
  });

  it("computes smooth edge auto-scroll deltas", () => {
    expect(computeAutoScrollDelta(100, 100, 500, 36, 16)).toBe(-16);
    expect(computeAutoScrollDelta(118, 100, 500, 36, 16)).toBe(-8);
    expect(computeAutoScrollDelta(250, 100, 500, 36, 16)).toBe(0);
    expect(computeAutoScrollDelta(482, 100, 500, 36, 16)).toBe(8);
    expect(computeAutoScrollDelta(520, 100, 500, 36, 16)).toBe(16);
  });

  it("computes virtualized row ranges across scrolled offsets", () => {
    expect(computeVirtualizedRowRange(30, 85, 28, 100)).toEqual([1, 3]);
    expect(computeVirtualizedRowRange(-20, 10, 28, 100)).toEqual([0, 0]);
    expect(computeVirtualizedRowRange(5000, 5200, 28, 10)).toBeNull();
    expect(computeVirtualizedRowRange(0, 100, 28, 0)).toBeNull();
  });

  it("replaces or merges selections based on additive flag", () => {
    expect(mergeMarqueeSelection(["/b", "/c"], ["/a"], false)).toEqual(["/b", "/c"]);
    expect(mergeMarqueeSelection(["/b", "/c"], ["/a", "/b"], true)).toEqual([
      "/a",
      "/b",
      "/c",
    ]);
  });
});
