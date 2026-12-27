import { describe, expect, it } from "vitest";
import {
  computeDuplicateSavings,
  datePresetToBounds,
  filterAndSortHits,
  highlightSnippetParts,
  parseCsvList,
  sizeToBytes,
  upsertSearchHistory,
  upsertSearchPreset,
} from "../searchHelpers";
import type { SearchHit } from "../../types/vfs";

function makeHit(
  name: string,
  path: string,
  size: number,
  modified_ms: number,
  extra?: Partial<SearchHit>,
): SearchHit {
  return {
    entry: {
      uri: `file://${path}`,
      path,
      name,
      kind: "file",
      size,
      modified_ms,
      is_hidden: false,
      is_readonly: false,
      is_symlink: false,
      symlink_target: null,
      permissions_octal: null,
      extension: name.split(".").pop() ?? null,
      has_children_hint: false,
    },
    matched_line: null,
    ...extra,
  };
}

describe("searchHelpers", () => {
  it("converts sizes and parses CSV lists", () => {
    expect(sizeToBytes("", "MB")).toBeNull();
    expect(sizeToBytes("10", "KB")).toBe(10 * 1024);
    expect(sizeToBytes("2", "MB")).toBe(2 * 1024 * 1024);
    expect(sizeToBytes("-5", "B")).toBeNull();
    expect(parseCsvList(" rs, ts , , pdf ")).toEqual(["rs", "ts", "pdf"]);
  });

  it("computes date bounds for presets", () => {
    const now = new Date("2026-06-15T12:00:00Z").getTime();
    expect(datePresetToBounds("any", "", "", now)).toEqual({
      min_modified_ms: null,
      max_modified_ms: null,
    });
    expect(datePresetToBounds("7d", "", "", now).min_modified_ms).toBe(now - 7 * 86_400_000);
    expect(datePresetToBounds("30d", "", "", now).min_modified_ms).toBe(now - 30 * 86_400_000);
  });

  it("filters, sorts, and computes duplicate savings", () => {
    const hits = [
      makeHit("b.txt", "/d/b.txt", 100, 200, { duplicate_group: "dup-1" }),
      makeHit("a.txt", "/d/a.txt", 100, 100, { duplicate_group: "dup-1" }),
      makeHit("big.bin", "/d/big.bin", 5000, 300),
    ];

    expect(filterAndSortHits(hits, "", "name", "asc").map((h) => h.entry.name)).toEqual([
      "a.txt",
      "b.txt",
      "big.bin",
    ]);
    expect(filterAndSortHits(hits, "", "size", "desc")[0].entry.name).toBe("big.bin");
    expect(filterAndSortHits(hits, "dup-1", "name", "asc")).toHaveLength(2);
    expect(computeDuplicateSavings(hits)).toEqual({ groupCount: 1, reclaimableBytes: 100 });
  });

  it("highlights snippets safely for literal and regex queries", () => {
    const parts = highlightSnippetParts("hello XOLEN world", "xolen", false, false);
    expect(parts).toEqual([
      { text: "hello ", match: false },
      { text: "XOLEN", match: true },
      { text: " world", match: false },
    ]);

    const badRegex = highlightSnippetParts("abc", "[invalid", true, false);
    expect(badRegex).toEqual([{ text: "abc", match: false }]);
  });

  it("dedupes and caps search history and presets", () => {
    let hist = upsertSearchHistory(
      [],
      {
        name_pattern: "*.rs",
        content_query: "",
        use_regex: false,
        content_regex: false,
        case_sensitive: false,
        mode: "files",
        extensions: [],
        exclude_patterns: [],
      },
      10,
      2,
    );
    hist = upsertSearchHistory(
      hist,
      {
        name_pattern: "*.ts",
        content_query: "",
        use_regex: false,
        content_regex: false,
        case_sensitive: false,
        mode: "files",
        extensions: [],
        exclude_patterns: [],
      },
      20,
      2,
    );
    hist = upsertSearchHistory(
      hist,
      {
        name_pattern: "*.rs",
        content_query: "",
        use_regex: false,
        content_regex: false,
        case_sensitive: false,
        mode: "files",
        extensions: [],
        exclude_patterns: [],
      },
      30,
      2,
    );
    expect(hist).toHaveLength(2);
    expect(hist[0].name_pattern).toBe("*.rs");

    let presets = upsertSearchPreset([], { id: "1", name: "Videos" }, 2);
    presets = upsertSearchPreset(presets, { id: "2", name: "Docs" }, 2);
    presets = upsertSearchPreset(presets, { id: "3", name: "Code" }, 2);
    expect(presets).toHaveLength(2);
    expect(presets.map((p) => p.name)).toEqual(["Code", "Docs"]);
  });
});
