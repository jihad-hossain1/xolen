import type {
  SearchFilterPreset,
  SearchHit,
  SearchHistoryEntry,
  SearchMode,
} from "../types/vfs";

export const MAX_SEARCH_HISTORY = 20;
export const MAX_SEARCH_PRESETS = 20;

export type SizeUnit = "B" | "KB" | "MB" | "GB";
export type SearchSortField = "name" | "size" | "modified" | "path";
export type SearchSortDir = "asc" | "desc";
export type DatePreset = "any" | "today" | "7d" | "30d" | "custom";

export const EXTENSION_CATEGORIES: Array<{ label: string; exts: string[] }> = [
  { label: "Images", exts: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico", "heic"] },
  { label: "Videos", exts: ["mp4", "mkv", "webm", "avi", "mov", "wmv", "flv"] },
  { label: "Audio", exts: ["mp3", "flac", "wav", "ogg", "m4a", "aac", "opus"] },
  {
    label: "Code",
    exts: ["rs", "ts", "tsx", "js", "jsx", "py", "go", "java", "c", "cpp", "h", "sh", "toml", "json", "yaml", "yml"],
  },
  { label: "Docs", exts: ["pdf", "doc", "docx", "txt", "md", "csv", "xlsx", "pptx", "odt"] },
  { label: "Archives", exts: ["zip", "tar", "gz", "tgz", "7z", "rar", "bz2", "xz"] },
];

export const DEFAULT_EXCLUDE_PRESET = ["node_modules", "target", ".git", "dist", "build"];

export function sizeToBytes(value: string, unit: SizeUnit): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return null;
  const mult =
    unit === "GB"
      ? 1024 ** 3
      : unit === "MB"
        ? 1024 ** 2
        : unit === "KB"
          ? 1024
          : 1;
  return Math.floor(num * mult);
}

