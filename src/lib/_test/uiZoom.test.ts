import { describe, expect, it } from "vitest";
import {
  DEFAULT_UI_ZOOM,
  MAX_UI_ZOOM,
  MIN_UI_ZOOM,
  classifyZoomKeyEvent,
  clampUiZoom,
  createWheelStepAccumulator,
  formatUiZoom,
  isDesktopZoomSupported,
  stepUiZoom,
  uiZoomToFactor,
} from "../uiZoom";

describe("uiZoom helpers", () => {
  it("clamps zoom values safely between 50% and 200%", () => {
    expect(clampUiZoom(undefined)).toBe(DEFAULT_UI_ZOOM);
    expect(clampUiZoom(null)).toBe(DEFAULT_UI_ZOOM);
    expect(clampUiZoom(Number.NaN)).toBe(DEFAULT_UI_ZOOM);
    expect(clampUiZoom(10)).toBe(MIN_UI_ZOOM);
    expect(clampUiZoom(350)).toBe(MAX_UI_ZOOM);
    expect(clampUiZoom(119.6)).toBe(120);
  });

  it("steps zoom in 10% linear increments and respects bounds", () => {
    expect(stepUiZoom(100, 1)).toBe(110);
    expect(stepUiZoom(100, -1)).toBe(90);
    expect(stepUiZoom(200, 1)).toBe(200);
    expect(stepUiZoom(50, -1)).toBe(50);
  });

  it("converts and formats zoom percentages", () => {
    expect(uiZoomToFactor(100)).toBe(1);
    expect(uiZoomToFactor(150)).toBe(1.5);
    expect(uiZoomToFactor(10)).toBe(0.5);
    expect(formatUiZoom(120)).toBe("120%");
    expect(formatUiZoom(999)).toBe("200%");
  });

  it("classifies Ctrl/Cmd zoom keyboard shortcuts and ignores AltGr combos", () => {
    expect(classifyZoomKeyEvent({ ctrlKey: true, metaKey: false, altKey: false, key: "=" })).toBe(
      "in",
    );
    expect(classifyZoomKeyEvent({ ctrlKey: true, metaKey: false, altKey: false, key: "+" })).toBe(
      "in",
    );
    expect(
      classifyZoomKeyEvent({
        ctrlKey: false,
        metaKey: true,
        altKey: false,
        key: "Add",
        code: "NumpadAdd",
      }),
    ).toBe("in");
    expect(classifyZoomKeyEvent({ ctrlKey: true, metaKey: false, altKey: false, key: "-" })).toBe(
      "out",
    );
    expect(
      classifyZoomKeyEvent({
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        key: "Subtract",
        code: "NumpadSubtract",
      }),
    ).toBe("out");
    expect(classifyZoomKeyEvent({ ctrlKey: true, metaKey: false, altKey: false, key: "0" })).toBe(
      "reset",
    );
    expect(
      classifyZoomKeyEvent({
        ctrlKey: true,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        key: "Insert",
        code: "Numpad0",
      }),
    ).toBe("reset");
    // Ignore AltGr (ctrl+alt) and unmodified keys
    expect(classifyZoomKeyEvent({ ctrlKey: true, metaKey: false, altKey: true, key: "+" })).toBe(
      null,
    );
    expect(classifyZoomKeyEvent({ ctrlKey: false, metaKey: false, altKey: false, key: "-" })).toBe(
      null,
    );
  });

  it("only enables native webview zoom on desktop platforms", () => {
    expect(isDesktopZoomSupported("linux")).toBe(true);
    expect(isDesktopZoomSupported("windows")).toBe(true);
    expect(isDesktopZoomSupported("macos")).toBe(true);
    expect(isDesktopZoomSupported("android")).toBe(false);
    expect(isDesktopZoomSupported("ios")).toBe(false);
  });

  it("normalizes discrete wheel notches and fractional trackpad pinch deltas", () => {
    const consume = createWheelStepAccumulator(40, 200);
    // Large discrete mouse wheel notch triggers immediately
    expect(consume({ deltaY: -100, deltaMode: 0 }, 100)).toBe(1);
    expect(consume({ deltaY: 120, deltaMode: 0 }, 200)).toBe(-1);
    // Non-pixel deltaMode triggers immediately
    expect(consume({ deltaY: -1, deltaMode: 1 }, 300)).toBe(1);
    // Small trackpad pinch deltas accumulate until threshold is reached
    expect(consume({ deltaY: -15, deltaMode: 0 }, 400)).toBe(0);
    expect(consume({ deltaY: -15, deltaMode: 0 }, 430)).toBe(0);
    expect(consume({ deltaY: -15, deltaMode: 0 }, 460)).toBe(1);
    // Direction flip resets accumulator
    expect(consume({ deltaY: -20, deltaMode: 0 }, 500)).toBe(0);
    expect(consume({ deltaY: 20, deltaMode: 0 }, 520)).toBe(0);
    expect(consume({ deltaY: 25, deltaMode: 0 }, 540)).toBe(-1);
  });
});
