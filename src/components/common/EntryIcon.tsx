import React from "react";
import {
  Archive,
  File,
  FileAudio,
  FileCode2,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  FolderOpen,
  Link2,
} from "lucide-react";
import {
  classifyEntryIcon,
  normalizeIconStyle,
  type EntryIconCategory,
} from "../../lib/iconStyles";
import { useXolenStore } from "../../store/useXolenStore";
import type { IconStyleId } from "../../types/vfs";

export interface EntryIconProps {
  /** Direct category override (e.g. "folder", "code", "archive") */
  category?: EntryIconCategory;
  isDir?: boolean;
  isExpanded?: boolean;
  isArchive?: boolean;
  isSymlink?: boolean;
  name?: string;
  extension?: string | null;
  className?: string;
  /** Optional override (used by Settings preview cards) */
  styleOverride?: IconStyleId;
}

const OUTLINE_COLOR: Record<EntryIconCategory, string> = {
  folder: "text-amber-400",
  "folder-open": "text-amber-400",
  archive: "text-purple-400",
  symlink: "text-cyan-400",
  image: "text-emerald-400",
  video: "text-rose-400",
  audio: "text-pink-400",
  code: "text-sky-400",
  doc: "text-zinc-300",
  file: "text-zinc-400",
};

function renderOutline(cat: EntryIconCategory, sizeClass: string, mono = false) {
  const cls = `${sizeClass} shrink-0 ${
    mono
      ? cat === "folder" || cat === "folder-open"
        ? "text-zinc-200"
        : "text-zinc-400"
      : OUTLINE_COLOR[cat]
  }`;
  switch (cat) {
    case "folder":
      return <Folder className={cls} strokeWidth={mono ? 1.65 : 2} />;
    case "folder-open":
      return <FolderOpen className={cls} strokeWidth={mono ? 1.65 : 2} />;
    case "archive":
      return <Archive className={cls} strokeWidth={mono ? 1.65 : 2} />;
    case "symlink":
      return <Link2 className={cls} strokeWidth={mono ? 1.65 : 2} />;
    case "image":
      return <FileImage className={cls} strokeWidth={mono ? 1.65 : 2} />;
    case "video":
      return <FileVideo className={cls} strokeWidth={mono ? 1.65 : 2} />;
    case "audio":
      return <FileAudio className={cls} strokeWidth={mono ? 1.65 : 2} />;
    case "code":
      return <FileCode2 className={cls} strokeWidth={mono ? 1.65 : 2} />;
    case "doc":
      return <FileText className={cls} strokeWidth={mono ? 1.65 : 2} />;
    default:
      return <File className={cls} strokeWidth={mono ? 1.65 : 2} />;
  }
}

const SOLID_FILL: Record<EntryIconCategory, string> = {
  folder: "#f59e0b",
  "folder-open": "#fbbf24",
  archive: "#a855f7",
  symlink: "#06b6d4",
  image: "#10b981",
  video: "#f43f5e",
  audio: "#ec4899",
  code: "#38bdf8",
  doc: "#94a3b8",
  file: "#71717a",
};

