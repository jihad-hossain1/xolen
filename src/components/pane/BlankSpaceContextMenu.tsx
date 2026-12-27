import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDownUp,
  Check,
  CheckSquare,
  ChevronRight,
  ClipboardPaste,
  Eye,
  FileCode2,
  FileJson,
  FilePlus,
  FileText,
  FolderPlus,
  Info,
  LayoutGrid,
  RefreshCw,
  Terminal,
} from "lucide-react";
import { pathBaseName } from "../../lib/format";
import { normalizeViewMode, VIEW_MODE_OPTIONS } from "../../lib/viewModes";
import { useXolenStore } from "../../store/useXolenStore";
import type { PaneId, SortField, VfsEntry } from "../../types/vfs";

type SubmenuId = "view" | "sort" | "new" | null;

interface BlankSpaceContextMenuProps {
  paneId: PaneId;
  x: number;
  y: number;
  onClose: () => void;
  onNewFolder: (parentDir: string, defaultName?: string) => void;
  onNewTextFile: (parentDir: string, defaultName?: string) => void;
  onOpenProperties: (entry: VfsEntry) => void;
}

const SORT_FIELDS: { id: SortField; label: string }[] = [
  { id: "name", label: "Name" },
  { id: "size", label: "Size" },
  { id: "modified", label: "Date modified" },
  { id: "extension", label: "Type" },
];

