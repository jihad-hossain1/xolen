import type { IconStyleId } from "../types/vfs";

export type EntryIconCategory =
  | "folder"
  | "folder-open"
  | "archive"
  | "symlink"
  | "image"
  | "video"
  | "audio"
  | "code"
  | "doc"
  | "file";

export interface IconStyleMeta {
  id: IconStyleId;
  name: string;
  description: string;
}

export const ICON_STYLE_OPTIONS: IconStyleMeta[] = [
  {
    id: "outline",
    name: "Classic Outline",
    description: "Crisp stroke icons with clean semantic accents",
  },
  {
    id: "filled",
    name: "Filled Solid",
    description: "Solid filled silhouettes with high-contrast cutouts",
  },
  {
    id: "flat",
    name: "Vibrant Flat",
    description: "Papirus-inspired two-tone colorful folders & file badges",
  },
  {
    id: "macos",
    name: "macOS Layered",
    description: "Layered blue folders & folded-corner document sheets",
  },
  {
    id: "neon",
    name: "Neon Cyber",
    description: "Sharp geometric cyber outlines with subtle glow",
  },
  {
    id: "minimal",
    name: "Minimal Monochrome",
    description: "Clean distraction-free monochrome technical icons",
  },
];

const VALID_ICON_STYLES = new Set<IconStyleId>(ICON_STYLE_OPTIONS.map((o) => o.id));

export function normalizeIconStyle(raw?: string | null): IconStyleId {
  if (raw && VALID_ICON_STYLES.has(raw as IconStyleId)) {
    return raw as IconStyleId;
  }
  return "outline";
}

const IMAGE_EXTS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "bmp",
  "ico",
  "tif",
  "tiff",
  "avif",
  "heic",
]);
const VIDEO_EXTS = new Set(["mp4", "mkv", "webm", "avi", "mov", "flv", "wmv", "m4v"]);
const AUDIO_EXTS = new Set(["mp3", "flac", "wav", "ogg", "opus", "aac", "m4a", "wma"]);
const ARCHIVE_EXTS = new Set([
  "zip",
  "tar",
  "gz",
  "tgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "zst",
  "deb",
  "rpm",
  "apk",
  "iso",
]);
const CODE_EXTS = new Set([
  "rs",
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "py",
  "go",
  "java",
  "kt",
  "c",
  "h",
  "cpp",
  "hpp",
  "cs",
  "rb",
  "php",
  "swift",
  "sh",
  "bash",
  "zsh",
  "fish",
  "html",
  "css",
  "scss",
  "json",
  "toml",
  "yaml",
  "yml",
  "xml",
  "sql",
  "dockerfile",
]);
const DOC_EXTS = new Set([
  "md",
  "markdown",
  "txt",
  "log",
  "pdf",
  "doc",
  "docx",
  "odt",
  "rtf",
  "csv",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
]);

export function extractExt(nameOrExt?: string | null): string {
  if (!nameOrExt) return "";
  const trimmed = nameOrExt.trim().toLowerCase();
  if (!trimmed.includes(".")) return trimmed;
  const idx = trimmed.lastIndexOf(".");
  if (idx <= 0 || idx === trimmed.length - 1) return "";
  return trimmed.slice(idx + 1);
}

export function classifyEntryIcon(opts: {
  isDir?: boolean;
  isExpanded?: boolean;
  isArchive?: boolean;
  isSymlink?: boolean;
  name?: string;
  extension?: string | null;
}): EntryIconCategory {
  if (opts.isDir) return opts.isExpanded ? "folder-open" : "folder";
  if (opts.isArchive) return "archive";
  if (opts.isSymlink) return "symlink";

  const ext = extractExt(opts.extension || opts.name);
  if (IMAGE_EXTS.has(ext)) return "image";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (AUDIO_EXTS.has(ext)) return "audio";
  if (ARCHIVE_EXTS.has(ext)) return "archive";
  if (CODE_EXTS.has(ext)) return "code";
  if (DOC_EXTS.has(ext)) return "doc";
  return "file";
}
