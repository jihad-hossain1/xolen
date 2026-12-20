import type { GroupByMode, VfsEntry, ViewModeStyle } from "../types/vfs";

export interface ViewModeOption {
  id: ViewModeStyle;
  label: string;
}

export interface GroupByOption {
  id: GroupByMode;
  label: string;
}

export const VIEW_MODE_OPTIONS: ViewModeOption[] = [
  { id: "extra_large_icons", label: "Extra large icons" },
  { id: "large_icons", label: "Large icons" },
  { id: "medium_icons", label: "Medium icons" },
  { id: "small_icons", label: "Small icons" },
  { id: "list", label: "List" },
  { id: "details", label: "Details" },
  { id: "tiles", label: "Tiles" },
  { id: "content", label: "Content" },
];

export const GROUP_BY_OPTIONS: GroupByOption[] = [
  { id: "none", label: "None" },
  { id: "name", label: "Name" },
  { id: "modified", label: "Date modified" },
  { id: "type", label: "Type" },
  { id: "size", label: "Size" },
];

export function normalizeViewMode(raw?: string): ViewModeStyle {
  return VIEW_MODE_OPTIONS.some((o) => o.id === raw)
    ? (raw as ViewModeStyle)
    : "details";
}

export function normalizeGroupBy(raw?: string): GroupByMode {
  return GROUP_BY_OPTIONS.some((o) => o.id === raw)
    ? (raw as GroupByMode)
    : "none";
}

export function formatEntryDisplayName(entry: VfsEntry, showExtensions: boolean): string {
  if (showExtensions || entry.kind === "directory") return entry.name;
  const dotIdx = entry.name.lastIndexOf(".");
  if (dotIdx <= 0) return entry.name;
  return entry.name.slice(0, dotIdx);
}

export function getEntryTypeLabel(entry: VfsEntry): string {
  if (entry.kind === "directory") return "File folder";
  if (entry.kind === "archive") {
    const ext = entry.extension?.toUpperCase();
    return ext ? `${ext} Archive` : "Archive";
  }
  if (entry.kind === "symlink") return "Symbolic link";
  const ext = (entry.extension ?? "").toLowerCase();
  if (!ext) return "File";
  const known: Record<string, string> = {
    md: "Markdown File",
    markdown: "Markdown File",
    txt: "Text Document",
    json: "JSON File",
    toml: "TOML File",
    yaml: "YAML File",
    yml: "YAML File",
    ts: "TypeScript File",
    tsx: "TSX Source File",
    js: "JavaScript File",
    jsx: "JSX Source File",
    rs: "Rust Source File",
    py: "Python File",
    sh: "Shell Script",
    ps1: "PowerShell Script",
    html: "HTML Document",
    css: "CSS Stylesheet",
    pdf: "PDF Document",
    png: "PNG Image",
    jpg: "JPEG Image",
    jpeg: "JPEG Image",
    gif: "GIF Image",
    webp: "WebP Image",
    svg: "SVG Image",
    mp4: "MP4 Video",
    mkv: "MKV Video",
    mp3: "MP3 Audio",
    flac: "FLAC Audio",
    wav: "WAV Audio",
    db: "SQLite Database",
    sqlite: "SQLite Database",
    sqlite3: "SQLite Database",
  };
  return known[ext] ?? `${ext.toUpperCase()} File`;
}

export interface EntryGroup {
  key: string;
  entries: VfsEntry[];
}

export function getEntryGroupKey(
  entry: VfsEntry,
  groupBy: GroupByMode,
  nowMs = Date.now(),
): string {
  if (groupBy === "none") return "";

  if (groupBy === "name") {
    const ch = entry.name.trim().charAt(0).toUpperCase();
    if (!ch) return "Other";
    if (/[A-Z]/.test(ch)) return ch;
    if (/[0-9]/.test(ch)) return "0–9";
    return "Symbols";
  }

  if (groupBy === "type") {
    if (entry.kind === "archive") return "Files";
    return getEntryTypeLabel(entry);
  }

  if (groupBy === "size") {
    if (entry.kind === "directory") return "Folders";
    const s = entry.size;
    if (s === 0) return "Empty (0 B)";
    if (s < 16 * 1024) return "Tiny (1 B – 16 KB)";
    if (s < 1024 * 1024) return "Small (16 KB – 1 MB)";
    if (s < 100 * 1024 * 1024) return "Medium (1 MB – 100 MB)";
    if (s < 1024 * 1024 * 1024) return "Large (100 MB – 1 GB)";
    return "Huge (> 1 GB)";
  }

  // modified
  if (!entry.modified_ms) return "Unknown date";
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const dayMs = 24 * 60 * 60 * 1000;
  if (entry.modified_ms >= startOfToday) return "Today";
  if (entry.modified_ms >= startOfToday - dayMs) return "Yesterday";
  if (entry.modified_ms >= startOfToday - 7 * dayMs) return "Earlier this week";
  if (entry.modified_ms >= startOfToday - 30 * dayMs) return "Earlier this month";
  return "Older";
}

const SIZE_GROUP_ORDER = [
  "Folders",
  "Empty (0 B)",
  "Tiny (1 B – 16 KB)",
  "Small (16 KB – 1 MB)",
  "Medium (1 MB – 100 MB)",
  "Large (100 MB – 1 GB)",
  "Huge (> 1 GB)",
];

const DATE_GROUP_ORDER = [
  "Today",
  "Yesterday",
  "Earlier this week",
  "Earlier this month",
  "Older",
  "Unknown date",
];

export function groupEntries(
  entries: VfsEntry[],
  groupBy: GroupByMode,
  nowMs = Date.now(),
): EntryGroup[] {
  if (groupBy === "none") return [{ key: "", entries }];
  const map = new Map<string, VfsEntry[]>();
  for (const entry of entries) {
    const key = getEntryGroupKey(entry, groupBy, nowMs);
    const list = map.get(key) ?? [];
    list.push(entry);
    map.set(key, list);
  }
  const keys = Array.from(map.keys());
  if (groupBy === "size") {
    keys.sort((a, b) => SIZE_GROUP_ORDER.indexOf(a) - SIZE_GROUP_ORDER.indexOf(b));
  } else if (groupBy === "modified") {
    keys.sort((a, b) => DATE_GROUP_ORDER.indexOf(a) - DATE_GROUP_ORDER.indexOf(b));
  } else if (groupBy === "type") {
    keys.sort((a, b) => {
      if (a === "File folder" && b !== "File folder") return -1;
      if (b === "File folder" && a !== "File folder") return 1;
      return a.localeCompare(b);
    });
  } else {
    keys.sort((a, b) => a.localeCompare(b));
  }
  return keys.map((key) => ({ key, entries: map.get(key)! }));
}
