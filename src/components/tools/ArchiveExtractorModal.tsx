import React, { useEffect, useState } from "react";
import {
  Archive,
  CornerLeftUp,
  FolderOpen,
  KeyRound,
  Minus,
  RefreshCw,
  X,
} from "lucide-react";
import { EntryIcon } from "../common/EntryIcon";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { formatBytes, joinPath, parentPath, pathBaseName } from "../../lib/format";
import { useXolenStore } from "../../store/useXolenStore";
import { detectViewerKind, useViewerStore } from "../../store/useViewerStore";
import type { VfsEntry } from "../../types/vfs";

export const ArchiveExtractorModal: React.FC = () => {
  const archiveViewerTabs = useXolenStore((s) => s.archiveViewerTabs);
  const activeArchiveTabId = useXolenStore((s) => s.activeArchiveTabId);
  const dualPane = useXolenStore((s) => s.config.dual_pane ?? false);
  const selectArchiveTab = useXolenStore((s) => s.selectArchiveTab);
  const minimizeArchiveViewer = useXolenStore((s) => s.minimizeArchiveViewer);
  const closeArchiveTab = useXolenStore((s) => s.closeArchiveTab);
  const activeTab = archiveViewerTabs.find((t) => t.id === activeArchiveTabId) ?? null;
  const archivePath = activeTab?.archivePath ?? null;
  const archiveViewerMinimized = activeArchiveTabId === null;
  const extractArchiveToDir = useXolenStore((s) => s.extractArchiveToDir);
  const extractArchiveToOtherPane = useXolenStore((s) => s.extractArchiveToOtherPane);
  const openArchiveExtractPicker = useXolenStore((s) => s.openArchiveExtractPicker);
  const openChangeArchivePassword = useXolenStore((s) => s.openChangeArchivePassword);
  const openViewer = useViewerStore((s) => s.openViewer);

  const [innerPrefix, setInnerPrefix] = useState("");
  const [entries, setEntries] = useState<VfsEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    setInnerPrefix("");
  }, [archivePath]);

  useEffect(() => {
    if (!archivePath || !isTauriRuntime()) return;
    let active = true;
    setLoading(true);
    setError(null);

    const uri = `archive://${archivePath}!${innerPrefix}`;
    ipc
      .listDir(uri, {
        show_hidden: true,
        hidden_paths: [],
        sort_field: "name",
        sort_order: "asc",
        folders_first: true,
      })
      .then((list) => {
        if (active) setEntries(list);
      })
      .catch((err) => {
        if (active) {
          setEntries([]);
          setError(String(err));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [archivePath, innerPrefix, reloadTick]);

  if (!archivePath || !activeTab) return null;

  const baseDir = parentPath(archivePath);
  const fileName = pathBaseName(archivePath);
  const subfolderName =
    fileName.replace(/\.(tar\.gz|tgz|tar|zip|7z|rar|apk|jar|epub)$/i, "") || "extracted";
  const canChangePassword = /\.(zip|rar)$/i.test(archivePath);

  const goUp = () => {
    if (!innerPrefix) return;
    const trimmed = innerPrefix.replace(/\/+$/, "");
    const idx = trimmed.lastIndexOf("/");
    setInnerPrefix(idx >= 0 ? trimmed.slice(0, idx) : "");
  };

  const handleOpenEntry = (entry: VfsEntry) => {
    const [, rawInner = ""] = entry.path.split("!");
    const cleanInner = rawInner.replace(/^\/+|\/+$/g, "");
    if (entry.kind === "directory") {
      setInnerPrefix(cleanInner);
      return;
    }
    const viewerKind = detectViewerKind(entry);
    if (viewerKind) {
      openViewer(entry, viewerKind, entries);
    }
  };

  return (
    <div
      className={
        archiveViewerMinimized
          ? "hidden"
          : "fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      }
    >
      <div className="flex h-[82vh] w-[92vw] max-w-4xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        {/* Multi-archive tab strip */}
        {archiveViewerTabs.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto border-b border-zinc-800 bg-zinc-950/80 px-2 pt-1.5 text-[11px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {archiveViewerTabs.map((t) => {
              const isAct = t.id === activeTab.id;
              return (
                <div
                  key={t.id}
                  className={`flex shrink-0 items-center gap-1.5 rounded-t border border-b-0 px-2.5 py-1 ${
                    isAct
                      ? "border-zinc-700 bg-zinc-900 font-semibold text-zinc-100"
                      : "border-transparent bg-zinc-900/40 text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectArchiveTab(t.id)}
                    className="flex items-center gap-1"
                    title={t.archivePath}
                  >
                    <Archive className="h-3 w-3 shrink-0 text-amber-400" />
                    <span className="max-w-[140px] truncate">{pathBaseName(t.archivePath)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => closeArchiveTab(t.id)}
                    className="rounded p-0.5 text-zinc-500 hover:bg-zinc-700 hover:text-rose-400"
                    title="Close tab"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <Archive className="h-4 w-4 shrink-0 text-amber-400" />
            <span className="truncate font-semibold text-zinc-100">{fileName}</span>
            <span className="hidden truncate font-mono text-[11px] text-zinc-500 sm:inline">
              {archivePath}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {canChangePassword && (
              <button
                type="button"
                onClick={() => openChangeArchivePassword(archivePath)}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
                title="Change or remove password"
              >
                <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                <span className="hidden sm:inline">Password</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setReloadTick((t) => t + 1)}
              className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
              title="Refresh archive listing"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
            <button
              type="button"
              onClick={minimizeArchiveViewer}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Minimize to bottom bar"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => closeArchiveTab(activeTab.id)}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Close Archive Extractor"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Extract action toolbar */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs">
          <button
            type="button"
            onClick={() => void extractArchiveToDir(archivePath, innerPrefix || null, baseDir)}
            className="rounded bg-amber-500 px-2.5 py-1 font-semibold text-zinc-950 hover:bg-amber-400"
          >
            Extract Here
          </button>
          <button
            type="button"
            onClick={() =>
              void extractArchiveToDir(
                archivePath,
                innerPrefix || null,
                joinPath(baseDir, subfolderName),
              )
            }
            className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-zinc-200 hover:bg-zinc-700"
          >
            Extract to {subfolderName}/
          </button>
          <button
            type="button"
            onClick={() => openArchiveExtractPicker(archivePath, innerPrefix || null)}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-zinc-200 hover:bg-zinc-700"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
            <span>Extract to...</span>
          </button>
          {dualPane && (
            <button
              type="button"
              onClick={() => void extractArchiveToOtherPane(archivePath, innerPrefix || null)}
              className="rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-zinc-200 hover:bg-zinc-700"
            >
              Extract to Other Pane
            </button>
          )}
        </div>

        {/* Inside-archive path bar */}
        <div className="flex items-center gap-2 border-b border-zinc-800 bg-zinc-950/40 px-3 py-1.5 text-xs">
          <button
            type="button"
            onClick={goUp}
            disabled={!innerPrefix}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
            title="Up inside archive"
          >
            <CornerLeftUp className="h-3.5 w-3.5" />
          </button>
          <span className="truncate font-mono text-[11px] text-zinc-300">
            /{innerPrefix}
          </span>
          <span className="ml-auto shrink-0 text-[11px] text-zinc-500">
            {entries.length} item(s)
          </span>
        </div>

        {/* Contents */}
        <div className="flex-1 overflow-y-auto bg-zinc-950 p-2 text-xs">
          {error ? (
            <div className="p-4 text-center text-rose-300">
              <p>{error}</p>
              <p className="mt-1 text-[11px] text-zinc-400">
                You can still click <strong>Extract Here</strong> above to decrypt and extract it.
              </p>
            </div>
          ) : loading ? (
            <div className="p-6 text-center text-zinc-500">Reading archive contents...</div>
          ) : entries.length === 0 ? (
            <div className="p-6 text-center text-zinc-500">Archive folder is empty.</div>
          ) : (
            <div className="space-y-0.5">
              {entries.map((entry) => {
                const [, rawInner = ""] = entry.path.split("!");
                const cleanInner = rawInner.replace(/^\/+|\/+$/g, "");
                return (
                  <div
                    key={entry.path}
                    onDoubleClick={() => handleOpenEntry(entry)}
                    className="group flex cursor-pointer items-center justify-between gap-2 rounded px-2.5 py-1.5 hover:bg-zinc-900"
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenEntry(entry)}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <EntryIcon
                        isDir={entry.kind === "directory"}
                        isArchive={entry.kind === "archive"}
                        isSymlink={entry.is_symlink}
                        name={entry.name}
                        extension={entry.extension}
                        className="h-4 w-4"
                      />
                      <span className="truncate text-zinc-200">{entry.name}</span>
                    </button>

                    <div className="flex shrink-0 items-center gap-3 text-[11px] text-zinc-500">
                      <span className="font-mono">
                        {entry.kind === "directory" ? "" : formatBytes(entry.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          void extractArchiveToDir(archivePath, cleanInner || null, baseDir)
                        }
                        className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-200 opacity-0 transition-opacity hover:bg-zinc-700 group-hover:opacity-100"
                        title="Extract this item here"
                      >
                        Extract
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