export function parseCsvList(raw: string): string[] {
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function datePresetToBounds(
  preset: DatePreset,
  customFrom: string,
  customTo: string,
  nowMs = Date.now(),
): { min_modified_ms: number | null; max_modified_ms: number | null } {
  if (preset === "any") {
    return { min_modified_ms: null, max_modified_ms: null };
  }
  if (preset === "today") {
    const d = new Date(nowMs);
    d.setHours(0, 0, 0, 0);
    return { min_modified_ms: d.getTime(), max_modified_ms: null };
  }
  if (preset === "7d") {
    return { min_modified_ms: nowMs - 7 * 86_400_000, max_modified_ms: null };
  }
  if (preset === "30d") {
    return { min_modified_ms: nowMs - 30 * 86_400_000, max_modified_ms: null };
  }
  const fromMs = customFrom ? new Date(`${customFrom}T00:00:00`).getTime() : NaN;
  const toMs = customTo ? new Date(`${customTo}T23:59:59.999`).getTime() : NaN;
  return {
    min_modified_ms: Number.isFinite(fromMs) ? fromMs : null,
    max_modified_ms: Number.isFinite(toMs) ? toMs : null,
  };
}

export function filterAndSortHits(
  hits: SearchHit[],
  quickFilter: string,
  sortField: SearchSortField,
  sortDir: SearchSortDir,
): SearchHit[] {
  const q = quickFilter.trim().toLowerCase();
  const filtered = q
    ? hits.filter(
        (h) =>
          h.entry.name.toLowerCase().includes(q) ||
          h.entry.path.toLowerCase().includes(q) ||
          (h.matched_line?.toLowerCase().includes(q) ?? false) ||
          (h.duplicate_group?.toLowerCase().includes(q) ?? false),
      )
    : hits.slice();

  const dir = sortDir === "asc" ? 1 : -1;
  filtered.sort((a, b) => {
    if (sortField === "size") return (a.entry.size - b.entry.size) * dir;
    if (sortField === "modified") {
      return ((a.entry.modified_ms ?? 0) - (b.entry.modified_ms ?? 0)) * dir;
    }
    if (sortField === "path") return a.entry.path.localeCompare(b.entry.path) * dir;
    return a.entry.name.toLowerCase().localeCompare(b.entry.name.toLowerCase()) * dir;
  });
  return filtered;
}

export function computeDuplicateSavings(hits: SearchHit[]): {
  groupCount: number;
  reclaimableBytes: number;
} {
  const groups = new Map<string, number[]>();
  for (const h of hits) {
    if (!h.duplicate_group) continue;
    const arr = groups.get(h.duplicate_group) ?? [];
    arr.push(h.entry.size);
    groups.set(h.duplicate_group, arr);
  }
  let reclaimableBytes = 0;
  for (const sizes of groups.values()) {
    if (sizes.length > 1) {
      reclaimableBytes += sizes[0] * (sizes.length - 1);
    }
  }
  return { groupCount: groups.size, reclaimableBytes };
}

export function upsertSearchHistory(
  history: SearchHistoryEntry[],
  item: {
    name_pattern: string;
    content_query: string;
    use_regex: boolean;
    content_regex: boolean;
    case_sensitive: boolean;
    mode: SearchMode;
    extensions: string[];
    exclude_patterns: string[];
  },
  nowSecs = Math.floor(Date.now() / 1000),
  cap = MAX_SEARCH_HISTORY,
): SearchHistoryEntry[] {
  const labelParts: string[] = [];
  if (item.mode === "duplicates") labelParts.push("[Duplicates]");
  else if (item.mode === "empty") labelParts.push("[Empty]");
  if (item.name_pattern.trim()) labelParts.push(item.name_pattern.trim());
  if (item.content_query.trim()) labelParts.push(`text:"${item.content_query.trim()}"`);
  if (item.extensions.length > 0) labelParts.push(`.${item.extensions.join(", .")}`);
  const label = labelParts.join(" · ") || (item.mode === "files" ? "All files" : item.mode);

  const key = `${item.mode}|${item.name_pattern}|${item.content_query}|${item.extensions.join(",")}`.toLowerCase();
  const rest = history.filter((h) => {
    const hKey = `${h.mode ?? "files"}|${h.name_pattern}|${h.content_query ?? ""}|${(h.extensions ?? []).join(",")}`.toLowerCase();
    return hKey !== key;
  });
  return [
    {
      id: `sh-${nowSecs}-${Math.random().toString(36).slice(2, 6)}`,
      label,
      ...item,
      last_used_secs: nowSecs,
    },
    ...rest,
  ].slice(0, cap);
}

export function upsertSearchPreset(
  presets: SearchFilterPreset[],
  preset: SearchFilterPreset,
  cap = MAX_SEARCH_PRESETS,
): SearchFilterPreset[] {
  const cleanName = preset.name.trim();
  if (!cleanName) return presets.slice(0, cap);
  const rest = presets.filter(
    (p) => p.id !== preset.id && p.name.toLowerCase() !== cleanName.toLowerCase(),
  );
  return [{ ...preset, name: cleanName }, ...rest].slice(0, cap);
}

export function highlightSnippetParts(
  snippet: string,
  query: string,
  useRegex: boolean,
  caseSensitive: boolean,
): Array<{ text: string; match: boolean }> {
  const trimmed = query.trim();
  if (!trimmed || !snippet) return [{ text: snippet, match: false }];

  try {
    const flags = caseSensitive ? "g" : "gi";
    const source = useRegex
      ? trimmed
      : trimmed.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(source, flags);
    const parts: Array<{ text: string; match: boolean }> = [];
    let lastIndex = 0;
    let guard = 0;
    for (const m of snippet.matchAll(re)) {
      if (guard++ > 40) break;
      const idx = m.index ?? -1;
      if (idx < 0 || m[0].length === 0) continue;
      if (idx > lastIndex) {
        parts.push({ text: snippet.slice(lastIndex, idx), match: false });
      }
      parts.push({ text: m[0], match: true });
      lastIndex = idx + m[0].length;
    }
    if (lastIndex < snippet.length) {
      parts.push({ text: snippet.slice(lastIndex), match: false });
    }
    return parts.length > 0 ? parts : [{ text: snippet, match: false }];
  } catch {
    return [{ text: snippet, match: false }];
  }
}
