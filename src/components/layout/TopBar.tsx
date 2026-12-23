import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Columns2,
  Eye,
  EyeOff,
  FolderKanban,
  FolderOpen,
  GitBranch,
  Globe,
  HardDrive,
  Lock,
  Maximize2,
  MoreHorizontal,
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
import { ViewSortMenus } from "./ViewSortMenus";
import { FolderPickerDialog } from "../dialogs/FolderPickerDialog";

interface TopBarProps {
  onOpenSearch: () => void;
  onOpenDiskMap: () => void;
  onOpenVault: () => void;
  onOpenApps: () => void;
  onOpenGit: () => void;
  onOpenNetwork: () => void;
  onOpenSshQuickConnect: () => void;
  onOpenSshWorkspace: () => void;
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
  onOpenSshQuickConnect,
  onOpenSshWorkspace,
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
  const setTheme = useXplorarStore((s) => s.setTheme);

  const [pathInput, setPathInput] = useState(pane.rootPath);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [showSshMenu, setShowSshMenu] = useState(false);
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const sshMenuRef = useRef<HTMLDivElement>(null);
  const activeTheme = normalizeThemeId(config.theme);
  const dualPane = config.dual_pane ?? true;

  useEffect(() => {
    setPathInput(pane.rootPath);
  }, [pane.rootPath]);

