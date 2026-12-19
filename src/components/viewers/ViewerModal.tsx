import React, { useEffect } from "react";
import { Binary, BookOpen, ExternalLink, FileText, X } from "lucide-react";
import { useViewerStore } from "../../store/useViewerStore";
import { ipc } from "../../lib/ipc";
import { ImageViewer } from "./ImageViewer";
import { TextEditor } from "./TextEditor";
import { MarkdownViewer } from "./MarkdownViewer";
import { HexViewer } from "./HexViewer";
import { SqliteViewer } from "./SqliteViewer";
import { PdfViewer } from "./PdfViewer";
import { VideoPlayer } from "./VideoPlayer";

export const ViewerModal: React.FC = () => {
  const activeViewer = useViewerStore((s) => s.activeViewer);
  const setViewerKind = useViewerStore((s) => s.setViewerKind);
  const setViewerEntry = useViewerStore((s) => s.setViewerEntry);
  const closeViewer = useViewerStore((s) => s.closeViewer);

  useEffect(() => {
    if (!activeViewer) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeViewer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeViewer, closeViewer]);

  if (!activeViewer) return null;

  const { entry, kind, siblings } = activeViewer;
  const isMarkdownExt = ["md", "markdown", "mdx"].includes((entry.extension ?? "").toLowerCase());

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex h-[88vh] w-[92vw] max-w-6xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        {/* Viewer Header */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2 text-xs">
          <div className="flex items-center gap-2 truncate">
            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
              {kind}
            </span>
            <span className="truncate font-semibold text-zinc-100">{entry.name}</span>
            <span className="hidden truncate font-mono text-[11px] text-zinc-500 md:inline">
              {entry.path}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {(isMarkdownExt || kind === "markdown") && (
              <button
                type="button"
                onClick={() => setViewerKind("markdown")}
                className={`flex items-center gap-1 rounded border px-2 py-1 ${
                  kind === "markdown"
                    ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                    : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                }`}
                title="Markdown Preview"
              >
                <BookOpen className="h-3.5 w-3.5" />
                Markdown
              </button>
            )}

            <button
              type="button"
              onClick={() => setViewerKind("text")}
              className={`flex items-center gap-1 rounded border px-2 py-1 ${
                kind === "text"
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                  : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
              }`}
              title="View as Text"
            >
              <FileText className="h-3.5 w-3.5" />
              Text
            </button>

            <button
              type="button"
              onClick={() => setViewerKind("hex")}
              className={`flex items-center gap-1 rounded border px-2 py-1 ${
                kind === "hex"
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                  : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
              }`}
              title="View as Hex"
            >
              <Binary className="h-3.5 w-3.5" />
              Hex
            </button>

            {!entry.uri.startsWith("archive://") && (
              <button
                type="button"
                onClick={() => void ipc.openSystem(entry.path)}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-300 hover:bg-zinc-700"
                title="Open with System App"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                System
              </button>
            )}

            <button
              type="button"
              onClick={closeViewer}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Close (Esc)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Viewer Body */}
        <div className="min-h-0 flex-1 overflow-hidden">
          {kind === "image" && (
            <ImageViewer
              entry={entry}
              siblings={siblings}
              onSelectEntry={setViewerEntry}
            />
          )}
          {kind === "text" && <TextEditor entry={entry} />}
          {kind === "markdown" && (
            <MarkdownViewer entry={entry} onSelectEntry={setViewerEntry} />
          )}
          {kind === "hex" && <HexViewer entry={entry} />}
          {kind === "sqlite" && <SqliteViewer entry={entry} />}
          {kind === "pdf" && <PdfViewer entry={entry} />}
          {kind === "video" && <VideoPlayer entry={entry} siblings={siblings} />}
        </div>
      </div>
    </div>
  );
};
