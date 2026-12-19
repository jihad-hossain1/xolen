import React from "react";
import { Check, Columns2, Eye, Palette, Settings, Trash2, X } from "lucide-react";
import { useXplorarStore } from "../../store/useXplorarStore";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { normalizeThemeId, resolveTheme, THEME_OPTIONS } from "../../lib/themes";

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
  const setTheme = useXplorarStore((s) => s.setTheme);
  const setDualPane = useXplorarStore((s) => s.setDualPane);
  const removeFavorite = useXplorarStore((s) => s.removeFavorite);
  const unhideAllFolders = useXplorarStore((s) => s.unhideAllFolders);
  const activeTheme = normalizeThemeId(config.theme);
  const resolvedTheme = resolveTheme(activeTheme);
  const dualPane = config.dual_pane ?? true;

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
          {/* Appearance & Theme Picker */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 font-semibold text-zinc-200">
                <Palette className="h-3.5 w-3.5 text-amber-400" />
                <span>Appearance &amp; Theme</span>
              </h3>
              {activeTheme === "system" && (
                <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                  System currently: {resolvedTheme === "light" ? "Light" : "Dark"}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {THEME_OPTIONS.map((t) => {
                const isSelected = activeTheme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => void setTheme(t.id)}
                    className={`flex flex-col gap-1.5 rounded-md border p-2.5 text-left transition-colors ${
                      isSelected
                        ? "border-amber-500 bg-amber-500/10"
                        : "border-zinc-800 bg-zinc-950 hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {t.swatches.map((hex, i) => (
                          <span
                            key={i}
                            style={{ backgroundColor: hex }}
                            className="h-3.5 w-3.5 rounded-full border border-zinc-600/60"
                          />
                        ))}
                      </div>
                      {isSelected && <Check className="h-3.5 w-3.5 text-amber-400" />}
                    </div>
                    <div className="font-semibold text-zinc-100">{t.name}</div>
                    <div className="line-clamp-2 text-[10px] text-zinc-400">{t.description}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Layout — Two-Panel View */}
          <div>
            <h3 className="mb-2 flex items-center gap-1.5 font-semibold text-zinc-200">
              <Columns2 className="h-3.5 w-3.5 text-amber-400" />
              <span>Workspace Layout</span>
            </h3>
            <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2.5">
              <div>
                <div className="font-semibold text-zinc-100">Two-Panel (Dual-Pane) View</div>
                <div className="text-[11px] text-zinc-400">
                  Show two folder trees side-by-side for direct pane-to-pane copy/move (Shortcut: Ctrl+\)
                </div>
              </div>
              <input
                type="checkbox"
                checked={dualPane}
                onChange={(e) => void setDualPane(e.target.checked)}
                className="h-4 w-4 cursor-pointer accent-amber-500"
              />
            </label>
          </div>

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