function renderFilled(cat: EntryIconCategory, sizeClass: string) {
  const fill = SOLID_FILL[cat];
  if (cat === "folder") {
    return (
      <svg viewBox="0 0 24 24" className={`${sizeClass} shrink-0`} aria-hidden="true">
        <path
          d="M3 6.5A2.5 2.5 0 0 1 5.5 4h3.9a2 2 0 0 1 1.5.68l1.2 1.32H18.5A2.5 2.5 0 0 1 21 8.5v9A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5v-11Z"
          fill={fill}
        />
        <path d="M3 9h18v1.2H3z" fill="#000000" fillOpacity="0.16" />
      </svg>
    );
  }
  if (cat === "folder-open") {
    return (
      <svg viewBox="0 0 24 24" className={`${sizeClass} shrink-0`} aria-hidden="true">
        <path
          d="M3 6.5A2.5 2.5 0 0 1 5.5 4h3.9a2 2 0 0 1 1.5.68l1.2 1.32H18a2 2 0 0 1 2 2v1.5H5.8a2 2 0 0 0-1.9 1.37L3 14V6.5Z"
          fill="#d97706"
        />
        <path
          d="M3.2 18.2 5 11.4A1.8 1.8 0 0 1 6.75 10h13.5a1.5 1.5 0 0 1 1.45 1.88l-1.55 6.2A2.2 2.2 0 0 1 18.02 20H4.9a1.8 1.8 0 0 1-1.7-1.8Z"
          fill={fill}
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={`${sizeClass} shrink-0`} aria-hidden="true">
      <path
        d="M6 2h8l5 5v13a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z"
        fill={fill}
      />
      <path d="M14 2v5h5Z" fill="#000000" fillOpacity="0.25" />
      {renderCutoutGlyph(cat, "#09090b", 0.78)}
    </svg>
  );
}

const FLAT_PALETTE: Record<EntryIconCategory, { main: string; top: string; glyph: string }> = {
  folder: { main: "#3b82f6", top: "#2563eb", glyph: "#dbeafe" },
  "folder-open": { main: "#60a5fa", top: "#2563eb", glyph: "#eff6ff" },
  archive: { main: "#9333ea", top: "#7e22ce", glyph: "#f3e8ff" },
  symlink: { main: "#0891b2", top: "#0e7490", glyph: "#cffafe" },
  image: { main: "#059669", top: "#047857", glyph: "#d1fae5" },
  video: { main: "#e11d48", top: "#be123c", glyph: "#ffe4e6" },
  audio: { main: "#db2777", top: "#be185d", glyph: "#fce7f3" },
  code: { main: "#0284c7", top: "#0369a1", glyph: "#e0f2fe" },
  doc: { main: "#475569", top: "#334155", glyph: "#f1f5f9" },
  file: { main: "#52525b", top: "#3f3f46", glyph: "#e4e4e7" },
};

function renderFlat(cat: EntryIconCategory, sizeClass: string) {
  const pal = FLAT_PALETTE[cat];
  if (cat === "folder" || cat === "folder-open") {
    return (
      <svg viewBox="0 0 24 24" className={`${sizeClass} shrink-0`} aria-hidden="true">
        <path
          d="M2.5 6A2 2 0 0 1 4.5 4h4.7l1.8 2h8.5a2 2 0 0 1 2 2v2H2.5V6Z"
          fill={pal.top}
        />
        {cat === "folder-open" ? (
          <path
            d="M2 10.5A1.5 1.5 0 0 1 3.5 9h17a1.5 1.5 0 0 1 1.46 1.84l-1.5 7.5A2 2 0 0 1 18.5 20h-13a2 2 0 0 1-1.96-1.66l-1.5-7.5A1.5 1.5 0 0 1 2 10.5Z"
            fill={pal.main}
          />
        ) : (
          <rect x="2.5" y="7.5" width="19" height="12.5" rx="2" fill={pal.main} />
        )}
        <rect x="2.5" y="18.2" width="19" height="1.8" rx="0.9" fill="#000" fillOpacity="0.18" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className={`${sizeClass} shrink-0`} aria-hidden="true">
      <path
        d="M5 2h9l5 5v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z"
        fill={pal.main}
      />
      <path d="M14 2v5h5Z" fill={pal.top} />
      {renderCutoutGlyph(cat, pal.glyph, 0.95)}
    </svg>
  );
}

const MACOS_STRIPE: Record<EntryIconCategory, string> = {
  folder: "#38bdf8",
  "folder-open": "#38bdf8",
  archive: "#a855f7",
  symlink: "#06b6d4",
  image: "#10b981",
  video: "#f43f5e",
  audio: "#ec4899",
  code: "#2563eb",
  doc: "#64748b",
  file: "#94a3b8",
};

function renderMacos(cat: EntryIconCategory, sizeClass: string) {
  if (cat === "folder" || cat === "folder-open") {
    return (
      <svg viewBox="0 0 24 24" className={`${sizeClass} shrink-0`} aria-hidden="true">
        <path
          d="M2.5 6.2A2.2 2.2 0 0 1 4.7 4h4.1c.66 0 1.28.31 1.68.84L11.4 6h7.9a2.2 2.2 0 0 1 2.2 2.2v2.3h-19V6.2Z"
          fill="#2589d8"
        />
        {cat === "folder-open" ? (
          <path
            d="M2.1 10.6A1.6 1.6 0 0 1 3.7 9h16.6a1.6 1.6 0 0 1 1.56 1.95l-1.38 7.3A2.2 2.2 0 0 1 18.32 20H5.68a2.2 2.2 0 0 1-2.16-1.75l-1.38-7.3a1.6 1.6 0 0 1-.04-.35Z"
            fill="#60c2ff"
          />
        ) : (
          <rect x="2.5" y="7.5" width="19" height="12.5" rx="2.4" fill="#52b8fa" />
        )}
        <rect x="2.5" y="9.2" width="19" height="1" fill="#ffffff" fillOpacity="0.32" />
        <rect x="2.5" y="18.3" width="19" height="1.7" rx="0.85" fill="#1b6cb0" fillOpacity="0.38" />
      </svg>
    );
  }
  const stripe = MACOS_STRIPE[cat];
  return (
    <svg viewBox="0 0 24 24" className={`${sizeClass} shrink-0`} aria-hidden="true">
      <path
        d="M5.5 2h8.2L19 7.3V20a2 2 0 0 1-2 2H5.5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z"
        fill="#f1f5f9"
        stroke="#94a3b8"
        strokeWidth="0.9"
      />
      <path d="M13.7 2v5.3H19Z" fill="#cbd5e1" />
      <rect x="3.5" y="16.5" width="15.5" height="3.6" rx="0.8" fill={stripe} />
      {renderCutoutGlyph(cat, "#334155", 0.85, -1.8)}
    </svg>
  );
}

const NEON_COLOR: Record<EntryIconCategory, string> = {
  folder: "#fbbf24",
  "folder-open": "#fde047",
  archive: "#e879f9",
  symlink: "#22d3ee",
  image: "#34d399",
  video: "#fb7185",
  audio: "#f472b6",
  code: "#38bdf8",
  doc: "#a5b4fc",
  file: "#cbd5e1",
};

function renderNeon(cat: EntryIconCategory, sizeClass: string) {
  const stroke = NEON_COLOR[cat];
  const cls = `${sizeClass} shrink-0 drop-shadow-[0_0_3px_rgba(255,255,255,0.22)]`;
  if (cat === "folder" || cat === "folder-open") {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
        <path
          d="M2.5 6.5 4.5 4.5h4.8l1.9 2H20l1.5 1.5v10L19.5 20h-15l-2-2V6.5Z"
          fill={stroke}
          fillOpacity="0.14"
          stroke={stroke}
          strokeWidth="1.6"
          strokeLinejoin="miter"
        />
        {cat === "folder-open" && (
          <path d="M3 10.5h18" stroke={stroke} strokeWidth="1.4" strokeDasharray="2 2" />
        )}
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={cls} aria-hidden="true">
      <path
        d="M5 2.5h9l5 5v12.5l-1.5 1.5h-12L4 20V4l1-1.5Z"
        fill={stroke}
        fillOpacity="0.12"
        stroke={stroke}
        strokeWidth="1.55"
        strokeLinejoin="miter"
      />
      <path d="M14 2.5v5h5" stroke={stroke} strokeWidth="1.4" />
      {renderCutoutGlyph(cat, stroke, 0.95)}
    </svg>
  );
}

function renderCutoutGlyph(
  cat: EntryIconCategory,
  color: string,
  opacity: number,
  yOffset = 0,
) {
  return (
    <g transform={`translate(0 ${yOffset})`} fill="none" stroke={color} strokeOpacity={opacity} strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {cat === "code" && (
        <>
          <polyline points="9.5 12 7.5 14 9.5 16" />
          <polyline points="14.5 12 16.5 14 14.5 16" />
          <line x1="12.6" y1="11.2" x2="11.4" y2="16.8" />
        </>
      )}
      {cat === "image" && (
        <>
          <circle cx="9.2" cy="11.8" r="1.1" fill={color} fillOpacity={opacity} stroke="none" />
          <polyline points="7.5 16.2 10.5 13.2 12.6 15.2 14.4 13.4 16.5 16.2" />
        </>
      )}
      {cat === "archive" && (
        <>
          <rect x="10.2" y="10.5" width="3.6" height="6.2" rx="0.6" />
          <line x1="12" y1="10.5" x2="12" y2="16.7" strokeDasharray="1.3 1.3" />
        </>
      )}
      {cat === "video" && (
        <polygon points="10 11.2 15.2 14 10 16.8" fill={color} fillOpacity={opacity} stroke="none" />
      )}
      {cat === "audio" && (
        <>
          <path d="M10.5 16.2V11.4l4.5-1v4.8" />
          <circle cx="9.3" cy="16.2" r="1.2" fill={color} fillOpacity={opacity} stroke="none" />
          <circle cx="13.8" cy="15.2" r="1.2" fill={color} fillOpacity={opacity} stroke="none" />
        </>
      )}
      {cat === "symlink" && (
        <path d="M9 15.5 15 10.5m0 0h-3.8m3.8 0v3.8" />
      )}
      {(cat === "doc" || cat === "file") && (
        <>
          <line x1="8" y1="12" x2="15.5" y2="12" />
          <line x1="8" y1="15" x2="13.5" y2="15" />
        </>
      )}
    </g>
  );
}

export const EntryIcon: React.FC<EntryIconProps> = ({
  category,
  isDir,
  isExpanded,
  isArchive,
  isSymlink,
  name,
  extension,
  className = "h-4 w-4",
  styleOverride,
}) => {
  const configuredStyle = useXolenStore((s) => s.config.icon_style);
  const style = normalizeIconStyle(styleOverride ?? configuredStyle);
  const cat =
    category ??
    classifyEntryIcon({
      isDir,
      isExpanded,
      isArchive,
      isSymlink,
      name,
      extension,
    });

  switch (style) {
    case "filled":
      return renderFilled(cat, className);
    case "flat":
      return renderFlat(cat, className);
    case "macos":
      return renderMacos(cat, className);
    case "neon":
      return renderNeon(cat, className);
    case "minimal":
      return renderOutline(cat, className, true);
    case "outline":
    default:
      return renderOutline(cat, className, false);
  }
};
