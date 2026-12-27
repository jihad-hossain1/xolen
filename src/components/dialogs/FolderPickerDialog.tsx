import React, { useEffect, useState } from "react";
import { CornerLeftUp, Folder, HardDrive, Home, ShieldAlert, X } from "lucide-react";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { parentPath, splitPathBreadcrumbs } from "../../lib/format";
import { useXolenStore } from "../../store/useXolenStore";
import { EntryIcon } from "../common/EntryIcon";
import type { VfsEntry } from "../../types/vfs";

interface FolderPickerDialogProps {
  title?: string;
  initialPath: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}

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
  const pushToast = useXolenStore((s) => s.pushToast);

  const [currentPath, setCurrentPath] = useState(initialPath || homeDir);
  const [excludeHidden, setExcludeHidden] = useState(true);
  const [folders, setFolders] = useState<VfsEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isElevated, setIsElevated] = useState(false);
  const [elevating, setElevating] = useState(false);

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
  }, [currentPath, excludeHidden]);

  const upPath = parentPath(currentPath);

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
            title={panes.left.rootPath}
          >
            Left Pane
          </button>
          <button
            type="button"
            onClick={() => setCurrentPath(panes.right.rootPath)}
            className="rounded bg-zinc-800 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
            title={panes.right.rootPath}
          >
            Right Pane
          </button>
          {drives.map((d) => (
            <button
              key={`${d.device_path}-${d.mount_point}`}
              type="button"
              onClick={() => setCurrentPath(d.mount_point)}
              className="flex items-center gap-1 rounded bg-zinc-800 px-2 py-0.5 text-zinc-300 hover:bg-zinc-700"
              title={d.mount_point}
            >
              <HardDrive className="h-3 w-3 text-sky-400" />
              <span>{d.label}</span>
            </button>
          ))}
        </div>

        {/* Current path bar */}
        <div className="flex items-center gap-1.5 border-b border-zinc-800 bg-zinc-950/60 px-3 py-1.5 text-xs">
          <button
            type="button"
            onClick={() => setCurrentPath(upPath)}
            disabled={upPath === currentPath}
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

        {/* Directory list */}
        <div className="flex-1 overflow-y-auto bg-zinc-950 p-2 text-xs">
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
                        {elevating
                          ? "Opening UAC prompt..."
                          : "Restart as Administrator (UAC)"}
                      </button>
                    </div>
                  )}
                  {isPermissionError && platform.supports_root && !isElevated && (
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
            <div className="p-3 text-zinc-500">No subfolders in this directory.</div>
          ) : (
            <div className="space-y-0.5">
              {folders.map((dir) => (
                <button
                  key={dir.path}
                  type="button"
                  onClick={() => setCurrentPath(dir.path)}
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
        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-900 px-4 py-2.5 text-xs">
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
  );
};
