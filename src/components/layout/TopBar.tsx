import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Columns2,
  Eye,
  EyeOff,
  FolderOpen,
  GitBranch,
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
import { useXolenStore } from "../../store/useXolenStore";
import { normalizeThemeId, THEME_OPTIONS } from "../../lib/themes";
import { normalizeViewMode } from "../../lib/viewModes";
import type { ToolPageId } from "../../lib/workspacePages";
import { SortMenuPanel, VIEW_ICONS, ViewMenuPanel } from "./ViewSortMenus";
import { FolderPickerDialog } from "../dialogs/FolderPickerDialog";
import { XolenLogo } from "../common/XolenLogo";

interface TopBarProps {
  onOpenSearch: () => void;
  onOpenDiskMap: () => void;
  onOpenVault: () => void;
  onOpenApps: () => void;
  onOpenGit: () => void;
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
  onOpenSshQuickConnect,
  onOpenSshWorkspace,
  onOpenWebServer,
  onOpenSettings,
}) => {
  const activePane = useXolenStore((s) => s.activePane);
  const pane = useXolenStore((s) => s.panes[s.activePane]);
  const config = useXolenStore((s) => s.config);
  const platform = useXolenStore((s) => s.platform);
  const activeWorkspacePage = useXolenStore((s) => s.activeWorkspacePage);
  const selectWorkspacePage = useXolenStore((s) => s.selectWorkspacePage);
  const navigateRoot = useXolenStore((s) => s.navigateRoot);
  const toggleShowHidden = useXolenStore((s) => s.toggleShowHidden);
  const toggleRootMode = useXolenStore((s) => s.toggleRootMode);
  const toggleDualPane = useXolenStore((s) => s.toggleDualPane);
  const setTheme = useXolenStore((s) => s.setTheme);

  const [pathInput, setPathInput] = useState(pane.rootPath);
  const [showThemeMenu, setShowThemeMenu] = useState(false);
  const [showToolsMenu, setShowToolsMenu] = useState(false);
  const [toolsSubMenu, setToolsSubMenu] = useState<"sort" | "view" | null>(null);
  const [showSshMenu, setShowSshMenu] = useState(false);
  const [showFolderPicker, setShowFolderPicker] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const sshMenuRef = useRef<HTMLDivElement>(null);
  const activeTheme = normalizeThemeId(config.theme);
  const viewMode = normalizeViewMode(config.view_mode);
  const dualPane = config.dual_pane ?? false;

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
        setToolsSubMenu(null);
      }
      if (sshMenuRef.current && !sshMenuRef.current.contains(e.target as Node)) {
        setShowSshMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowThemeMenu(false);
        setShowToolsMenu(false);
        setToolsSubMenu(null);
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
      selectWorkspacePage("files");
      void navigateRoot(activePane, trimmed);
    }
  };

  const desktopToolBtn = (page: ToolPageId, idleTextClass: string) =>
    activeWorkspacePage === page
      ? "flex items-center gap-1 rounded border border-amber-500/60 bg-amber-500/15 px-2 py-1 text-amber-300"
      : `flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 ${idleTextClass} hover:bg-zinc-700`;

  const mobileToolBtn = (page: ToolPageId) =>
    `flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-zinc-800 ${
      activeWorkspacePage === page ? "bg-amber-500/15 font-semibold text-amber-300" : "text-zinc-200"
    }`;

  return (
    <header className="flex flex-wrap items-center gap-1.5 border-b border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs md:flex-nowrap md:gap-2 md:px-3">
      <button
        type="button"
        onClick={() => selectWorkspacePage("files")}
        className="flex shrink-0 items-center gap-1.5 font-semibold tracking-tight text-amber-400 hover:text-amber-300"
        title="Show File Explorer"
      >
        <XolenLogo className="h-4 w-auto shrink-0" />
        <span className="whitespace-nowrap">XOLEN</span>
      </button>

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
        <button
          type="button"
          onClick={onOpenSearch}
          className={`flex items-center gap-1 rounded border p-1.5 md:px-2 md:py-1 ${
            activeWorkspacePage === "search"
              ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
              : "border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
          }`}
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
            className={desktopToolBtn("disk-map", "text-amber-300")}
            title="Disk Map space analyzer"
          >
            <HardDrive className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Disk Map</span>
          </button>

          <button
            type="button"
            onClick={onOpenVault}
            className={desktopToolBtn("vault", "text-emerald-300")}
            title="Encrypted Vault"
          >
            <Lock className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">Vault</span>
          </button>

          {platform.supports_app_manager && (
            <button
              type="button"
              onClick={onOpenApps}
              className={desktopToolBtn("apps", "text-sky-300")}
              title="Application Manager"
            >
              <Package className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Apps</span>
            </button>
          )}

          {platform.supports_git && (
            <button
              type="button"
              onClick={onOpenGit}
              className={desktopToolBtn("git", "text-orange-300")}
              title="Inspect Git repository"
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">Git</span>
            </button>
          )}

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
                className={desktopToolBtn("ssh", "text-emerald-300")}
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
            className={desktopToolBtn("lan", "text-amber-300")}
            title="WiFi / LAN Web File Server"
          >
            <Wifi className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">LAN</span>
          </button>
        </div>

        {/* Tools Dropdown (View & Layout controls + mobile tool links) */}
        <div ref={toolsMenuRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setShowToolsMenu((v) => {
                if (v) setToolsSubMenu(null);
                return !v;
              });
              setShowThemeMenu(false);
              setShowSshMenu(false);
            }}
            aria-haspopup="menu"
            aria-expanded={showToolsMenu}
            className={`flex items-center gap-1 rounded border p-1.5 md:px-2 md:py-1 ${
              showToolsMenu
                ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                : "border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
            }`}
            title="Tools (Sort, View, Hidden, Panel View, Root)"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Tools</span>
          </button>

          {showToolsMenu && (
            <div className="absolute right-0 top-8 z-50 max-h-[80vh] w-56 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-2xl">
              <div className="px-3 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                View &amp; Controls
              </div>

              {/* Sort accordion */}
              <button
                type="button"
                onClick={() => setToolsSubMenu((m) => (m === "sort" ? null : "sort"))}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
              >
                <span className="flex items-center gap-2">
                  <ArrowUpDown className="h-3.5 w-3.5 text-amber-400" />
                  <span>Sort</span>
                </span>
                <ChevronRight
                  className={`h-3.5 w-3.5 text-zinc-400 transition-transform ${
                    toolsSubMenu === "sort" ? "rotate-90" : ""
                  }`}
                />
              </button>
              {toolsSubMenu === "sort" && (
                <div className="mx-2 mb-1 rounded border border-zinc-800 bg-zinc-950/60 px-1">
                  <SortMenuPanel
                    onClose={() => {
                      setShowToolsMenu(false);
                      setToolsSubMenu(null);
                    }}
                  />
                </div>
              )}

              {/* View accordion */}
              <button
                type="button"
                onClick={() => setToolsSubMenu((m) => (m === "view" ? null : "view"))}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
              >
                <span className="flex items-center gap-2">
                  {VIEW_ICONS[viewMode]}
                  <span>View</span>
                </span>
                <ChevronRight
                  className={`h-3.5 w-3.5 text-zinc-400 transition-transform ${
                    toolsSubMenu === "view" ? "rotate-90" : ""
                  }`}
                />
              </button>
              {toolsSubMenu === "view" && (
                <div className="mx-2 mb-1 rounded border border-zinc-800 bg-zinc-950/60 px-1">
                  <ViewMenuPanel
                    onClose={() => {
                      setShowToolsMenu(false);
                      setToolsSubMenu(null);
                    }}
                  />
                </div>
              )}

              {/* Hidden files toggle */}
              <button
                type="button"
                onClick={() => void toggleShowHidden()}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                title="Toggle hidden files and folders (Ctrl+H)"
              >
                <span className="flex items-center gap-2">
                  {config.show_hidden ? (
                    <Eye className="h-3.5 w-3.5 text-amber-400" />
                  ) : (
                    <EyeOff className="h-3.5 w-3.5 text-zinc-400" />
                  )}
                  <span>Hidden</span>
                </span>
                {config.show_hidden && <Check className="h-3.5 w-3.5 text-amber-400" />}
              </button>

              {/* Panel view toggle */}
              <button
                type="button"
                onClick={() => {
                  void toggleDualPane();
                  setShowToolsMenu(false);
                  setToolsSubMenu(null);
                }}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800"
                title={dualPane ? "Switch to Single-Pane view (Ctrl+\\)" : "Switch to Two-Panel view (Ctrl+\\)"}
              >
                <span className="flex items-center gap-2">
                  {dualPane ? (
                    <Columns2 className="h-3.5 w-3.5 text-amber-400" />
                  ) : (
                    <Square className="h-3.5 w-3.5 text-zinc-400" />
                  )}
                  <span>{dualPane ? "Single-Pane View" : "Two-Panel View"}</span>
                </span>
              </button>

              {/* Root mode toggle */}
              {platform.supports_root && (
                <button
                  type="button"
                  onClick={() => {
                    void toggleRootMode();
                    setShowToolsMenu(false);
                    setToolsSubMenu(null);
                  }}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-zinc-800 ${
                    config.root_mode ? "text-red-300" : "text-zinc-200"
                  }`}
                  title={
                    config.root_mode
                      ? "Root session unlocked — click to lock and clear password from memory"
                      : "Unlock Root Mode (prompts once per app session)"
                  }
                >
                  <span className="flex items-center gap-2">
                    {config.root_mode ? (
                      <ShieldAlert className="h-3.5 w-3.5 text-red-400" />
                    ) : (
                      <ShieldOff className="h-3.5 w-3.5 text-zinc-400" />
                    )}
                    <span>Root Mode</span>
                  </span>
                  {config.root_mode && <Check className="h-3.5 w-3.5 text-red-400" />}
                </button>
              )}

              <div className="md:hidden">
                <div className="my-1 border-t border-zinc-800" />
                <div className="px-3 pt-1 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                  Tools
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onOpenDiskMap();
                    setShowToolsMenu(false);
                  }}
                  className={mobileToolBtn("disk-map")}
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
                  className={mobileToolBtn("vault")}
                >
                  <Lock className="h-3.5 w-3.5 text-emerald-400" />
                  Encrypted Vault
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenWebServer();
                    setShowToolsMenu(false);
                  }}
                  className={mobileToolBtn("lan")}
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
                    className={mobileToolBtn("apps")}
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
                    className={mobileToolBtn("git")}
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
                      className={mobileToolBtn("ssh")}
                    >
                      <Maximize2 className="h-3.5 w-3.5 text-emerald-400" />
                      SSH Workspace
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </div>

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
            <div className="absolute right-0 top-8 z-50 max-h-80 w-56 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-2xl">
              <div className="sticky top-0 z-10 border-b border-zinc-800 bg-zinc-900 px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                Themes ({THEME_OPTIONS.length})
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
          className={`rounded border p-1.5 md:p-1 ${
            activeWorkspacePage === "settings"
              ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
              : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
          }`}
          title="Settings & Toolbar Customizer"
        >
          <Settings className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
};
