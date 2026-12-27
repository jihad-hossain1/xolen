import React, { useState } from "react";
import {
  Archive,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FolderKanban,
  Globe,
  HardDrive,
  Info,
  Keyboard,
  Loader2,
  Lock,
  Palette,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";
import pkg from "../../../package.json";
import {
  formatBytesCompact,
  formatLastCheckedLabel,
  getPackageKindLabel,
} from "../../lib/updater";
import {
  downloadAndInstallUpdate,
  refreshDetectedPackageKind,
  runUpdateCheck,
} from "../../lib/updaterActions";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { useXolenStore } from "../../store/useXolenStore";
import { XolenLogo } from "../common/XolenLogo";

interface FeatureGroup {
  title: string;
  icon: React.FC<{ className?: string }>;
  items: string[];
}

const FEATURE_GROUPS: FeatureGroup[] = [
  {
    title: "Explorer & Navigation",
    icon: FolderKanban,
    items: [
      "Dual-pane & single-pane modes (Ctrl+\\) with state preserved",
      "Virtualized collapsible tree + Icon Grid, List, Tiles, Content & Details views",
      "Grouping, sorting, hidden files toggle, and blank-space click to unselect",
      "Favorites bar, Back/Forward history, breadcrumb path, Drives & Trash",
    ],
  },
  {
    title: "File Operations & Search",
    icon: Wrench,
    items: [
      "Async Copy/Move job queue with live progress & cancel drawer",
      "Batch Rename with live regex, replace, case & counter preview",
      "Recursive Search by filename and text content (including archives)",
      "New Folder, New Text File (any extension), Duplicate & Properties with Copy Full Path",
    ],
  },
  {
    title: "Archives & Installers",
    icon: Archive,
    items: [
      "Browse & extract ZIP, APK, JAR, EPUB, TAR, TAR.GZ, 7Z & RAR",
      "Create compressed archives with optional password encryption & password change",
      "Android single-tap folder entry & native .apk installer (keep Browse as Archive)",
      "Linux .deb/.rpm installer launch (with pkexec fallback) & Windows .msi/.exe support",
    ],
  },
  {
    title: "Built-in Viewers & Media",
    icon: Eye,
    items: [
      "Markdown previewer (GFM, syntax highlight, TOC, export & print)",
      "Text / Code Editor, Hex Viewer, Image Viewer & PDF Reader",
      "SQLite Database Browser (tables & paginated rows)",
      "Video Player with SRT/VTT subtitles & Audio Mini Player with playlist",
    ],
  },
  {
    title: "Disk Map & Dev Cleanup",
    icon: HardDrive,
    items: [
      "Parallel treemap Disk Map visualization for fast folder sizing",
      "Dev & Cache Cleaner: node_modules, Rust target, Gradle, Python & OS caches",
      "Quick cache filters: npm, bun, yarn, pnpm, Cargo, Gradle, pip/uv & Browser",
      "Docker & Podman container image inspector and prune tool",
    ],
  },
  {
    title: "Security, Network & Cloud",
    icon: Globe,
    items: [
      "Encrypted Vault (Argon2id + AES-256-GCM) with lock/unlock session",
      "FTP (with Test Connection), SFTP, SMB, WebDAV & DLNA SSDP discovery",
      "rclone Cloud Storage (Google Drive, OneDrive, Dropbox)",
      "Built-in LAN Web Server with QR code sharing & PIN protection",
    ],
  },
  {
    title: "SSH Workspace & SFTP",
    icon: Terminal,
    items: [
      "Real interactive PTY terminal (portable-pty / russh + xterm.js) for SSH & local bash",
      "Vaults with saved Hosts, Groups, Tags, Keychain Identities, Snippets & auto-login",
      "Multiple separate minimizable SSH workspaces, split panes, rename & duplicate tabs",
      "15 per-host terminal color themes with live split-pane preview & auto-close on exit",
      "Dual-pane pure-Rust SFTP (russh) with recursive transfer, progress bar & Send to SSH Host",
      "Prefetched remote Users dropdown (/etc/passwd), Unix permissions, hidden toggle & path autocomplete",
      "Remote mkdir and permanent delete confirmation modal for safe server management",
    ],
  },
  {
    title: "Developer & System Tools",
    icon: Wrench,
    items: [
      "App Manager (desktop apps, Flatpak & MIME Open With handler matching)",
      "Git Explorer with status, commit diffs & branch switching",
      "Root / Elevated mode (pkexec) for protected Linux directories",
    ],
  },
  {
    title: "Themes & Cross-Platform",
    icon: Palette,
    items: [
      "7 themes: System, Dark, Light, X-plore, Nord, Dracula & Solarized Light",
      "Customizable toolbar buttons, checkbox modes & persistent config",
      "Linux (AppImage, DEB, RPM), Windows (MSI, EXE) & Android (arm64 APK)",
      "Mobile-optimized layout with touch long-press & per-row menu button",
    ],
  },
];

const SHORTCUTS = [
  { keys: "Ctrl + \\", label: "Toggle Dual-Pane / Single-Pane" },
  { keys: "F5 / F6", label: "Copy / Move to other pane" },
  { keys: "Ctrl + F", label: "Search files & contents" },
  { keys: "Ctrl + C / X / V", label: "Copy / Cut / Paste clipboard" },
  { keys: "Delete", label: "Delete selected (Trash)" },
  { keys: "Esc", label: "Close menu / modal" },
];

export const AboutTab: React.FC = () => {
  const platform = useXolenStore((s) => s.platform);
  const config = useXolenStore((s) => s.config);
  const updateUpdaterConfig = useXolenStore((s) => s.updateUpdaterConfig);
  const updateCheckResult = useXolenStore((s) => s.updateCheckResult);
  const updateCheckLoading = useXolenStore((s) => s.updateCheckLoading);
  const updateCheckError = useXolenStore((s) => s.updateCheckError);
  const updatePackageKind = useXolenStore((s) => s.updatePackageKind);
  const updateDownloading = useXolenStore((s) => s.updateDownloading);
  const updateInstalling = useXolenStore((s) => s.updateInstalling);
  const updateProgress = useXolenStore((s) => s.updateProgress);
  const updateDownloadedPath = useXolenStore((s) => s.updateDownloadedPath);
  const [copied, setCopied] = useState(false);

  React.useEffect(() => {
    if (!updatePackageKind) {
      void refreshDetectedPackageKind();
    }
  }, [updatePackageKind]);

  const progressPct =
    updateProgress && updateProgress.total_bytes > 0
      ? Math.min(
          100,
          Math.round((updateProgress.downloaded_bytes / updateProgress.total_bytes) * 100),
        )
      : 0;

  const openReleaseUrl = (url: string) => {
    if (isTauriRuntime() && platform.platform !== "android" && platform.platform !== "ios") {
      void ipc.openSystem(url).catch(() => {
        window.open(url, "_blank", "noopener,noreferrer");
      });
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const version = pkg.version;
  const platformLabel =
    platform.platform === "android"
      ? "Android"
      : platform.platform === "ios"
        ? "iOS"
        : platform.platform === "windows"
          ? "Windows"
          : "Linux";

  const copyInfo = async () => {
    const text = `XOLEN v${version} (${platformLabel})\nTauri v2 · Rust · React 19 · TypeScript · Tailwind CSS v4`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted webviews
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Header Card */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-900 p-1.5">
            <XolenLogo className="h-6 w-auto" />
          </div>
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-zinc-100">XOLEN</span>
              <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                v{version}
              </span>
              <span className="rounded-full border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">
                {platformLabel}
              </span>
            </div>
            <p className="text-[11px] leading-relaxed text-zinc-400">
              {pkg.description}. Built with a headless Rust core (
              <code className="text-zinc-200">xolen-core</code>) and Tauri v2 + React 19.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[10px] text-zinc-400">
              <span className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5">
                <Info className="h-2.5 w-2.5 text-amber-400" />
                MIT License
              </span>
              <span className="rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5">
                Tauri v2 · Rust · React 19 · Tailwind v4
              </span>
              <span className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5">
                <Lock className="h-2.5 w-2.5 text-amber-400" />
                Local-first
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void copyInfo()}
          className="flex shrink-0 items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-amber-400" />
              Copy Version Info
            </>
          )}
        </button>
      </div>

      {/* Updates & Self-Reinstall Card */}
      <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
              <span className="text-xs font-semibold text-zinc-100">
                Updates &amp; Self-Reinstall
              </span>
              <span className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300">
                {getPackageKindLabel(updatePackageKind || platform.platform)}
              </span>
            </div>
            <p className="text-[11px] text-zinc-400">
              Last checked:{" "}
              <span className="text-zinc-200">
                {formatLastCheckedLabel(config.update_last_checked_secs)}
              </span>
            </p>
            {updateCheckResult?.update_available && (
              <p className="text-[11px] font-medium text-amber-400">
                New version v{updateCheckResult.latest_version} available
                {updateCheckResult.asset?.sha256 ? " · SHA-256 verified manifest" : ""}
              </p>
            )}
            {updateCheckResult && !updateCheckResult.update_available && (
              <p className="text-[11px] text-emerald-400">
                Up to date (v{pkg.version}).
              </p>
            )}
            {updateCheckError && (
              <p className="text-[11px] text-rose-400">{updateCheckError}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={updateCheckLoading || updateDownloading || updateInstalling}
              onClick={() => void runUpdateCheck({ manual: true })}
              className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-60"
            >
              {updateCheckLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5 text-amber-400" />
              )}
              Check for Updates
            </button>

            {updateCheckResult && (
              <button
                type="button"
                disabled={updateDownloading || updateInstalling}
                onClick={() => void downloadAndInstallUpdate(updateCheckResult)}
                className="flex items-center gap-1.5 rounded bg-amber-500 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-60"
              >
                {updateDownloading || updateInstalling ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {updateDownloading
                  ? "Downloading…"
                  : updateInstalling
                    ? "Installing…"
                    : updateDownloadedPath
                      ? "Install Now"
                      : updateCheckResult.update_available
                        ? `Update to v${updateCheckResult.latest_version}`
                        : "Reinstall Latest"}
              </button>
            )}

            {updateCheckResult?.release_url && (
              <button
                type="button"
                onClick={() => openReleaseUrl(updateCheckResult.release_url)}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800"
                title="Open release notes on GitHub"
              >
                <ExternalLink className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {updateDownloading && updateProgress && (
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div
                className="h-full bg-amber-500 transition-all"
                style={{ width: `${updateProgress.total_bytes > 0 ? progressPct : 30}%` }}
              />
            </div>
            <div className="flex justify-between font-mono text-[10px] text-zinc-400">
              <span className="truncate">{updateProgress.file_name}</span>
              <span>
                {formatBytesCompact(updateProgress.downloaded_bytes)}
                {updateProgress.total_bytes > 0
                  ? ` / ${formatBytesCompact(updateProgress.total_bytes)} (${progressPct}%)`
                  : ""}
              </span>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <label className="flex cursor-pointer items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-900/60 px-2.5 py-2">
            <div>
              <div className="font-medium text-zinc-200">Auto-check (12h)</div>
              <div className="text-[10px] text-zinc-400">Check on startup</div>
            </div>
            <input
              type="checkbox"
              checked={config.update_auto_check ?? true}
              onChange={(e) =>
                void updateUpdaterConfig({ update_auto_check: e.target.checked })
              }
              className="h-3.5 w-3.5 accent-amber-500"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-900/60 px-2.5 py-2">
            <div>
              <div className="font-medium text-zinc-200">Auto-download</div>
              <div className="text-[10px] text-zinc-400">Stage verified file</div>
            </div>
            <input
              type="checkbox"
              checked={config.update_auto_download ?? false}
              onChange={(e) =>
                void updateUpdaterConfig({ update_auto_download: e.target.checked })
              }
              className="h-3.5 w-3.5 accent-amber-500"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-900/60 px-2.5 py-2">
            <div>
              <div className="font-medium text-zinc-200">Anonymous stats</div>
              <div className="text-[10px] text-zinc-400">Install ID &amp; version only</div>
            </div>
            <input
              type="checkbox"
              checked={config.update_telemetry_enabled ?? true}
              onChange={(e) =>
                void updateUpdaterConfig({ update_telemetry_enabled: e.target.checked })
              }
              className="h-3.5 w-3.5 accent-amber-500"
            />
          </label>
        </div>

        {config.update_skipped_version && (
          <div className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-900/40 px-2.5 py-1.5 text-[11px] text-zinc-400">
            <span>
              Skipped version:{" "}
              <code className="text-zinc-200">v{config.update_skipped_version}</code>
            </span>
            <button
              type="button"
              onClick={() =>
                void updateUpdaterConfig({
                  update_skipped_version: "",
                  update_snoozed_until_secs: 0,
                })
              }
              className="text-amber-400 hover:underline"
            >
              Reset skip
            </button>
          </div>
        )}
      </div>

      {/* All Features */}
      <div className="space-y-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
          All Features
        </h3>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {FEATURE_GROUPS.map((group) => {
            const Icon = group.icon;
            return (
              <div
                key={group.title}
                className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3"
              >
                <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-zinc-200">
                  <Icon className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>{group.title}</span>
                </div>
                <ul className="space-y-1 text-[11px] text-zinc-400">
                  {group.items.map((item) => (
                    <li key={item} className="flex items-start gap-1.5">
                      <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-amber-400/70" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </div>

      {/* Keyboard Shortcuts */}
      <div className="space-y-2">
        <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
          <Keyboard className="h-3.5 w-3.5 text-amber-400" />
          Keyboard Shortcuts
        </h3>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {SHORTCUTS.map((s) => (
            <div
              key={s.keys}
              className="flex items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-950/40 px-2.5 py-1.5 text-[11px]"
            >
              <span className="text-zinc-400">{s.label}</span>
              <kbd className="shrink-0 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200">
                {s.keys}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
