import { describe, expect, it } from "vitest";
import { classifyEntryIcon, ICON_STYLE_OPTIONS, normalizeIconStyle } from "../iconStyles";

describe("iconStyles utilities", () => {
  it("normalizes icon styles and falls back to outline", () => {
    expect(normalizeIconStyle(undefined)).toBe("outline");
    expect(normalizeIconStyle(null)).toBe("outline");
    expect(normalizeIconStyle("invalid")).toBe("outline");
    expect(normalizeIconStyle("filled")).toBe("filled");
    expect(normalizeIconStyle("flat")).toBe("flat");
    expect(normalizeIconStyle("macos")).toBe("macos");
    expect(normalizeIconStyle("neon")).toBe("neon");
    expect(normalizeIconStyle("minimal")).toBe("minimal");
  });

  it("exposes all 6 curated icon packs", () => {
    expect(ICON_STYLE_OPTIONS.map((o) => o.id)).toEqual([
      "outline",
      "filled",
      "flat",
      "macos",
      "neon",
      "minimal",
    ]);
  });

  it("classifies directories, archives, symlinks, and file categories accurately", () => {
    expect(classifyEntryIcon({ isDir: true, isExpanded: false })).toBe("folder");
    expect(classifyEntryIcon({ isDir: true, isExpanded: true })).toBe("folder-open");
    expect(classifyEntryIcon({ isArchive: true })).toBe("archive");
    expect(classifyEntryIcon({ isSymlink: true })).toBe("symlink");
    expect(classifyEntryIcon({ name: "photo.webp" })).toBe("image");
    expect(classifyEntryIcon({ name: "clip.mp4" })).toBe("video");
    expect(classifyEntryIcon({ name: "track.flac" })).toBe("audio");
    expect(classifyEntryIcon({ name: "main.rs" })).toBe("code");
    expect(classifyEntryIcon({ name: "notes.md" })).toBe("doc");
    expect(classifyEntryIcon({ name: "backup.tar.gz" })).toBe("archive");
    expect(classifyEntryIcon({ name: "unknown.xyz" })).toBe("file");
  });
});
