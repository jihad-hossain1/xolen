import { describe, expect, it } from "vitest";
import {
  clampTooltipPosition,
  getThumbnailCacheKey,
  isPreviewableImage,
  isRasterPreviewImage,
  isSvgImage,
} from "../imagePreview";

describe("imagePreview helpers", () => {
  it("detects raster, svg, and non-image entries accurately", () => {
    const base = { kind: "file" as const, uri: "file:///tmp/a" };
    expect(isPreviewableImage({ ...base, name: "photo.png", extension: "png" })).toBe(true);
    expect(isRasterPreviewImage({ ...base, name: "icon.ico", extension: "ico" })).toBe(true);
    expect(isRasterPreviewImage({ ...base, name: "scan.tiff", extension: "tiff" })).toBe(true);
    expect(isSvgImage({ ...base, name: "logo.svg", extension: "svg" })).toBe(true);
    expect(isRasterPreviewImage({ ...base, name: "logo.svg", extension: "svg" })).toBe(false);
    expect(isPreviewableImage({ ...base, name: "notes.txt", extension: "txt" })).toBe(false);
    expect(isPreviewableImage({ kind: "directory", uri: "file:///tmp/d", name: "pics.png", extension: "png" })).toBe(false);
  });

  it("excludes archive URIs from local previewing", () => {
    expect(
      isPreviewableImage({
        kind: "file",
        uri: "archive:///tmp/a.zip!/photo.png",
        name: "photo.png",
        extension: "png",
      }),
    ).toBe(false);
  });

  it("builds stable thumbnail cache keys and clamps tooltip inside viewport", () => {
    expect(getThumbnailCacheKey("/a/b.png", 1024, 999, 160)).toBe("/a/b.png|1024|999|160");

    const normal = clampTooltipPosition(100, 100, 260, 130, 1280, 720);
    expect(normal).toEqual({ left: 114, top: 114 });

    const edge = clampTooltipPosition(1200, 680, 260, 130, 1280, 720);
    expect(edge.left).toBeLessThan(1200);
    expect(edge.top).toBeLessThan(680);
  });
});
