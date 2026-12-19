import { create } from "zustand";
import type { VfsEntry, ViewerKind } from "../types/vfs";

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "ogg", "flac", "m4a", "aac", "opus"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "mkv", "mov", "ogv", "m4v"]);
const SQLITE_EXTS = new Set(["db", "sqlite", "sqlite3", "db3"]);
const MARKDOWN_EXTS = new Set(["md", "markdown", "mdx"]);
const TEXT_EXTS = new Set([
  "txt", "json", "toml", "yaml", "yml", "xml", "html", "htm", "css",
  "js", "jsx", "ts", "tsx", "rs", "py", "sh", "bash", "zsh", "c", "h", "cpp", "hpp",
  "go", "java", "kt", "rb", "php", "sql", "ini", "conf", "cfg", "env", "log", "csv",
  "gitignore", "dockerfile", "makefile", "srt", "vtt", "desktop",
]);

export function detectViewerKind(entry: VfsEntry): ViewerKind | null {
  if (entry.kind === "directory" || entry.kind === "archive") return null;
  const ext = (entry.extension ?? "").toLowerCase();
  if (IMAGE_EXTS.has(ext)) return "image";
  if (AUDIO_EXTS.has(ext)) return "audio";
  if (VIDEO_EXTS.has(ext)) return "video";
  if (ext === "pdf") return "pdf";
  if (SQLITE_EXTS.has(ext)) return "sqlite";
  if (MARKDOWN_EXTS.has(ext)) return "markdown";
  if (TEXT_EXTS.has(ext)) return "text";
  return null;
}

export interface ActiveViewer {
  entry: VfsEntry;
  kind: ViewerKind;
  siblings: VfsEntry[];
}

export interface AudioQueueState {
  tracks: VfsEntry[];
  currentIndex: number;
}

interface ViewerStore {
  activeViewer: ActiveViewer | null;
  audioQueue: AudioQueueState | null;

  openViewer: (entry: VfsEntry, kind: ViewerKind, siblings?: VfsEntry[]) => void;
  setViewerKind: (kind: ViewerKind) => void;
  setViewerEntry: (entry: VfsEntry) => void;
  closeViewer: () => void;

  playAudioTrack: (entry: VfsEntry, folderEntries: VfsEntry[]) => void;
  setAudioIndex: (index: number) => void;
  closeAudioPlayer: () => void;
}

export const useViewerStore = create<ViewerStore>((set) => ({
  activeViewer: null,
  audioQueue: null,

  openViewer: (entry, kind, siblings = []) =>
    set({ activeViewer: { entry, kind, siblings } }),

  setViewerKind: (kind) =>
    set((s) =>
      s.activeViewer ? { activeViewer: { ...s.activeViewer, kind } } : s,
    ),

  setViewerEntry: (entry) =>
    set((s) =>
      s.activeViewer ? { activeViewer: { ...s.activeViewer, entry } } : s,
    ),

  closeViewer: () => set({ activeViewer: null }),

  playAudioTrack: (entry, folderEntries) => {
    const audioFiles = folderEntries.filter((e) =>
      AUDIO_EXTS.has((e.extension ?? "").toLowerCase()),
    );
    const tracks = audioFiles.length > 0 ? audioFiles : [entry];
    const idx = Math.max(
      0,
      tracks.findIndex((t) => t.path === entry.path),
    );
    set({ audioQueue: { tracks, currentIndex: idx } });
  },

  setAudioIndex: (index) =>
    set((s) => {
      if (!s.audioQueue) return s;
      const clamped = (index + s.audioQueue.tracks.length) % s.audioQueue.tracks.length;
      return { audioQueue: { ...s.audioQueue, currentIndex: clamped } };
    }),

  closeAudioPlayer: () => set({ audioQueue: null }),
}));