  useEffect(() => {
    if (!showThemeMenu && !showToolsMenu && !showSshMenu) return;
    const onOutside = (e: MouseEvent) => {
      if (themeMenuRef.current && !themeMenuRef.current.contains(e.target as Node)) {
        setShowThemeMenu(false);
      }
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setShowToolsMenu(false);
      }
      if (sshMenuRef.current && !sshMenuRef.current.contains(e.target as Node)) {
        setShowSshMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowThemeMenu(false);
        setShowToolsMenu(false);
        setShowSshMenu(false);
      }
    };
    window.addEventListener("mousedown", onOutside);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onOutside);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [showThemeMenu, showToolsMenu, showSshMenu]);

  const handleSubmitPath = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = pathInput.trim();
    if (trimmed) {
      void navigateRoot(activePane, trimmed);
    }
  };

  return (
    <header className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs md:flex-nowrap md:gap-2 md:px-3">
      <div className="flex shrink-0 items-center gap-1.5 font-semibold tracking-tight text-amber-400">
        <FolderKanban className="h-4 w-4" />
        <span className="whitespace-nowrap">Linux Xplorar</span>
      </div>

      {dualPane && (
        <span className="hidden rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium uppercase text-zinc-400 md:inline">
          {activePane} pane
        </span>
      )}

      {/* Full-width second row on mobile, inline flex-1 on desktop */}
      <form
        onSubmit={handleSubmitPath}
        className="order-last flex w-full items-center gap-1 md:order-none md:w-auto md:flex-1"
      >
        <input
          type="text"
          value={pathInput}
          onChange={(e) => setPathInput(e.target.value)}
          placeholder="/path/to/folder"
          className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 font-mono text-xs text-zinc-100 outline-none focus:border-amber-500"
        />
        <button
          type="button"
          onClick={() => setShowFolderPicker(true)}
          className="shrink-0 rounded border border-zinc-700 bg-zinc-800 p-1.5 text-amber-400 hover:bg-zinc-700 md:p-1"
          title="Select directory"
        >
          <FolderOpen className="h-3.5 w-3.5" />
        </button>
      </form>

      {showFolderPicker && (
        <FolderPickerDialog
          title="Select Directory"
          initialPath={pathInput.trim() || pane.rootPath}
          onSelect={(selected) => void navigateRoot(activePane, selected)}
          onClose={() => setShowFolderPicker(false)}
        />
      )}

      <div className="ml-auto flex shrink-0 items-center gap-1 md:ml-0">
        <ViewSortMenus />

        <button
          type="button"
          onClick={() => void toggleShowHidden()}
          className={`flex items-center gap-1 rounded border p-1.5 md:px-2 md:py-1 ${
            config.show_hidden
              ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
              : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
          }`}
          title="Toggle hidden files and folders (Ctrl+H)"
        >
          {config.show_hidden ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
          <span className="hidden md:inline">Hidden</span>
        </button>

        {platform.supports_root && (
          <button
            type="button"
            onClick={() => void toggleRootMode()}
            className={`hidden items-center gap-1 rounded border px-2 py-1 md:flex ${
              config.root_mode
                ? "border-red-500/70 bg-red-500/20 text-red-300"
                : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
            }`}
            title={
              config.root_mode
                ? "Root session unlocked — click to lock and clear password from memory"
                : "Unlock Root Mode (prompts once per app session)"
            }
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
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-200 hover:bg-zinc-700 md:px-2 md:py-1"
          title="Search files (Ctrl+F)"
        >
          <Search className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Search</span>
        </button>

        {/* Desktop inline tool buttons */}
        <div className="hidden items-center gap-1 md:flex">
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
            <div ref={sshMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowSshMenu((v) => !v);
                  setShowThemeMenu(false);
                  setShowToolsMenu(false);
                }}
                aria-haspopup="menu"
                aria-expanded={showSshMenu}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-emerald-300 hover:bg-zinc-700"
                title="Built-in SSH Shell"
              >
                <Terminal className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">SSH</span>
                <ChevronDown className="h-3 w-3 opacity-75" />
              </button>

              {showSshMenu && (
                <div
                  role="menu"
                  className="absolute right-0 top-8 z-50 w-48 rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowSshMenu(false);
                      onOpenSshQuickConnect();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                  >
                    <Terminal className="h-3.5 w-3.5 text-amber-400" />
                    <span>Quick Connect</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowSshMenu(false);
                      onOpenSshWorkspace();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                  >
                    <Maximize2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Open SSH Workspace</span>
                  </button>
                </div>
              )}
            </div>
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
        </div>

        {/* Mobile Tools Overflow Dropdown */}
        <div ref={toolsMenuRef} className="relative md:hidden">
          <button
            type="button"
            onClick={() => {
              setShowToolsMenu((v) => !v);
              setShowThemeMenu(false);
              setShowSshMenu(false);
            }}
            className="rounded border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-200 hover:bg-zinc-700"
            title="Tools"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>

          {showToolsMenu && (
            <div className="absolute right-0 top-8 z-50 w-48 rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-2xl">
              <div className="px-3 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Tools
              </div>
              <button
                type="button"
                onClick={() => {
                  onOpenDiskMap();
                  setShowToolsMenu(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
              >
                <HardDrive className="h-3.5 w-3.5 text-amber-400" />
                Disk Map
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenVault();
                  setShowToolsMenu(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
              >
                <Lock className="h-3.5 w-3.5 text-emerald-400" />
                Encrypted Vault
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenNetwork();
                  setShowToolsMenu(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
              >
                <Globe className="h-3.5 w-3.5 text-cyan-400" />
                Network &amp; Cloud
              </button>
              <button
                type="button"
                onClick={() => {
                  onOpenWebServer();
                  setShowToolsMenu(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
              >
                <Wifi className="h-3.5 w-3.5 text-amber-400" />
                LAN Web Server
              </button>
              {platform.supports_app_manager && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenApps();
                    setShowToolsMenu(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  <Package className="h-3.5 w-3.5 text-sky-400" />
                  Apps
                </button>
              )}
              {platform.supports_git && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenGit();
                    setShowToolsMenu(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                >
                  <GitBranch className="h-3.5 w-3.5 text-orange-400" />
                  Git Explorer
                </button>
              )}
              {platform.supports_ssh && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenSshQuickConnect();
                      setShowToolsMenu(false);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                  >
                    <Terminal className="h-3.5 w-3.5 text-amber-400" />
                    SSH Quick Connect
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onOpenSshWorkspace();
                      setShowToolsMenu(false);
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                  >
                    <Maximize2 className="h-3.5 w-3.5 text-emerald-400" />
                    SSH Workspace
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => void toggleDualPane()}
          className={`rounded border p-1.5 md:p-1 ${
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
            onClick={() => {
              setShowThemeMenu((v) => !v);
              setShowToolsMenu(false);
              setShowSshMenu(false);
            }}
            className="rounded border border-zinc-700 bg-zinc-800 p-1.5 text-amber-400 hover:bg-zinc-700 md:p-1"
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
          className="rounded border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-300 hover:bg-zinc-700 md:p-1"
          title="Settings & Toolbar Customizer"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
};
