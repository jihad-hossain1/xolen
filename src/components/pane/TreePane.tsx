import React, { useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Archive,
  ChevronDown,
  ChevronRight,
  CornerLeftUp,
  Unplug,
  File,
  FileCode2,
  FileImage,
  FileText,
  Folder,
  FolderOpen,
  HardDrive,
  Home,
  Link2,
  RotateCcw,
  Star,
  Trash2,
  Usb,
} from "lucide-react";
import { useXplorarStore } from "../../store/useXplorarStore";
import { useViewerStore } from "../../store/useViewerStore";
import { formatBytes, formatDate, parentPath } from "../../lib/format";
import { ipc } from "../../lib/ipc";
import type { PaneId, VfsEntry } from "../../types/vfs";

interface TreePaneProps {
  paneId: PaneId;
  onOpenProperties: (entry: VfsEntry) => void;
  onRenameEntry: (entry: VfsEntry) => void;
  onBatchRename: () => void;
}

interface FlatTreeRow {
  entry: VfsEntry;
  depth: number;
  isExpanded: boolean;
}

function getEntryIcon(entry: VfsEntry, isExpanded: boolean) {
  if (entry.kind === "directory") {
    return isExpanded ? (
      <FolderOpen className="h-4 w-4 shrink-0 text-amber-400" />
    ) : (
      <Folder className="h-4 w-4 shrink-0 text-amber-400" />
    );
  }
  if (entry.kind === "archive") {
    return <Archive className="h-4 w-4 shrink-0 text-purple-400" />;
  }
  if (entry.is_symlink) {
    return <Link2 className="h-4 w-4 shrink-0 text-cyan-400" />;
  }
  const ext = entry.extension ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)) {
    return <FileImage className="h-4 w-4 shrink-0 text-emerald-400" />;
  }
  if (["rs", "ts", "tsx", "js", "jsx", "py", "json", "toml", "yaml", "sh", "c", "cpp"].includes(ext)) {
    return <FileCode2 className="h-4 w-4 shrink-0 text-sky-400" />;
  }
  if (["md", "txt", "log", "pdf"].includes(ext)) {
    return <FileText className="h-4 w-4 shrink-0 text-zinc-300" />;
  }
  return <File className="h-4 w-4 shrink-0 text-zinc-400" />;
}

