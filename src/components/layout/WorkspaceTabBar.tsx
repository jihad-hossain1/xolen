import React from "react";
import {
  FolderKanban,
  GitBranch,
  Globe,
  HardDrive,
  Lock,
  Package,
  Search,
  Settings,
  Terminal,
  Wifi,
  X,
} from "lucide-react";
import { useXolenStore } from "../../store/useXolenStore";
import type { ToolPageId } from "../../lib/workspacePages";

interface ToolTabMeta {
  label: string;
  icon: React.ReactNode;
}

const TOOL_META: Record<ToolPageId, ToolTabMeta> = {
  search: {
    label: "Search",
    icon: <Search className="h-3.5 w-3.5 shrink-0 text-amber-400" />,
  },
  "disk-map": {
    label: "Disk Map",
    icon: <HardDrive className="h-3.5 w-3.5 shrink-0 text-amber-400" />,
  },
  vault: {
    label: "Vault",
    icon: <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-400" />,
  },
  apps: {
    label: "Apps",
    icon: <Package className="h-3.5 w-3.5 shrink-0 text-sky-400" />,
  },
  git: {
    label: "Git",
    icon: <GitBranch className="h-3.5 w-3.5 shrink-0 text-orange-400" />,
  },
  network: {
    label: "Network",
    icon: <Globe className="h-3.5 w-3.5 shrink-0 text-cyan-400" />,
  },
  ssh: {
    label: "SSH",
    icon: <Terminal className="h-3.5 w-3.5 shrink-0 text-emerald-400" />,
  },
  lan: {
    label: "LAN Server",
    icon: <Wifi className="h-3.5 w-3.5 shrink-0 text-amber-400" />,
  },
  settings: {
    label: "Settings",
    icon: <Settings className="h-3.5 w-3.5 shrink-0 text-zinc-300" />,
  },
};

export const WorkspaceTabBar: React.FC = () => {
  const openToolPages = useXolenStore((s) => s.openToolPages);
  const activeWorkspacePage = useXolenStore((s) => s.activeWorkspacePage);
  const selectWorkspacePage = useXolenStore((s) => s.selectWorkspacePage);
  const closeToolPage = useXolenStore((s) => s.closeToolPage);
  const diskMapTabs = useXolenStore((s) => s.diskMapTabs);
  const gitTabs = useXolenStore((s) => s.gitTabs);
  const sshWorkspaces = useXolenStore((s) => s.sshWorkspaces);

  if (openToolPages.length === 0) return null;

  const diskMapScanning = diskMapTabs.some((t) => t.loading);
  const gitLoading = gitTabs.some((t) => t.loadingRepo);
  const sshSessionsCount = sshWorkspaces.reduce((sum, w) => sum + w.sessionCount, 0);

  const getBadge = (page: ToolPageId): string | null => {
    if (page === "disk-map" && diskMapTabs.length > 1) return String(diskMapTabs.length);
    if (page === "git" && gitTabs.length > 1) return String(gitTabs.length);
    if (page === "ssh" && sshSessionsCount > 0) return String(sshSessionsCount);
    return null;
  };

  const isBusy = (page: ToolPageId): boolean => {
    if (page === "disk-map") return diskMapScanning;
    if (page === "git") return gitLoading;
    return false;
  };

  return (
    <nav
      aria-label="Open workspace pages"
      className="flex items-center gap-1 overflow-x-auto border-b border-zinc-800 bg-zinc-950/90 px-2 pt-1 text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {/* Pinned Files Tab */}
      <button
        type="button"
        onClick={() => selectWorkspacePage("files")}
        className={`flex shrink-0 items-center gap-1.5 rounded-t-md border border-b-0 px-3 py-1.5 font-medium transition ${
          activeWorkspacePage === "files"
            ? "border-zinc-700 bg-zinc-900 text-amber-300"
            : "border-transparent bg-zinc-900/40 text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200"
        }`}
        title="Return to File Explorer"
      >
        <FolderKanban className="h-3.5 w-3.5 shrink-0 text-amber-400" />
        <span>Files</span>
      </button>

      {/* Open Tool Page Tabs */}
      {openToolPages.map((page) => {
        const meta = TOOL_META[page];
        const isActive = activeWorkspacePage === page;
        const badge = getBadge(page);
        const busy = isBusy(page);

        return (
          <div
            key={page}
            className={`group flex shrink-0 items-center gap-1 rounded-t-md border border-b-0 pl-2.5 pr-1 py-1 transition ${
              isActive
                ? "border-zinc-700 bg-zinc-900 font-semibold text-zinc-100"
                : "border-transparent bg-zinc-900/40 text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200"
            }`}
          >
            <button
              type="button"
              onClick={() => selectWorkspacePage(page)}
              className="flex items-center gap-1.5 py-0.5"
            >
              <span className={busy ? "animate-pulse" : ""}>{meta.icon}</span>
              <span className="whitespace-nowrap">{meta.label}</span>
              {badge && (
                <span className="rounded bg-zinc-800 px-1.5 py-0.2 font-mono text-[10px] text-amber-300">
                  {badge}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                closeToolPage(page);
              }}
              className="rounded p-0.5 text-zinc-500 hover:bg-zinc-700 hover:text-rose-400"
              title={`Close ${meta.label}`}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </nav>
  );
};
