import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Check,
  CornerLeftUp,
  EyeOff,
  Folder,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Home,
  Pencil,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { joinPath, parentPath, splitPathBreadcrumbs } from "../../lib/format";
import { useXolenStore } from "../../store/useXolenStore";
import { EntryIcon } from "../common/EntryIcon";
import { PromptDialog } from "./PromptDialog";
import type { VfsEntry } from "../../types/vfs";

interface FolderPickerDialogProps {
  title?: string;
  initialPath: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}

type PickerMenuState =
  | { kind: "blank"; x: number; y: number }
  | { kind: "folder"; x: number; y: number; entry: VfsEntry }
  | null;

type PickerPromptState =
  | { kind: "new_folder"; parentDir: string; enterAfter?: boolean }
  | { kind: "rename"; entry: VfsEntry }
  | null;

export const FolderPickerDialog: React.FC<FolderPickerDialogProps> = ({
  title = "Select Directory",
  initialPath,
  onSelect,
  onClose,
}) => {
  const homeDir = useXolenStore((s) => s.homeDir);
  const drives = useXolenStore((s) => s.drives);
  const panes = useXolenStore((s) => s.panes);
  const platform = useXolenStore((s) => s.platform);
  const openRootPrompt = useXolenStore((s) => s.openRootPrompt);
  const openTerminalHere = useXolenStore((s) => s.openTerminalHere);
  const refreshBothPanes = useXolenStore((s) => s.refreshBothPanes);
  const pushToast = useXolenStore((s) => s.pushToast);

  const [currentPath, setCurrentPath] = useState(initialPath || homeDir);
  const [excludeHidden, setExcludeHidden] = useState(true);
  const [folders, setFolders] = useState<VfsEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isElevated, setIsElevated] = useState(false);
  const [elevating, setElevating] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [menu, setMenu] = useState<PickerMenuState>(null);
  const [menuPos, setMenuPos] = useState({ left: 0, top: 0 });
  const [prompt, setPrompt] = useState<PickerPromptState>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const isDesktop = platform.platform !== "android" && platform.platform !== "ios";

  useEffect(() => {
    if (!isTauriRuntime()) return;
    void ipc
      .isAppElevated()
      .then(setIsElevated)
      .catch(() => setIsElevated(false));
  }, []);

  const isPermissionError = Boolean(error && /permission denied|access is denied/i.test(error));

  const handleWindowsElevate = async () => {
    setElevating(true);
    try {
      await ipc.relaunchElevated();
    } catch (err) {
      pushToast("error", String(err));
      setElevating(false);
    }
  };

  useEffect(() => {
    if (!isTauriRuntime()) return;
    let active = true;
    setLoading(true);
    setError(null);

    ipc
      .listDir(`file://${currentPath}`, {
        show_hidden: !excludeHidden,
        hidden_paths: [],
        sort_field: "name",
        sort_order: "asc",
        folders_first: true,
      })
      .then((entries) => {
        if (!active) return;
        setFolders(entries.filter((e) => e.kind === "directory"));
      })
      .catch((err) => {
        if (!active) return;
        setFolders([]);
        setError(String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentPath, excludeHidden, reloadTick]);

  const reloadList = useCallback(() => {
    setReloadTick((t) => t + 1);
  }, []);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const pad = 8;
    const left = Math.max(pad, Math.min(menu.x, window.innerWidth - rect.width - pad));
    const top = Math.max(pad, Math.min(menu.y, window.innerHeight - rect.height - pad));
    setMenuPos({ left, top });
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setMenu(null);
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [menu]);

  const handleCreateFolder = async (parentDir: string, name: string, enterAfter?: boolean) => {
    const newPath = joinPath(parentDir, name);
    try {
      await ipc.createDir(`file://${newPath}`, false);
      pushToast("success", `Created folder "${name}"`);
      if (name.startsWith(".") && excludeHidden) {
        setExcludeHidden(false);
      }
      if (enterAfter) {
        setCurrentPath(newPath);
      } else {
        reloadList();
      }
      void refreshBothPanes();
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const handleRenameFolder = async (entry: VfsEntry, newName: string) => {
    const newPath = joinPath(parentPath(entry.path), newName);
    if (newPath === entry.path) return;
    try {
      await ipc.rename(`file://${entry.path}`, `file://${newPath}`, false);
      pushToast("success", `Renamed to "${newName}"`);
      reloadList();
      void refreshBothPanes();
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const handleDeleteFolder = async (entry: VfsEntry) => {
    try {
      await ipc.deleteItems([`file://${entry.path}`], !platform.supports_trash, false);
      pushToast(
        "success",
        platform.supports_trash
          ? `Moved "${entry.name}" to Trash`
          : `Deleted "${entry.name}"`,
      );
      reloadList();
      void refreshBothPanes();
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const upPath = parentPath(currentPath);
  const itemBtn =
    "flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-zinc-100";
  const divider = <div className="my-1 border-t border-zinc-800" />;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
      <div className="flex h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 font-semibold text-zinc-100">
            <Folder className="h-4 w-4 text-amber-400" />
            <span>{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Cancel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick roots */}
        <div className="flex flex-wrap items-center gap-1 border-b border-zinc-800 bg-zinc-900/60 px-3 py-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => setCurrentPath(homeDir)}
            className="flex items-center gap-1 rounded bg-zinc-800 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
          >
            <Home className="h-3 w-3 text-amber-400" />
            <span>Home</span>
          </button>
          <button
            type="button"
            onClick={() => setCurrentPath(panes.left.rootPath)}
            className="rounded bg-zinc-800 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
          >
            Left Pane
          </button>
          <button
            type="button"
            onClick={() => setCurrentPath(panes.right.rootPath)}
            className="rounded bg-zinc-800 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
          >
            Right Pane
          </button>
          {drives.map((d) => (
            <button
              key={d.mount_point}
              type="button"
              onClick={() => setCurrentPath(d.mount_point)}
              className="flex items-center gap-1 rounded bg-zinc-800 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
            >
              <HardDrive className="h-3 w-3 text-sky-400" />
              <span>{d.label}</span>
            </button>
          ))}
        </div>

        {/* Path / Up bar */}
        <div className="flex items-center gap-2 border-b border-zinc-800 px-3 py-1.5">
          <button
            type="button"
            disabled={upPath === currentPath}
            onClick={() => setCurrentPath(upPath)}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
            title="Up one directory"
          >
            <CornerLeftUp className="h-3.5 w-3.5" />
          </button>
          <div
            className="flex min-w-0 flex-1 items-center overflow-x-auto font-mono text-[11px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            title={currentPath}
          >
            {splitPathBreadcrumbs(currentPath).map((crumb, idx, arr) => {
              const isLast = idx === arr.length - 1;
              return (
                <React.Fragment key={crumb.path}>
                  <button
                    type="button"
                    onClick={() => setCurrentPath(crumb.path)}
                    className={`shrink-0 rounded px-1 py-0.5 hover:bg-zinc-800 hover:text-amber-300 ${
                      isLast ? "font-semibold text-zinc-100" : "text-zinc-400"
                    }`}
                  >
                    {crumb.label}
                  </button>
                  {idx > 0 && !isLast && (
                    <span className="shrink-0 text-zinc-600">/</span>
                  )}
                </React.Fragment>
              );
            })}
          </div>
          <label
            className="flex shrink-0 cursor-pointer select-none items-center gap-1.5 rounded border border-zinc-700/80 bg-zinc-800/70 px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800"
            title="Hide dotfiles and hidden directories (e.g. .git, .cache, .config)"
          >
            <input
              type="checkbox"
              checked={excludeHidden}
              onChange={(e) => setExcludeHidden(e.target.checked)}
              className="h-3.5 w-3.5 accent-amber-500"
            />
            <span>Exclude hidden folders</span>
          </label>
        </div>

        {/* Directory list (supports right-click on blank space or any folder) */}
        <div
          onContextMenu={(e) => {
            const target = e.target as HTMLElement;
            if (target.closest("[data-picker-folder='true'], button, input, a")) return;
            e.preventDefault();
            setMenu({ kind: "blank", x: e.clientX, y: e.clientY });
          }}
          className="flex-1 overflow-y-auto bg-zinc-950 p-2 text-xs"
        >
          {error ? (
            <div className="space-y-3 p-3">
              <div className="flex items-start gap-2 rounded border border-rose-500/40 bg-rose-500/10 p-3 text-rose-300">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <div className="space-y-2">
                  <div className="break-all font-medium">{error}</div>
                  {isPermissionError && platform.platform === "windows" && !isElevated && (
                    <div className="space-y-2 text-[11px] text-zinc-300">
                      <p>
                        This folder requires Administrator privileges. Restarting as Administrator
                        opens the Windows UAC prompt and keeps elevated access for this session.
                      </p>
                      <button
                        type="button"
                        disabled={elevating}
                        onClick={() => void handleWindowsElevate()}
                        className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
                      >
                        <ShieldAlert className="h-3.5 w-3.5" />
                        {elevating ? "Restarting as Administrator..." : "Restart as Administrator"}
                      </button>
                    </div>
                  )}
                  {isPermissionError && platform.platform === "linux" && (
                    <button
                      type="button"
                      onClick={() =>
                        openRootPrompt(`Elevated access needed for ${currentPath}`)
                      }
                      className="inline-flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400"
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Unlock Root Access
                    </button>
                  )}
                  {isPermissionError && isElevated && (
                    <p className="text-[11px] text-zinc-400">
                      Already running elevated — this protected OS folder cannot be listed directly.
                      You can still go up or click <strong>Select Folder</strong> on its parent.
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : loading ? (
            <div className="p-3 text-zinc-500">Loading folders...</div>
          ) : folders.length === 0 ? (
            <div className="flex h-full flex-col items-start gap-2 p-3 text-zinc-500">
              <span>No subfolders in this directory.</span>
              <span className="text-[11px] text-zinc-600">
                Right-click here or click &ldquo;New Folder&rdquo; below to create one.
              </span>
            </div>
          ) : (
            <div className="space-y-0.5">
              {folders.map((dir) => (
                <button
                  key={dir.path}
                  type="button"
                  data-picker-folder="true"
                  onClick={() => setCurrentPath(dir.path)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMenu({ kind: "folder", x: e.clientX, y: e.clientY, entry: dir });
                  }}
                  className="flex w-full items-center gap-2 rounded px-2.5 py-1.5 text-left text-zinc-200 hover:bg-zinc-800"
                >
                  <EntryIcon isDir className="h-4 w-4" />
                  <span className="truncate">{dir.name}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-900 px-4 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setPrompt({ kind: "new_folder", parentDir: currentPath })}
            className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-700"
            title="Create a new folder in this directory"
          >
            <FolderPlus className="h-3.5 w-3.5 text-amber-400" />
            <span>New Folder</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onSelect(currentPath);
                onClose();
              }}
              className="rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
            >
              Select Folder
            </button>
          </div>
        </div>
      </div>

      {/* Right-Click Context Menu */}
      {menu && (
        <div
          ref={menuRef}
          role="menu"
          style={{ left: menuPos.left, top: menuPos.top }}
          className="fixed z-[70] w-52 rounded-lg border border-zinc-700 bg-zinc-900 py-1 shadow-2xl"
          onContextMenu={(e) => e.preventDefault()}
        >
          {menu.kind === "blank" ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setMenu(null);
                  setPrompt({ kind: "new_folder", parentDir: currentPath });
                }}
                className={itemBtn}
              >
                <FolderPlus className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>New Folder…</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenu(null);
                  setPrompt({ kind: "new_folder", parentDir: currentPath, enterAfter: true });
                }}
                className={itemBtn}
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>New Folder &amp; Open</span>
              </button>
              {divider}
              <button
                type="button"
                onClick={() => {
                  reloadList();
                  setMenu(null);
                }}
                className={itemBtn}
              >
                <RefreshCw className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setExcludeHidden((v) => !v);
                  setMenu(null);
                }}
                className={`${itemBtn} justify-between`}
              >
                <span className="flex items-center gap-2.5">
                  <EyeOff className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <span>Exclude hidden</span>
                </span>
                {excludeHidden && <Check className="h-3.5 w-3.5 text-amber-400" />}
              </button>
              {isDesktop && (
                <>
                  {divider}
                  <button
                    type="button"
                    onClick={() => {
                      void openTerminalHere(currentPath);
                      setMenu(null);
                    }}
                    className={itemBtn}
                  >
                    <Terminal className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span>Open Terminal Here</span>
                  </button>
                </>
              )}
              {divider}
              <button
                type="button"
                onClick={() => {
                  setMenu(null);
                  onSelect(currentPath);
                  onClose();
                }}
                className={itemBtn}
              >
                <Check className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>Select This Folder</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setCurrentPath(menu.entry.path);
                  setMenu(null);
                }}
                className={itemBtn}
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>Open</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = menu.entry.path;
                  setMenu(null);
                  onSelect(target);
                  onClose();
                }}
                className={itemBtn}
              >
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>Select This Folder</span>
              </button>
              {divider}
              <button
                type="button"
                onClick={() => {
                  const parentDir = menu.entry.path;
                  setMenu(null);
                  setPrompt({ kind: "new_folder", parentDir, enterAfter: true });
                }}
                className={itemBtn}
              >
                <FolderPlus className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>New Subfolder…</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const entry = menu.entry;
                  setMenu(null);
                  setPrompt({ kind: "rename", entry });
                }}
                className={itemBtn}
              >
                <Pencil className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                <span>Rename…</span>
              </button>
              {divider}
              <button
                type="button"
                onClick={() => {
                  const entry = menu.entry;
                  setMenu(null);
                  void handleDeleteFolder(entry);
                }}
                className={`${itemBtn} text-rose-300 hover:bg-rose-500/15 hover:text-rose-200`}
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>{platform.supports_trash ? "Move to Trash" : "Delete"}</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* New Folder / Rename Prompt (layered above picker modal) */}
      {prompt && (
        <div className="fixed inset-0 z-[80]">
          {prompt.kind === "new_folder" ? (
            <PromptDialog
              title={prompt.enterAfter ? "New Folder & Open" : "New Folder"}
              label={`Create inside ${prompt.parentDir}`}
              initialValue="New Folder"
              placeholder="New Folder"
              confirmLabel={prompt.enterAfter ? "Create & Open" : "Create"}
              selectMode="all"
              onConfirm={(name) =>
                void handleCreateFolder(prompt.parentDir, name, prompt.enterAfter)
              }
              onClose={() => setPrompt(null)}
            />
          ) : (
            <PromptDialog
              title="Rename Folder"
              label="New folder name"
              initialValue={prompt.entry.name}
              confirmLabel="Rename"
              selectMode="all"
              onConfirm={(name) => void handleRenameFolder(prompt.entry, name)}
              onClose={() => setPrompt(null)}
            />
          )}
        </div>
      )}
    </div>
  );
};