export const TreePane: React.FC<TreePaneProps> = ({
  paneId,
  onOpenProperties,
  onRenameEntry,
  onBatchRename,
}) => {
  const isActive = useXplorarStore((s) => s.activePane === paneId);
  const pane = useXplorarStore((s) => s.panes[paneId]);
  const config = useXplorarStore((s) => s.config);
  const drives = useXplorarStore((s) => s.drives);
  const trashEntries = useXplorarStore((s) => s.trashEntries);

  const setActivePane = useXplorarStore((s) => s.setActivePane);
  const navigateRoot = useXplorarStore((s) => s.navigateRoot);
  const toggleExpand = useXplorarStore((s) => s.toggleExpand);
  const setFocused = useXplorarStore((s) => s.setFocused);
  const toggleSelect = useXplorarStore((s) => s.toggleSelect);
  const openItem = useXplorarStore((s) => s.openItem);
  const setViewMode = useXplorarStore((s) => s.setViewMode);
  const unmountDrive = useXplorarStore((s) => s.unmountDrive);
  const restoreTrash = useXplorarStore((s) => s.restoreTrash);
  const purgeTrash = useXplorarStore((s) => s.purgeTrash);
  const addFavorite = useXplorarStore((s) => s.addFavorite);
  const hideFolder = useXplorarStore((s) => s.hideFolder);
  const transferToOtherPane = useXplorarStore((s) => s.transferToOtherPane);
  const deleteSelected = useXplorarStore((s) => s.deleteSelected);
  const extractArchiveToOtherPane = useXplorarStore((s) => s.extractArchiveToOtherPane);
  const openViewer = useViewerStore((s) => s.openViewer);

  const [showSidebar, setShowSidebar] = useState(true);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    entry: VfsEntry;
  } | null>(null);
  const [selectedTrashIds, setSelectedTrashIds] = useState<string[]>([]);

  const parentRef = useRef<HTMLDivElement>(null);

  const flatRows = useMemo<FlatTreeRow[]>(() => {
    const rows: FlatTreeRow[] = [];
    const expandedSet = new Set(pane.expandedPaths);

    const walk = (dirPath: string, depth: number) => {
      const children = pane.childrenMap[dirPath] ?? [];
      for (const entry of children) {
        const expandKey = entry.kind === "archive" ? `${entry.path}!` : entry.path;
        const isExpandable = entry.kind === "directory" || entry.kind === "archive";
        const isExpanded = isExpandable && expandedSet.has(expandKey);
        rows.push({ entry, depth, isExpanded });
        if (isExpanded) {
          walk(expandKey, depth + 1);
        }
      }
    };

    walk(pane.rootPath, 0);
    return rows;
  }, [pane.rootPath, pane.expandedPaths, pane.childrenMap]);

  const rowVirtualizer = useVirtualizer({
    count: flatRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 28,
    overscan: 16,
  });

  const selectedSet = useMemo(() => new Set(pane.selectedPaths), [pane.selectedPaths]);

  return (
    <section
      onMouseDown={() => {
        if (!isActive) setActivePane(paneId);
        if (contextMenu) setContextMenu(null);
      }}
      className={`relative flex min-w-0 flex-1 flex-col transition-opacity ${
        isActive ? "bg-zinc-950 opacity-100" : "bg-zinc-950/70 opacity-75"
      }`}
    >
      {/* Pane Header */}
      <div
        className={`flex items-center justify-between gap-2 border-b px-2.5 py-1 text-xs ${
          isActive
            ? "border-amber-500/50 bg-zinc-900 text-zinc-100"
            : "border-zinc-800 bg-zinc-900/60 text-zinc-400"
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => void navigateRoot(paneId, parentPath(pane.rootPath))}
            className="rounded p-0.5 hover:bg-zinc-800"
            title="Go up one level"
          >
            <CornerLeftUp className="h-3.5 w-3.5" />
          </button>
          <span className="truncate font-mono text-[11px]" title={pane.rootPath}>
            {pane.viewMode === "trash" ? "Recycle Bin (Trash)" : pane.rootPath}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowSidebar((v) => !v)}
          className="shrink-0 rounded px-1.5 py-0.5 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
        >
          {showSidebar ? "Hide Roots" : "Show Roots"}
        </button>
      </div>

      {/* Collapsible Root Locations Strip (Favorites, Drives, Trash) */}
      {showSidebar && (
        <div className="flex flex-wrap items-center gap-1 border-b border-zinc-800/80 bg-zinc-900/40 px-2 py-1 text-[11px]">
          {config.favorites.map((fav) => (
            <button
              key={fav.path}
              type="button"
              onClick={() => void navigateRoot(paneId, fav.path)}
              className="flex items-center gap-1 rounded bg-zinc-800/80 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
              title={fav.path}
            >
              {fav.label === "Home" ? (
                <Home className="h-3 w-3 text-amber-400" />
              ) : (
                <Star className="h-3 w-3 text-amber-400" />
              )}
              <span>{fav.label}</span>
            </button>
          ))}

          {drives.map((d) => (
            <div
              key={`${d.device_path}-${d.mount_point}`}
              className="flex items-center rounded bg-zinc-800/60 text-zinc-300"
            >
              <button
                type="button"
                onClick={() => void navigateRoot(paneId, d.mount_point)}
                className="flex items-center gap-1 px-2 py-0.5 hover:bg-zinc-700 rounded-l"
                title={`${d.device_path} (${d.fs_type ?? "?"}) — ${formatBytes(d.total_bytes)}`}
              >
                {d.is_removable ? (
                  <Usb className="h-3 w-3 text-emerald-400" />
                ) : (
                  <HardDrive className="h-3 w-3 text-sky-400" />
                )}
                <span>{d.label}</span>
              </button>
              {d.is_removable && (
                <button
                  type="button"
                  onClick={() => void unmountDrive(d.device_path)}
                  className="rounded-r px-1 py-0.5 text-zinc-400 hover:bg-rose-500/20 hover:text-rose-300"
                  title={`Unmount ${d.device_path}`}
                >
                  <Unplug className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}

          <button
            type="button"
            onClick={() => void setViewMode(paneId, pane.viewMode === "trash" ? "tree" : "trash")}
            className={`flex items-center gap-1 rounded px-2 py-0.5 ${
              pane.viewMode === "trash"
                ? "bg-rose-500/20 text-rose-300"
                : "bg-zinc-800/60 text-zinc-300 hover:bg-zinc-700"
            }`}
          >
            <Trash2 className="h-3 w-3 text-rose-400" />
            <span>Trash</span>
          </button>
        </div>
      )}

      {/* Trash View */}
      {pane.viewMode === "trash" ? (
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-1.5 text-xs">
            <span className="text-zinc-400">{trashEntries.length} item(s) in Trash</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={selectedTrashIds.length === 0}
                onClick={async () => {
                  await restoreTrash(selectedTrashIds);
                  setSelectedTrashIds([]);
                }}
                className="flex items-center gap-1 rounded bg-emerald-600/80 px-2 py-1 text-white disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Restore
              </button>
              <button
                type="button"
                disabled={selectedTrashIds.length === 0}
                onClick={async () => {
                  await purgeTrash(selectedTrashIds);
                  setSelectedTrashIds([]);
                }}
                className="flex items-center gap-1 rounded bg-rose-600/80 px-2 py-1 text-white disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Purge
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-1">
            {trashEntries.map((item) => {
              const checked = selectedTrashIds.includes(item.id);
              return (
                <div
                  key={item.id}
                  onClick={() =>
                    setSelectedTrashIds((prev) =>
                      checked ? prev.filter((i) => i !== item.id) : [...prev, item.id],
                    )
                  }
                  className={`flex cursor-pointer items-center justify-between rounded px-2 py-1 text-xs ${
                    checked ? "bg-amber-500/20 text-zinc-100" : "hover:bg-zinc-900 text-zinc-300"
                  }`}
                >
                  <div className="flex items-center gap-2 truncate">
                    <input type="checkbox" checked={checked} readOnly className="accent-amber-500" />
                    <span className="font-medium">{item.name}</span>
                    <span className="truncate text-zinc-500">{item.original_parent}</span>
                  </div>
                  <span className="shrink-0 text-[11px] text-zinc-500">
                    {formatDate(item.deleted_at_secs * 1000)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Virtualized Dual-Pane Collapsible Tree View */
        <div ref={parentRef} className="flex-1 overflow-y-auto">
          {pane.error && (
            <div className="m-2 rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              {pane.error}
            </div>
          )}

          {flatRows.length === 0 && !pane.error ? (
            <div className="flex h-full items-center justify-center text-xs text-zinc-500">
              Empty folder
            </div>
          ) : (
            <div
              style={{
                height: `${rowVirtualizer.getTotalSize()}px`,
                width: "100%",
                position: "relative",
              }}
            >
              {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                const { entry, depth, isExpanded } = flatRows[virtualRow.index];
                const isSelected = selectedSet.has(entry.path);
                const isFocused = pane.focusedPath === entry.path;

                return (
                  <div
                    key={entry.path}
                    style={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: `${virtualRow.size}px`,
                      transform: `translateY(${virtualRow.start}px)`,
                      paddingLeft: `${depth * 18 + 8}px`,
                    }}
                    onClick={() => setFocused(paneId, entry.path)}
                    onDoubleClick={() => {
                      const parentKey = entry.path.includes("!")
                        ? entry.path.slice(0, Math.max(entry.path.lastIndexOf("/"), entry.path.indexOf("!") + 1))
                        : parentPath(entry.path);
                      const siblings = pane.childrenMap[parentKey] ?? pane.childrenMap[pane.rootPath] ?? [];
                      void openItem(entry, siblings);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setFocused(paneId, entry.path);
                      setContextMenu({ x: e.clientX, y: e.clientY, entry });
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-2 pr-2 text-xs ${
                      isSelected
                        ? "bg-amber-500/20 text-amber-100"
                        : isFocused
                          ? "bg-zinc-800/90 text-zinc-100"
                          : "text-zinc-300 hover:bg-zinc-900"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      {entry.kind === "directory" || entry.kind === "archive" ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const key = entry.kind === "archive" ? `${entry.path}!` : entry.path;
                            void toggleExpand(paneId, key);
                          }}
                          className="rounded p-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      ) : (
                        <span className="w-4 shrink-0" />
                      )}

                      {getEntryIcon(entry, isExpanded)}

                      <span
                        className={`truncate ${entry.is_hidden ? "opacity-60" : ""}`}
                        title={entry.symlink_target ? `${entry.name} → ${entry.symlink_target}` : entry.name}
                      >
                        {entry.name}
                      </span>
                    </div>

                    <div className="flex shrink-0 items-center gap-3 text-[11px] text-zinc-500">
                      <span className="w-16 text-right font-mono">
                        {entry.kind === "directory" ? "" : formatBytes(entry.size)}
                      </span>
                      <span className="hidden w-28 text-right xl:inline">
                        {formatDate(entry.modified_ms)}
                      </span>
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() =>
                          toggleSelect(paneId, entry.path, entry.kind === "directory")
                        }
                        className="h-3.5 w-3.5 cursor-pointer accent-amber-500"
                        title="Select item (folder checkbox selects all children)"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Right-Click Context Menu */}
      {contextMenu && (
        <div
          style={{ top: Math.min(contextMenu.y, window.innerHeight - 280), left: Math.min(contextMenu.x, window.innerWidth - 220) }}
          className="fixed z-50 w-52 rounded-md border border-zinc-700 bg-zinc-900 py-1 text-xs text-zinc-200 shadow-2xl"
        >
          {contextMenu.entry.kind === "directory" && (
            <button
              type="button"
              onClick={() => {
                void navigateRoot(paneId, contextMenu.entry.path);
                setContextMenu(null);
              }}
              className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
            >
              Set as Pane Root
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void openItem(contextMenu.entry, pane.childrenMap[pane.rootPath] ?? []);
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
          >
            Open
          </button>
          {contextMenu.entry.kind === "file" && (
            <>
              <button
                type="button"
                onClick={() => {
                  openViewer(contextMenu.entry, "text");
                  setContextMenu(null);
                }}
                className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
              >
                Open in Text Editor
              </button>
              <button
                type="button"
                onClick={() => {
                  openViewer(contextMenu.entry, "hex");
                  setContextMenu(null);
                }}
                className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
              >
                Open in Hex Viewer
              </button>
              {!contextMenu.entry.uri.startsWith("archive://") && (
                <button
                  type="button"
                  onClick={() => {
                    void ipc.openSystem(contextMenu.entry.path);
                    setContextMenu(null);
                  }}
                  className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
                >
                  Open with System App
                </button>
              )}
            </>
          )}
          {(contextMenu.entry.kind === "archive" || contextMenu.entry.uri.startsWith("archive://")) && (
            <button
              type="button"
              onClick={() => {
                if (contextMenu.entry.uri.startsWith("archive://")) {
                  const [archPath, inner] = contextMenu.entry.path.split("!");
                  void extractArchiveToOtherPane(archPath, inner || null);
                } else {
                  void extractArchiveToOtherPane(contextMenu.entry.path, null);
                }
                setContextMenu(null);
              }}
              className="block w-full px-3 py-1.5 text-left text-purple-300 hover:bg-zinc-800"
            >
              Extract to Other Pane
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void transferToOtherPane("copy");
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
          >
            Copy to Other Pane
          </button>
          <button
            type="button"
            onClick={() => {
              void transferToOtherPane("move");
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
          >
            Move to Other Pane
          </button>
          <div className="my-1 border-t border-zinc-800" />
          <button
            type="button"
            onClick={() => {
              onRenameEntry(contextMenu.entry);
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
          >
            Rename
          </button>
          <button
            type="button"
            onClick={() => {
              onBatchRename();
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
          >
            Batch Rename Selected
          </button>
          {contextMenu.entry.kind === "directory" && (
            <>
              <button
                type="button"
                onClick={() => {
                  void addFavorite(contextMenu.entry.name, contextMenu.entry.path);
                  setContextMenu(null);
                }}
                className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
              >
                Pin to Favorites
              </button>
              <button
                type="button"
                onClick={() => {
                  void hideFolder(contextMenu.entry.path);
                  setContextMenu(null);
                }}
                className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
              >
                Hide Folder
              </button>
            </>
          )}
          <div className="my-1 border-t border-zinc-800" />
          <button
            type="button"
            onClick={() => {
              onOpenProperties(contextMenu.entry);
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1.5 text-left hover:bg-zinc-800"
          >
            Properties &amp; Default App
          </button>
          <button
            type="button"
            onClick={() => {
              void deleteSelected(false);
              setContextMenu(null);
            }}
            className="block w-full px-3 py-1.5 text-left text-rose-400 hover:bg-rose-500/15"
          >
            Move to Trash
          </button>
        </div>
      )}
    </section>
  );
};
