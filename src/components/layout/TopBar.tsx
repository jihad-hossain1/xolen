import React, { useEffect, useRef, useState } from "react";
import {
  ArrowDownAZ,
  ArrowUpAZ,
  Check,
  Columns2,
  Eye,
  EyeOff,
  FolderKanban,
  GitBranch,
  Globe,
  HardDrive,
  Lock,
  Package,
  Palette,
  Search,
  Settings,
  ShieldAlert,
  ShieldOff,
  Square,
  Terminal,
  Wifi,
} from "lucide-react";
import { useXplorarStore } from "../../store/useXplorarStore";
import { normalizeThemeId, THEME_OPTIONS } from "../../lib/themes";
import type { SortField } from "../../types/vfs";

interface TopBarProps {
  onOpenSearch: () => void;
  onOpenDiskMap: () => void;
  onOpenVault: () => void;
  onOpenApps: () => void;
  onOpenGit: () => void;
  onOpenNetwork: () => void;
  onOpenSsh: () => void;
  onOpenWebServer: () => void;
  onOpenSettings: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onOpenSearch,
  onOpenDiskMap,
  onOpenVault,
  onOpenApps,
  onOpenGit,
  onOpenNetwork,
  onOpenSsh,
  onOpenWebServer,
  onOpenSettings,
}) => {
  const activePane = useXplorarStore((s) => s.activePane);
  const pane = useXplorarStore((s) => s.panes[s.activePane]);
  const config = useXplorarStore((s) => s.config);
  const platform = useXplorarStore((s) => s.platform);
  const navigateRoot = useXplorarStore((s) => s.navigateRoot);
  const toggleShowHidden = useXplorarStore((s) => s.toggleShowHidden);
  const toggleRootMode = useXplorarStore((s) => s.toggleRootMode);
  const toggleDualPane = useXplorarStore((s) => s.toggleDualPane);
  const setSort = useXplorarStore((s) => s.setSort);
  const setTheme = useXplorarStore((s) => s.setTheme);

  const [pathInput, setPathInput] = useState(pane.rootPath);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const activeTheme = normalizeThemeId(config.theme);
  const dualPane = config.dual_pane ?? true;

  useEffect(() => {
    setPathInput(pane.rootPath);
  }, [pane.rootPath]);

  useEffect(() => {
    if (!showThemeMenu) return;
    const onOutside = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setShowThemeMenu(false);
      }
    };
    window.addEventListener("mousedown", onOutside);
    return () => window.removeEventListener("mousedown", onOutside);
  }, [showThemeMenu]);

  const handleSubmitPath = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pathInput.trim();
    if (trimmed) {
      void navigateRoot(activePane, trimmed);
    }
  };

  return (
    <header className="flex items-center gap-2 border-b border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs">
      <div className="flex items-center gap-1.5 font-semibold tracking-tight text-amber-400">
        <FolderKanban className="h-4 w-4" />
        <span>Linux Xplorar</span>
      </div>

      {dualPane && (
        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-400">
          {activePane} pane
        </span>
      )}

      <form onSubmit={handleSubmitPath} className="flex-1">
        <input
          type="text"
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          placeholder="/path/to/folder"
          className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 font-mono text-xs text-zinc-100 outline-none focus:border-amber-500"
        />
      </form>

      <div className="flex items-center gap-1">
        <select
          value={config.sort_field}
          onChange={(e) => void setSort(e.target.value as SortField, config.sort_order)}
          className="rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-xs text-zinc-200 outline-none focus:border-amber-500"
          title="Sort field"
        >
          <option value="name">Sort: Name</option>
          <option value="size">Sort: Size</option>
          <option value="modified">Sort: Modified</option>
          <option value="extension">Sort: Type</option>
        </select>

        <button
          type="button"
          onClick={() =>
            void setSort(config.sort_field, config.sort_order === "asc" ? "desc" : "asc")
          }
          className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-200 hover:bg-zinc-700"
          title={`Sort order: ${config.sort_order.toUpperCase()}`}
        >
          {config.sort_order === "asc" ? (
            <ArrowDownAZ className="h-3.5 w-3.5" />
          ) : (
            <ArrowUpAZ className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => void toggleShowHidden()}
          className={`flex items-center gap-1 rounded border px-2 py-1 ${
            config.show_hidden
              ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
              : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
          }`}
          title="Toggle hidden files and folders (Ctrl+H)"
        >
          {config.show_hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          <span>Hidden</span>
        </button>

        {platform.supports_root && (
          <button
            type="button"
            onClick={() => void toggleRootMode()}
            className={`flex items-center gap-1 rounded border px-2 py-1 ${
              config.root_mode
                ? "border-red-500/70 bg-red-500/20 text-red-300"
                : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
            }`}
            title="Toggle pkexec Root Mode for elevated operations"
          >
            {config.root_mode ? (
              <ShieldAlert className="h-3.5 w-3.5" />
            ) : (
              <ShieldOff className="h-3.5 w-3.5" />
            )}
            <span>Root</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenSearch}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
          title="Search files (Ctrl+F)"
        >
          <Search className="h-3.5 w-3.5" />
          <span>Search</span>
        </button>

        <button
          type="button"
          onClick={onOpenDiskMap}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-amber-300 hover:bg-zinc-700"
          title="Disk Map space analyzer"
        >
          <HardDrive className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Disk Map</span>
        </button>

        <button
          type="button"
          onClick={onOpenVault}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-emerald-300 hover:bg-zinc-700"
          title="Encrypted Vault"
        >
          <Lock className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">Vault</span>
        </button>

        {platform.supports_app_manager && (
          <button
            type="button"
            onClick={onOpenApps}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-sky-300 hover:bg-zinc-700"
            title="Linux Application Manager"
          >
            <Package className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Apps</span>
          </button>
        )}

        {platform.supports_git && (
          <button
            type="button"
            onClick={onOpenGit}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-orange-300 hover:bg-zinc-700"
            title="Inspect Git repository"
          >
            <GitBranch className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Git</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenNetwork}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-cyan-300 hover:bg-zinc-700"
          title="Network & Cloud Storage (FTP/SFTP/SMB/WebDAV/DLNA/Cloud)"
        >
          <Globe className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">Net</span>
        </button>

        {platform.supports_ssh && (
          <button
            type="button"
            onClick={onOpenSsh}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-emerald-300 hover:bg-zinc-700"
            title="Built-in SSH Shell"
          >
            <Terminal className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">SSH</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenWebServer}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-amber-300 hover:bg-zinc-700"
          title="WiFi / LAN Web File Server"
        >
          <Wifi className="h-3.5 w-3.5" />
          <span className="hidden xl:inline">LAN</span>
        </button>

        <button
          type="button"
          onClick={() => void toggleDualPane()}
          className={`rounded border p-1 ${
            dualPane
              ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
              : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
          }`}
          title={dualPane ? "Switch to Single-Pane view (Ctrl+\\)" : "Switch to Two-Panel view (Ctrl+\\)"}
        >
          {dualPane ? <Columns2 className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}
        </button>

        <div ref={themeMenuRef} className="relative">
          <button
            type="button"
            onClick={() => setShowThemeMenu((v) => !v)}
            className="rounded border border-zinc-700 bg-zinc-800 p-1 text-amber-400 hover:bg-zinc-700"
            title="Switch Theme"
          >
            <Palette className="h-3.5 w-3.5" />
          </button>

          {showThemeMenu && (
            <div className="absolute right-0 top-8 z-50 w-52 rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-2xl">
              <div className="border-b border-zinc-800 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Theme
              </div>
              {THEME_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    void setTheme(t.id);
                    setShowThemeMenu(false);
                  }}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-zinc-800 ${
                    activeTheme === t.id ? "text-amber-400 font-semibold" : "text-zinc-200"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    <span className="flex items-center gap-0.5">
                      <span
                        style={{ backgroundColor: t.swatches[0] }}
                        className="h-2.5 w-2.5 rounded-full border border-zinc-600"
                      />
                      <span
                        style={{ backgroundColor: t.swatches[2] }}
                        className="h-2.5 w-2.5 rounded-full border border-zinc-600"
                      />
                    </span>
                    <span>{t.name}</span>
                  </span>
                  {activeTheme === t.id && <Check className="h-3.5 w-3.5" />}
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenSettings}
          className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
          title="Settings & Toolbar Customizer"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
};
