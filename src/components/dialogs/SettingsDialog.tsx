import React, { useEffect, useState } from "react";
import {
  Archive,
  Check,
  Columns2,
  Eye,
  Folder,
  Info,
  LayoutGrid,
  Palette,
  Settings,
  SlidersHorizontal,
  Star,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { useXolenStore } from "../../store/useXolenStore";
import { AboutTab } from "./AboutTab";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { ICON_STYLE_OPTIONS, normalizeIconStyle } from "../../lib/iconStyles";
import { normalizeThemeId, resolveTheme, THEME_OPTIONS } from "../../lib/themes";
import { EntryIcon } from "../common/EntryIcon";
import {
  GROUP_BY_OPTIONS,
  normalizeGroupBy,
  normalizeViewMode,
  VIEW_MODE_OPTIONS,
} from "../../lib/viewModes";
import type {
  ArchiveCompressionLevel,
  ArchiveEncryptionMode,
  ArchiveFormatMode,
  ArchiveToolStatus,
  CheckboxMode,
  GroupByMode,
  TerminalLaunchMode,
  ViewModeStyle,
} from "../../types/vfs";

interface SettingsDialogProps {
  onClose: () => void;
}

type SettingsTab = "appearance" | "view" | "archives" | "toolbar" | "favorites" | "about";

const ALL_TOOLBAR_BUTTONS = [
  { id: "copy", label: "Copy →" },
  { id: "move", label: "Move →" },
  { id: "new_folder", label: "New Folder" },
  { id: "new_file", label: "New File" },
  { id: "rename", label: "Rename" },
  { id: "batch_rename", label: "Batch Rename" },
  { id: "zip", label: "Compress" },
  { id: "delete", label: "Trash" },
  { id: "search", label: "Search" },
  { id: "swap", label: "Swap Panes" },
  { id: "refresh", label: "Refresh" },
];

const CHECKBOX_MODE_OPTIONS: { id: CheckboxMode; label: string; description: string }[] = [
  {
    id: "on_select",
    label: "On hover / when selected",
    description: "Hidden by default. Shows when hovering a row or once any item is selected.",
  },
  {
    id: "always",
    label: "Always show",
    description: "Keep selection checkboxes visible on every file and folder.",
  },
  {
    id: "never",
    label: "Never show",
    description: "Hide checkboxes (select items via right-click Mark menu).",
  },
];

const TABS: { id: SettingsTab; label: string; icon: React.ReactNode }[] = [
  { id: "appearance", label: "Appearance", icon: <Palette className="h-3.5 w-3.5" /> },
  { id: "view", label: "View & Layout", icon: <LayoutGrid className="h-3.5 w-3.5" /> },
  { id: "archives", label: "Archives", icon: <Archive className="h-3.5 w-3.5" /> },
  { id: "toolbar", label: "Toolbar", icon: <SlidersHorizontal className="h-3.5 w-3.5" /> },
  { id: "favorites", label: "Favorites & Hidden", icon: <Star className="h-3.5 w-3.5" /> },
  { id: "about", label: "About", icon: <Info className="h-3.5 w-3.5" /> },
];

export const SettingsDialog: React.FC<SettingsDialogProps> = ({ onClose }) => {
  const config = useXolenStore((s) => s.config);
  const platform = useXolenStore((s) => s.platform);
  const setTheme = useXolenStore((s) => s.setTheme);
  const setIconStyle = useXolenStore((s) => s.setIconStyle);
  const updateTerminalConfig = useXolenStore((s) => s.updateTerminalConfig);
  const setDualPane = useXolenStore((s) => s.setDualPane);
  const setViewModeStyle = useXolenStore((s) => s.setViewModeStyle);
  const setGroupBy = useXolenStore((s) => s.setGroupBy);
  const setCheckboxMode = useXolenStore((s) => s.setCheckboxMode);
  const toggleCompactView = useXolenStore((s) => s.toggleCompactView);
  const toggleShowExtensions = useXolenStore((s) => s.toggleShowExtensions);
  const toggleShowHidden = useXolenStore((s) => s.toggleShowHidden);
  const updateArchiveConfig = useXolenStore((s) => s.updateArchiveConfig);
  const removeFavorite = useXolenStore((s) => s.removeFavorite);
  const unhideAllFolders = useXolenStore((s) => s.unhideAllFolders);

  const [activeTab, setActiveTab] = useState<SettingsTab>("appearance");
  const [themeFilter, setThemeFilter] = useState<"all" | "dark" | "light">("all");
  const [installedTerminals, setInstalledTerminals] = useState<string[]>([]);
  const [archiveTools, setArchiveTools] = useState<ArchiveToolStatus | null>(null);

  useEffect(() => {
    if (activeTab !== "view" || !isTauriRuntime()) return;
    if (platform.platform === "android" || platform.platform === "ios") return;
    ipc
      .listInstalledTerminals()
      .then(setInstalledTerminals)
      .catch(() => setInstalledTerminals([]));
  }, [activeTab, platform.platform]);

  useEffect(() => {
    if (activeTab !== "archives" || !isTauriRuntime()) return;
    ipc
      .archiveToolStatus()
      .then(setArchiveTools)
      .catch(() => setArchiveTools(null));
  }, [activeTab]);

  const activeTheme = normalizeThemeId(config.theme);
  const activeIconStyle = normalizeIconStyle(config.icon_style);
  const resolvedTheme = resolveTheme(activeTheme);
  const filteredThemes = THEME_OPTIONS.filter((t) => {
    if (themeFilter === "all") return true;
    if (t.id === "system") return true;
    return themeFilter === "light" ? Boolean(t.isLight) : !t.isLight;
  });
  const dualPane = config.dual_pane ?? false;
  const viewMode = normalizeViewMode(config.view_mode);
  const groupBy = normalizeGroupBy(config.group_by);
  const checkboxMode: CheckboxMode = config.checkbox_mode ?? "on_select";
  const compactView = config.compact_view ?? false;
  const showExtensions = config.show_extensions ?? true;
  const terminalMode: TerminalLaunchMode = config.terminal_mode ?? "system";
  const customTerminalCommand = config.custom_terminal_command ?? "";
  const isDesktop = platform.platform !== "android" && platform.platform !== "ios";

  const toggleToolbarBtn = async (id: string) => {
    const exists = config.toolbar_buttons.includes(id);
    const nextBtns = exists
      ? config.toolbar_buttons.filter((b) => b !== id)
      : [...config.toolbar_buttons, id];
    const nextCfg = { ...config, toolbar_buttons: nextBtns };
    useXolenStore.setState({ config: nextCfg });
    if (isTauriRuntime()) await ipc.saveConfig(nextCfg);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-amber-400" />
            <span className="font-semibold text-zinc-100">Settings</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body with left tab bar */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden sm:flex-row">
          <nav className="flex shrink-0 gap-1 overflow-x-auto border-b border-zinc-800 bg-zinc-950/60 p-2 sm:w-48 sm:flex-col sm:border-b-0 sm:border-r">
            {TABS.map((t) => {
              const isActive = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`flex shrink-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                    isActive
                      ? "bg-amber-500/15 font-semibold text-amber-300"
                      : "text-zinc-300 hover:bg-zinc-800/80"
                  }`}
                >
                  <span className={isActive ? "text-amber-400" : "text-zinc-400"}>{t.icon}</span>
                  <span className="whitespace-nowrap">{t.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex-1 space-y-5 overflow-y-auto p-4 text-xs">
            {/* Appearance Tab */}
            {activeTab === "appearance" && (
              <div className="space-y-6">
                {/* Directory & File Icon Styles */}
                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="flex items-center gap-1.5 font-semibold text-zinc-200">
                      <Folder className="h-3.5 w-3.5 text-amber-400" />
                      <span>Directory &amp; File Icon Style</span>
                    </h3>
                    <span className="text-[10px] text-zinc-500">
                      Applies across file panes, SFTP, Disk Map &amp; dialogs
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {ICON_STYLE_OPTIONS.map((opt) => {
                      const isSelected = activeIconStyle === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void setIconStyle(opt.id)}
                          className={`flex flex-col gap-2 rounded-md border p-2.5 text-left transition-colors ${
                            isSelected
                              ? "border-amber-500 bg-amber-500/10"
                              : "border-zinc-800 bg-zinc-950 hover:border-zinc-700"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 rounded bg-zinc-900/90 px-2 py-1">
                              <EntryIcon category="folder" styleOverride={opt.id} className="h-4 w-4" />
                              <EntryIcon category="folder-open" styleOverride={opt.id} className="h-4 w-4" />
                              <EntryIcon category="code" styleOverride={opt.id} className="h-4 w-4" />
                              <EntryIcon category="image" styleOverride={opt.id} className="h-4 w-4" />
                              <EntryIcon category="archive" styleOverride={opt.id} className="h-4 w-4" />
                            </div>
                            {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                          </div>
                          <div>
                            <div className="font-semibold text-zinc-100">{opt.name}</div>
                            <div className="line-clamp-2 text-[10px] text-zinc-400">
                              {opt.description}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Appearance & Theme Presets */}
                <div>
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="flex items-center gap-1.5 font-semibold text-zinc-200">
                        <Palette className="h-3.5 w-3.5 text-amber-400" />
                        <span>Appearance &amp; Theme</span>
                      </h3>
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                        {THEME_OPTIONS.length} presets
                      </span>
                      {activeTheme === "system" && (
                        <span className="rounded bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-400">
                          System: {resolvedTheme === "light" ? "Light" : "Dark"}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
                      {(["all", "dark", "light"] as const).map((f) => (
                        <button
                          key={f}
                          type="button"
                          onClick={() => setThemeFilter(f)}
                          className={`rounded px-2 py-0.5 capitalize transition-colors ${
                            themeFilter === f
                              ? "bg-amber-500 font-semibold text-zinc-950"
                              : "text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          {f}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredThemes.map((t) => {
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
                              {t.id !== "system" && (
                                <span className="ml-1 rounded bg-zinc-800/80 px-1 py-0.2 text-[9px] uppercase text-zinc-400">
                                  {t.isLight ? "Light" : "Dark"}
                                </span>
                              )}
                            </div>
                            {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                          </div>
                          <div className="truncate font-semibold text-zinc-100">{t.name}</div>
                          <div className="line-clamp-2 text-[10px] text-zinc-400">
                            {t.description}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* View & Layout Tab */}
            {activeTab === "view" && (
              <div className="space-y-5">
                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 font-semibold text-zinc-200">
                    <Columns2 className="h-3.5 w-3.5 text-amber-400" />
                    <span>Workspace Layout</span>
                  </h3>
                  <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2.5">
                    <div>
                      <div className="font-semibold text-zinc-100">Two-Panel (Dual-Pane) View</div>
                      <div className="text-[11px] text-zinc-400">
                        Show two folder trees side-by-side for direct copy/move (Shortcut: Ctrl+\)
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

                <div>
                  <h3 className="mb-2 font-semibold text-zinc-200">Selection Checkboxes</h3>
                  <div className="space-y-1.5">
                    {CHECKBOX_MODE_OPTIONS.map((opt) => {
                      const active = checkboxMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void setCheckboxMode(opt.id)}
                          className={`flex w-full items-start justify-between gap-3 rounded-md border px-3 py-2 text-left transition-colors ${
                            active
                              ? "border-amber-500 bg-amber-500/10"
                              : "border-zinc-800 bg-zinc-950 hover:border-zinc-700"
                          }`}
                        >
                          <div>
                            <div className="font-semibold text-zinc-100">{opt.label}</div>
                            <div className="text-[11px] text-zinc-400">{opt.description}</div>
                          </div>
                          {active && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="space-y-1">
                    <span className="font-semibold text-zinc-200">Default View Mode</span>
                    <select
                      value={viewMode}
                      onChange={(e) => void setViewModeStyle(e.target.value as ViewModeStyle)}
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
                    >
                      {VIEW_MODE_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="font-semibold text-zinc-200">Group Items By</span>
                    <select
                      value={groupBy}
                      onChange={(e) => void setGroupBy(e.target.value as GroupByMode)}
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
                    >
                      {GROUP_BY_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div className="space-y-1.5">
                  <h3 className="font-semibold text-zinc-200">Display Options</h3>
                  <label className="flex cursor-pointer items-center justify-between rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2">
                    <span className="text-zinc-200">Compact view</span>
                    <input
                      type="checkbox"
                      checked={compactView}
                      onChange={() => void toggleCompactView()}
                      className="h-4 w-4 accent-amber-500"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2">
                    <span className="text-zinc-200">File name extensions</span>
                    <input
                      type="checkbox"
                      checked={showExtensions}
                      onChange={() => void toggleShowExtensions()}
                      className="h-4 w-4 accent-amber-500"
                    />
                  </label>
                  <label className="flex cursor-pointer items-center justify-between rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2">
                    <span className="text-zinc-200">Hidden items</span>
                    <input
                      type="checkbox"
                      checked={config.show_hidden}
                      onChange={() => void toggleShowHidden()}
                      className="h-4 w-4 accent-amber-500"
                    />
                  </label>
                </div>

                {isDesktop && (
                  <div className="space-y-2.5 border-t border-zinc-800 pt-4">
                    <h3 className="flex items-center gap-1.5 font-semibold text-zinc-200">
                      <Terminal className="h-3.5 w-3.5 text-amber-400" />
                      <span>Open Terminal Here</span>
                    </h3>
                    <div className="space-y-1.5">
                      {(
                        [
                          {
                            id: "system",
                            label: "System Default Terminal (Recommended)",
                            description:
                              platform.platform === "windows"
                                ? "Opens Windows Terminal (wt), PowerShell, or Command Prompt in the folder."
                                : "Opens your Linux default terminal ($TERMINAL, GNOME, Konsole, Kitty, Alacritty, etc.) in the folder.",
                          },
                          {
                            id: "builtin",
                            label: "Built-in XOLEN Terminal",
                            description:
                              "Opens a local shell tab inside XOLEN's integrated SSH Workspace directly in that folder.",
                          },
                          {
                            id: "custom",
                            label: "Custom Terminal Command",
                            description:
                              "Launch a specific terminal binary and optional arguments. Use {dir} for the folder path.",
                          },
                        ] as { id: TerminalLaunchMode; label: string; description: string }[]
                      ).map((opt) => {
                        const active = terminalMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => void updateTerminalConfig({ terminal_mode: opt.id })}
                            className={`flex w-full items-start justify-between gap-3 rounded-md border px-3 py-2 text-left transition-colors ${
                              active
                                ? "border-amber-500 bg-amber-500/10"
                                : "border-zinc-800 bg-zinc-950 hover:border-zinc-700"
                            }`}
                          >
                            <div>
                              <div className="font-semibold text-zinc-100">{opt.label}</div>
                              <div className="text-[11px] text-zinc-400">{opt.description}</div>
                            </div>
                            {active && <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />}
                          </button>
                        );
                      })}
                    </div>

                    {terminalMode === "custom" && (
                      <div className="space-y-2 rounded-md border border-zinc-800 bg-zinc-950/70 p-3">
                        <label className="block space-y-1 text-[11px] text-zinc-400">
                          <span>Custom command template</span>
                          <input
                            type="text"
                            value={customTerminalCommand}
                            onChange={(e) =>
                              void updateTerminalConfig({ custom_terminal_command: e.target.value })
                            }
                            placeholder={
                              platform.platform === "windows"
                                ? "wt -d {dir}"
                                : "alacritty --working-directory {dir}"
                            }
                            className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:border-amber-500"
                          />
                        </label>
                        {installedTerminals.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[10px] text-zinc-500">Detected:</span>
                            {installedTerminals.map((bin) => (
                              <button
                                key={bin}
                                type="button"
                                onClick={() =>
                                  void updateTerminalConfig({ custom_terminal_command: bin })
                                }
                                className={`rounded border px-2 py-0.5 font-mono text-[10px] transition ${
                                  customTerminalCommand === bin
                                    ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                                    : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                                }`}
                              >
                                {bin}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Archives Tab */}
            {activeTab === "archives" && (
              <div className="space-y-5">
                <div>
                  <h3 className="mb-2 flex items-center gap-1.5 font-semibold text-zinc-200">
                    <Archive className="h-3.5 w-3.5 text-amber-400" />
                    <span>Archive &amp; Compression Defaults</span>
                  </h3>
                  <p className="mb-3 text-[11px] text-zinc-400">
                    Passwords are never stored in config.json; you will be prompted when compressing
                    or extracting encrypted archives.
                  </p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1">
                      <span className="font-semibold text-zinc-200">Default Format</span>
                      <select
                        value={config.archive_default_format ?? "zip"}
                        onChange={(e) =>
                          void updateArchiveConfig({
                            archive_default_format: e.target.value as ArchiveFormatMode,
                          })
                        }
                        className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
                      >
                        <option value="zip">ZIP (native AES-256)</option>
                        <option value="rar">RAR (requires rar CLI)</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="font-semibold text-zinc-200">Compression Level</span>
                      <select
                        value={config.archive_compression_level ?? "normal"}
                        onChange={(e) =>
                          void updateArchiveConfig({
                            archive_compression_level: e.target.value as ArchiveCompressionLevel,
                          })
                        }
                        className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
                      >
                        <option value="store">Store (No compression)</option>
                        <option value="fast">Fast</option>
                        <option value="normal">Normal (Balanced)</option>
                        <option value="best">Best (Smallest)</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="font-semibold text-zinc-200">Default Encryption</span>
                      <select
                        value={config.archive_default_encryption ?? "none"}
                        onChange={(e) =>
                          void updateArchiveConfig({
                            archive_default_encryption: e.target.value as ArchiveEncryptionMode,
                          })
                        }
                        className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
                      >
                        <option value="none">None</option>
                        <option value="aes256">Password protected (AES-256 / RAR -hp)</option>
                      </select>
                    </label>
                  </div>
                </div>

                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2.5">
                  <div>
                    <div className="font-semibold text-zinc-100">Extract into subfolder</div>
                    <div className="text-[11px] text-zinc-400">
                      Create a folder named after the archive when extracting to the opposite pane.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.archive_extract_subfolder ?? false}
                    onChange={(e) =>
                      void updateArchiveConfig({ archive_extract_subfolder: e.target.checked })
                    }
                    className="h-4 w-4 cursor-pointer accent-amber-500"
                  />
                </label>

                <div>
                  <h4 className="mb-2 font-semibold text-zinc-200">System CLI Tool Status</h4>
                  <div className="grid grid-cols-3 gap-2 text-[11px]">
                    {[
                      { label: "rar (create)", ok: archiveTools?.rar_available ?? false },
                      { label: "unrar (extract)", ok: archiveTools?.unrar_available ?? false },
                      { label: "7z (fallback)", ok: archiveTools?.sevenz_available ?? false },
                    ].map((tool) => (
                      <div
                        key={tool.label}
                        className="flex flex-col gap-1 rounded border border-zinc-800 bg-zinc-950 px-2.5 py-2"
                      >
                        <span className="font-medium text-zinc-200">{tool.label}</span>
                        <span className={tool.ok ? "text-emerald-400" : "text-zinc-500"}>
                          {tool.ok ? "Installed" : "Not detected"}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Toolbar Tab */}
            {activeTab === "toolbar" && (
              <div>
                <h3 className="mb-2 font-semibold text-zinc-200">Center Action Bar Buttons</h3>
                <p className="mb-3 text-[11px] text-zinc-400">
                  Choose which quick actions appear on the center toolbar between panes.
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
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
            )}

            {/* Favorites & Hidden Tab */}
            {activeTab === "favorites" && (
              <div className="space-y-5">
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
                        <div
                          key={p}
                          className="truncate rounded bg-zinc-950 px-2.5 py-1 font-mono text-zinc-400"
                        >
                          {p}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === "about" && <AboutTab />}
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
  );
};
