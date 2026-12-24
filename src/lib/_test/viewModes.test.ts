import { describe, expect, it } from "vitest";
import type { VfsEntry } from "../../types/vfs";
import {
  formatEntryDisplayName,
  getEntryGroupKey,
  getEntryTypeLabel,
  groupEntries,
  normalizeGroupBy,
  normalizeViewMode,
} from "../viewModes";

function makeEntry(overrides: Partial<VfsEntry>): VfsEntry {
  return {
    uri: "file:///tmp/test",
    path: "/tmp/test",
    name: "notes.md",
    kind: "file",
    size: 1024,
    modified_ms: Date.now(),
    is_hidden: false,
    is_readonly: false,
    is_symlink: false,
    symlink_target: null,
    permissions_octal: "0644",
    extension: "md",
    has_children_hint: false,
    ...overrides,
  };
}

describe("viewModes utilities", () => {
  it("normalizes unknown view/group values safely", () => {
    expect(normalizeViewMode("large_icons")).toBe("large_icons");
    expect(normalizeViewMode("invalid")).toBe("details");
    expect(normalizeGroupBy("size")).toBe("size");
    expect(normalizeGroupBy(undefined)).toBe("none");
  });

  it("hides file extensions only on files and keeps dotfiles intact", () => {
    expect(formatEntryDisplayName(makeEntry({ name: "report.pdf", extension: "pdf" }), false)).toBe("report");
    expect(formatEntryDisplayName(makeEntry({ name: "report.pdf", extension: "pdf" }), true)).toBe("report.pdf");
    expect(formatEntryDisplayName(makeEntry({ name: ".env", extension: null }), false)).toBe(".env");
    expect(formatEntryDisplayName(makeEntry({ name: "my.folder", kind: "directory" }), false)).toBe("my.folder");
  });

  it("labels entry types and groups entries by size and date", () => {
    const now = new Date(2026, 11, 20, 15, 0, 0).getTime();
    const folder = makeEntry({ name: "docs", kind: "directory", extension: null, size: 0 });
    const small = makeEntry({ name: "a.md", size: 50000, modified_ms: now - 1000 });
    const empty = makeEntry({ name: "empty.txt", extension: "txt", size: 0, modified_ms: now - 40 * 86400 * 1000 });

    expect(getEntryTypeLabel(folder)).toBe("File folder");
    expect(getEntryTypeLabel(small)).toBe("Markdown File");
    expect(getEntryGroupKey(small, "modified", now)).toBe("Today");
    expect(getEntryGroupKey(empty, "modified", now)).toBe("Older");

    const grouped = groupEntries([empty, small, folder], "size", now);
    expect(grouped.map((g) => g.key)).toEqual([
      "Folders",
      "Empty (0 B)",
      "Small (16 KB – 1 MB)",
    ]);
    const archive = makeEntry({ name: "backup.zip", kind: "archive", extension: "zip", size: 2048 });
    expect(getEntryGroupKey(archive, "type", now)).toBe("Files");
  });
});
