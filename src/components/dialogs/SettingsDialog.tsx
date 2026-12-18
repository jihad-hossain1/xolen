import React from "react";
import { Eye, Settings, Trash2, X } from "lucide-react";
import { useXplorarStore } from "../../store/useXplorarStore";
import { ipc, isTauriRuntime } from "../../lib/ipc";

interface SettingsDialogProps {
  onClose: () => void;
}

const ALL_TOOLBAR_BUTTONS = [
  { id: "copy", label: "Copy →" },
  { id: "move", label: "Move →" },
  { id: "new_folder", label: "New Folder" },
  { id: "new_file", label: "New File" },
  { id: "rename", label: "Rename" },
  { id: "batch_rename", label: "Batch Rename" },
  { id: "zip", label: "Compress ZIP" },
  { id: "delete", label: "Trash" },
  { id: "search", label: "Search" },
  { id: "swap", label: "Swap Panes" },
  { id: "refresh", label: "Refresh" },
];

export const SettingsDialog: React.FC<SettingsDialogProps> = ({ onClose }) => {
  const config = useXplorarStore((s) => s.config);
  const removeFavorite = useXplorarStore((s) => s.removeFavorite);
  const unhideAllFolders = useXplorarStore((s) => s.unhideAllFolders);

  const toggleToolbarBtn = async (id: string) => {
    const exists = config.toolbar_buttons.includes(id);
    const nextBtns = exists
      ? config.toolbar_buttons.filter((b) => b !== id)
      : [...config.toolbar_buttons, id];
    const nextCfg = { ...config, toolbar_buttons: nextBtns };
    useXplorarStore.setState({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-amber-400" />
            <span className="font-semibold text-zinc-100">Settings &amp; Toolbar Customizer</span>
          </div>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
          {/* Center Toolbar Buttons */}
          <div>
            <h3 className="mb-2 font-semibold text-zinc-200">Center Action Bar Buttons</h3>
            <div className="grid grid-cols-3 gap-2">
              {ALL_TOOLBAR_BUTTONS.map((btn) => {
                const enabled = config.toolbar_buttons.includes(btn.id);
                return (
                  <label
                    key={btn.id}
                    className={`flex cursor-pointer items-center gap-2 rounded border px-2.5 py-1.5 ${
                      enabled
                        ? "border-amber-500/50 bg-amber-500/10 text-zinc-100"
                        : "border-zinc-800 bg-zinc-950 text-zinc-400"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={() => void toggleToolbarBtn(btn.id)}
                      className="accent-amber-500"
                    />
                    <span>{btn.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {/* Favorites */}
          <div>
            <h3 className="mb-2 font-semibold text-zinc-200">
              Pinned Favorites ({config.favorites.length})
            </h3>
            <div className="space-y-1">
              {config.favorites.map((fav) => (
                <div
                  key={fav.path}
                  className="flex items-center justify-between rounded bg-zinc-950 px-2.5 py-1.5"
                >
                  <div className="truncate">
                    <span className="font-medium text-zinc-200">{fav.label}</span>{" "}
                    <span className="font-mono text-zinc-500">{fav.path}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeFavorite(fav.path)}
                    className="rounded p-1 text-rose-400 hover:bg-rose-500/20"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Hidden Folders */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="font-semibold text-zinc-200">
                Hidden Folders ({config.hidden_paths.length})
              </h3>
              {config.hidden_paths.length > 0 && (
                <button
                  type="button"
                  onClick={() => void unhideAllFolders()}
                  className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
                >
                  <Eye className="h-3 w-3" />
                  Unhide All
                </button>
              )}
            </div>
            {config.hidden_paths.length === 0 ? (
              <p className="text-zinc-500">No folders hidden.</p>
            ) : (
              <div className="space-y-1">
                {config.hidden_paths.map((p) => (
                  <div key={p} className="truncate rounded bg-zinc-950 px-2.5 py-1 font-mono text-zinc-400">
                    {p}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end border-t border-zinc-800 px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
