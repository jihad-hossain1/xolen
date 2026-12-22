import { describe, expect, it } from "vitest";
import {
  applyWindowResize,
  clampWindowRect,
  DEFAULT_MIN_HEIGHT,
  DEFAULT_MIN_WIDTH,
  getDefaultWindowRect,
} from "./floatingWindow";

describe("floatingWindow geometry helpers", () => {
  it("computes a centered default rect inside the viewport", () => {
    const rect = getDefaultWindowRect(1440, 900);
    expect(rect.width).toBe(1152);
    expect(rect.height).toBe(774);
    expect(rect.x).toBe(144);
    expect(rect.y).toBe(63);
  });

  it("clamps window rect so title bar stays reachable and respects min size", () => {
    const clamped = clampWindowRect(
      { x: -5000, y: -100, width: 200, height: 150 },
      1280,
      800,
    );
    expect(clamped.width).toBe(DEFAULT_MIN_WIDTH);
    expect(clamped.height).toBe(DEFAULT_MIN_HEIGHT);
    expect(clamped.y).toBe(0);
    expect(clamped.x).toBeGreaterThanOrEqual(-(clamped.width - 120));
  });

  it("resizes accurately across edges and anchors opposite side when hitting min bounds", () => {
    const start = { x: 200, y: 150, width: 700, height: 500 };

    // Southeast grow
    const se = applyWindowResize(start, "se", 100, 80, 1440, 900);
    expect(se).toEqual({ x: 200, y: 150, width: 800, height: 580 });

    // West shrink past min width keeps right edge (200 + 700 = 900) anchored
    const wMin = applyWindowResize(start, "w", 500, 0, 1440, 900);
    expect(wMin.width).toBe(DEFAULT_MIN_WIDTH);
    expect(wMin.x + wMin.width).toBe(900);

    // North shrink past min height keeps bottom edge (150 + 500 = 650) anchored
    const nMin = applyWindowResize(start, "n", 0, 500, 1440, 900);
    expect(nMin.height).toBe(DEFAULT_MIN_HEIGHT);
    expect(nMin.y + nMin.height).toBe(650);

    // Northwest grow toward top-left
    const nw = applyWindowResize(start, "nw", -50, -40, 1440, 900);
    expect(nw).toEqual({ x: 150, y: 110, width: 750, height: 540 });
  });
});