export const BlankSpaceContextMenu: React.FC<BlankSpaceContextMenuProps> = ({
  paneId,
  x,
  y,
  onClose,
  onNewFolder,
  onNewTextFile,
  onOpenProperties,
}) => {
  const pane = useXolenStore((s) => s.panes[paneId]);
  const config = useXolenStore((s) => s.config);
  const platform = useXolenStore((s) => s.platform);
  const clipboard = useXolenStore((s) => s.clipboard);
  const setViewModeStyle = useXolenStore((s) => s.setViewModeStyle);
  const toggleShowHidden = useXolenStore((s) => s.toggleShowHidden);
  const setSort = useXolenStore((s) => s.setSort);
  const refreshPane = useXolenStore((s) => s.refreshPane);
  const pasteFromClipboard = useXolenStore((s) => s.pasteFromClipboard);
  const setActivePane = useXolenStore((s) => s.setActivePane);
  const selectAllInDir = useXolenStore((s) => s.selectAllInDir);
  const openTerminalHere = useXolenStore((s) => s.openTerminalHere);

  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [activeSubmenu, setActiveSubmenu] = useState<SubmenuId>(null);

  const currentViewMode = normalizeViewMode(config.view_mode);
  const isArchiveRoot = pane.rootPath.includes("!") || pane.rootPath.startsWith("archive://");
  const isTrash = pane.viewMode === "trash";
  const canMutate = !isTrash && !isArchiveRoot;
  const isDesktop = platform.platform !== "android" && platform.platform !== "ios";
  const isWindows = platform.platform === "windows";

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const left = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad));
    const top = Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad));
    setPos({ left, top });
  }, [x, y]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const itemBtn =
    "flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40";
  const divider = <div className="my-1 border-t border-zinc-800" />;
  const openLeft = pos.left > window.innerWidth - 430;
  const submenuPos = openLeft ? "right-full mr-1" : "left-full ml-1";

  const handleProperties = () => {
    const name = pathBaseName(pane.rootPath) || pane.rootPath;
    onOpenProperties({
      name,
      path: pane.rootPath,
      uri: `file://${pane.rootPath}`,
      kind: "directory",
      size: 0,
      modified_ms: null,
      extension: null,
      is_hidden: name.startsWith("."),
      is_readonly: false,
      is_symlink: false,
      symlink_target: null,
      permissions_octal: null,
      has_children_hint: true,
    });
    onClose();
  };

  return (
    <div
      ref={menuRef}
      role="menu"
      style={{ left: pos.left, top: pos.top }}
      className="fixed z-50 w-56 rounded-lg border border-zinc-700 bg-zinc-900 py-1 shadow-2xl"
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* View submenu */}
      <div
        className="relative"
        onMouseEnter={() => setActiveSubmenu("view")}
        onMouseLeave={() => setActiveSubmenu(null)}
      >
        <button type="button" className={`${itemBtn} justify-between`}>
          <span className="flex items-center gap-2.5">
            <LayoutGrid className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            <span>View</span>
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
        </button>
        {activeSubmenu === "view" && (
          <div
            className={`absolute top-0 ${submenuPos} z-50 w-48 rounded-lg border border-zinc-700 bg-zinc-900 py-1 shadow-2xl`}
          >
            {VIEW_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  void setViewModeStyle(opt.id);
                  onClose();
                }}
                className={`${itemBtn} justify-between`}
              >
                <span>{opt.label}</span>
                {currentViewMode === opt.id && (
                  <Check className="h-3.5 w-3.5 text-amber-400" />
                )}
              </button>
            ))}
            {divider}
            <button
              type="button"
              onClick={() => {
                void toggleShowHidden();
                onClose();
              }}
              className={`${itemBtn} justify-between`}
            >
              <span className="flex items-center gap-2">
                <Eye className="h-3.5 w-3.5 text-zinc-400" />
                <span>Show hidden items</span>
              </span>
              {config.show_hidden && <Check className="h-3.5 w-3.5 text-amber-400" />}
            </button>
          </div>
        )}
      </div>

      {/* Sort by submenu */}
      <div
        className="relative"
        onMouseEnter={() => setActiveSubmenu("sort")}
        onMouseLeave={() => setActiveSubmenu(null)}
      >
        <button type="button" className={`${itemBtn} justify-between`}>
          <span className="flex items-center gap-2.5">
            <ArrowDownUp className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            <span>Sort by</span>
          </span>
          <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
        </button>
        {activeSubmenu === "sort" && (
          <div
            className={`absolute top-0 ${submenuPos} z-50 w-44 rounded-lg border border-zinc-700 bg-zinc-900 py-1 shadow-2xl`}
          >
            {SORT_FIELDS.map((sf) => (
              <button
                key={sf.id}
                type="button"
                onClick={() => {
                  void setSort(sf.id, config.sort_order);
                  onClose();
                }}
                className={`${itemBtn} justify-between`}
              >
                <span>{sf.label}</span>
                {config.sort_field === sf.id && (
                  <Check className="h-3.5 w-3.5 text-amber-400" />
                )}
              </button>
            ))}
            {divider}
            {(["asc", "desc"] as const).map((ord) => (
              <button
                key={ord}
                type="button"
                onClick={() => {
                  void setSort(config.sort_field, ord);
                  onClose();
                }}
                className={`${itemBtn} justify-between`}
              >
                <span>{ord === "asc" ? "Ascending" : "Descending"}</span>
                {config.sort_order === ord && (
                  <Check className="h-3.5 w-3.5 text-amber-400" />
                )}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Refresh */}
      <button
        type="button"
        onClick={() => {
          void refreshPane(paneId);
          onClose();
        }}
        className={itemBtn}
      >
        <RefreshCw className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
        <span>Refresh</span>
      </button>

      {/* Paste */}
      {canMutate && clipboard && clipboard.paths.length > 0 && (
        <>
          {divider}
          <button
            type="button"
            onClick={() => {
              setActivePane(paneId);
              void pasteFromClipboard();
              onClose();
            }}
            className={itemBtn}
          >
            <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              Paste ({clipboard.paths.length})
            </span>
          </button>
        </>
      )}

      {/* New submenu */}
      {canMutate && (
        <>
          {divider}
          <div
            className="relative"
            onMouseEnter={() => setActiveSubmenu("new")}
            onMouseLeave={() => setActiveSubmenu(null)}
          >
            <button type="button" className={`${itemBtn} justify-between`}>
              <span className="flex items-center gap-2.5">
                <FolderPlus className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>New</span>
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
            </button>
            {activeSubmenu === "new" && (
              <div
                className={`absolute top-0 ${submenuPos} z-50 w-52 rounded-lg border border-zinc-700 bg-zinc-900 py-1 shadow-2xl`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onNewFolder(pane.rootPath, "New Folder");
                    onClose();
                  }}
                  className={itemBtn}
                >
                  <FolderPlus className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>Folder</span>
                </button>
                {divider}
                <button
                  type="button"
                  onClick={() => {
                    onNewTextFile(pane.rootPath, "new-file.txt");
                    onClose();
                  }}
                  className={itemBtn}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
                  <span>Text Document (.txt)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onNewTextFile(pane.rootPath, "notes.md");
                    onClose();
                  }}
                  className={itemBtn}
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <span>Markdown File (.md)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onNewTextFile(pane.rootPath, "data.json");
                    onClose();
                  }}
                  className={itemBtn}
                >
                  <FileJson className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <span>JSON File (.json)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onNewTextFile(pane.rootPath, isWindows ? "script.ps1" : "script.sh");
                    onClose();
                  }}
                  className={itemBtn}
                >
                  <FileCode2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                  <span>{isWindows ? "PowerShell Script (.ps1)" : "Shell Script (.sh)"}</span>
                </button>
                {divider}
                <button
                  type="button"
                  onClick={() => {
                    onNewTextFile(pane.rootPath, "");
                    onClose();
                  }}
                  className={itemBtn}
                >
                  <FilePlus className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <span>Custom File…</span>
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {divider}

      {/* Select All */}
      {!isTrash && (
        <button
          type="button"
          onClick={() => {
            setActivePane(paneId);
            selectAllInDir(paneId, pane.rootPath);
            onClose();
          }}
          className={itemBtn}
        >
          <CheckSquare className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <span>Select All</span>
        </button>
      )}

      {/* Open Terminal Here */}
      {isDesktop && !isTrash && !isArchiveRoot && (
        <button
          type="button"
          onClick={() => {
            void openTerminalHere(pane.rootPath);
            onClose();
          }}
          className={itemBtn}
        >
          <Terminal className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>Open Terminal Here</span>
        </button>
      )}

      {/* Properties */}
      {!isTrash && !isArchiveRoot && (
        <button type="button" onClick={handleProperties} className={itemBtn}>
          <Info className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <span>Properties</span>
        </button>
      )}
    </div>
  );
};
