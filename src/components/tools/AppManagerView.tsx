import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  FolderOpen,
  Loader2,
  Package,
  Play,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import { parentPath } from "../../lib/format";
import {
  canLaunchApp,
  canUninstallApp,
  filterApps,
  getAppSourceBadgeLabel,
  getPlatformAppFilters,
  getUninstallWarning,
  parseAndroidAppsJson,
} from "../../lib/appManager";
import { useXolenStore } from "../../store/useXolenStore";
import type { LinuxAppInfo } from "../../types/vfs";

interface AppManagerViewProps {
  onClose: () => void;
  onBackToFiles: () => void;
}

export const AppManagerView: React.FC<AppManagerViewProps> = ({
  onClose,
  onBackToFiles,
}) => {
  const activePane = useXolenStore((s) => s.activePane);
  const platform = useXolenStore((s) => s.platform);
  const navigateRoot = useXolenStore((s) => s.navigateRoot);
  const pushToast = useXolenStore((s) => s.pushToast);

  const isAndroid = platform.platform === "android";
  const platformLabel =
    platform.platform === "windows"
      ? "Windows"
      : platform.platform === "android"
        ? "Android"
        : "Linux";

  const [apps, setApps] = useState<LinuxAppInfo[]>([]);
  const [includeSystem, setIncludeSystem] = useState(!isAndroid);
  const [filterText, setFilterText] = useState("");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);
  const [confirmRemoveApp, setConfirmRemoveApp] = useState<LinuxAppInfo | null>(null);
  const [removing, setRemoving] = useState(false);

  const filterOptions = useMemo(
    () => getPlatformAppFilters(platform.platform),
    [platform.platform],
  );

  const loadApps = useCallback(
    async (sys: boolean) => {
      setLoading(true);
      try {
        if (platform.platform === "android") {
          const raw = window.XolenAndroid?.listInstalledApps?.(sys) ?? "[]";
          setApps(parseAndroidAppsJson(raw));
        } else {
          const list = await ipc.appsList(sys);
          setApps(list);
        }
      } catch (err) {
        pushToast("error", `Failed to load apps: ${String(err)}`);
      } finally {
        setLoading(false);
      }
    },
    [platform.platform, pushToast],
  );

  useEffect(() => {
    void loadApps(includeSystem);
  }, [includeSystem, loadApps]);

  const filtered = useMemo(
    () => filterApps(apps, sourceFilter, filterText),
    [apps, sourceFilter, filterText],
  );

  const handleLaunch = async (app: LinuxAppInfo) => {
    try {
      if (app.source === "android_apk") {
        const err = window.XolenAndroid?.launchApp?.(app.id) ?? "Android bridge unavailable";
        if (err) {
          pushToast("error", err);
          return;
        }
      } else {
        await ipc.appsLaunch(app);
      }
      pushToast("success", `Launched ${app.name}`);
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const handleConfirmRemove = async () => {
    if (!confirmRemoveApp || removing) return;
    const target = confirmRemoveApp;
    setRemoving(true);
    try {
      if (target.source === "android_apk") {
        const err =
          window.XolenAndroid?.uninstallApp?.(target.id) ??
          "Android bridge unavailable";
        if (err) {
          pushToast("error", err);
          return;
        }
        pushToast("info", `Opened Android uninstall prompt for ${target.name}`);
        setConfirmRemoveApp(null);
        // Refresh list shortly after user interacts with Android uninstall dialog
        window.setTimeout(() => void loadApps(includeSystem), 2500);
      } else {
        await ipc.appsUninstall(target);
        pushToast(
          "success",
          target.source === "app_image"
            ? `Moved ${target.name} to Trash`
            : target.source === "windows_exe" || target.source === "windows_msi"
              ? `Launched uninstaller for ${target.name}`
              : `Removed ${target.name}`,
        );
        setConfirmRemoveApp(null);
        void loadApps(includeSystem);
      }
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-900">
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <Package className="h-4 w-4 text-sky-400" />
          <span className="font-semibold text-zinc-100">Application Manager</span>
          <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
            {platformLabel}
          </span>
          <span className="text-zinc-500">({filtered.length} apps)</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadApps(includeSystem)}
            disabled={loading}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
            title="Refresh installed applications"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Close Application Manager"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 bg-zinc-950/60 px-4 py-2 text-xs">
        <input
          type="text"
          placeholder="Filter by app name, package ID, or publisher..."
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          className="min-w-[180px] flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100 outline-none focus:border-amber-500"
        />
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200"
        >
          {filterOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <label className="flex cursor-pointer items-center gap-1.5 text-zinc-300">
          <input
            type="checkbox"
            checked={includeSystem}
            onChange={(e) => setIncludeSystem(e.target.checked)}
            className="accent-amber-500"
          />
          Show system apps
        </label>
      </div>

      <div className="flex-1 overflow-y-auto p-2">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-zinc-500">
            <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
            <span>Scanning installed {platformLabel} apps...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-500">
            No applications match the current filter.
          </div>
        ) : (
          filtered.map((app) => {
            const launchable = canLaunchApp(app);
            const removable = canUninstallApp(app);
            const badge = getAppSourceBadgeLabel(app);

            return (
              <div
                key={`${app.source}-${app.id}`}
                className="flex items-center justify-between gap-3 rounded px-3 py-2 text-xs hover:bg-zinc-800/80"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-zinc-100">{app.name}</span>
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-medium uppercase text-amber-300">
                      {badge}
                    </span>
                    {app.version && (
                      <span className="font-mono text-[10px] text-zinc-500">
                        {app.version}
                      </span>
                    )}
                    {app.is_system && (
                      <span className="rounded border border-zinc-700 px-1 py-0.2 text-[9px] uppercase text-zinc-500">
                        System
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[11px] text-zinc-500">
                    {app.comment ?? app.id}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {launchable && (
                    <button
                      type="button"
                      onClick={() => void handleLaunch(app)}
                      className="flex items-center gap-1 rounded bg-emerald-600/80 px-2 py-1 text-white hover:bg-emerald-500"
                    >
                      <Play className="h-3 w-3" />
                      Open
                    </button>
                  )}

                  {app.path && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigateRoot(activePane, parentPath(app.path!));
                        onBackToFiles();
                      }}
                      className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
                      title="Show file location in Files"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {removable && (
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveApp(app)}
                      className="rounded border border-rose-500/30 bg-rose-500/10 p-1 text-rose-400 hover:bg-rose-500/20"
                      title={`Remove ${app.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Confirm Remove / Uninstall Dialog */}
      {confirmRemoveApp && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !removing) {
              setConfirmRemoveApp(null);
            }
          }}
        >
          <div className="w-full max-w-md overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 text-xs text-zinc-100 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
              <div className="flex items-center gap-2 font-semibold text-rose-300">
                <AlertTriangle className="h-4 w-4 text-rose-400" />
                <span>Confirm Application Removal</span>
              </div>
              <button
                type="button"
                disabled={removing}
                onClick={() => setConfirmRemoveApp(null)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 p-4">
              <p className="text-zinc-200">
                Are you sure you want to remove{" "}
                <strong className="text-zinc-100">{confirmRemoveApp.name}</strong>?
              </p>

              <div className="space-y-1 rounded border border-zinc-800 bg-zinc-950/70 p-2.5 font-mono text-[11px] text-zinc-400">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-zinc-200">{confirmRemoveApp.id}</span>
                  <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase text-amber-300">
                    {getAppSourceBadgeLabel(confirmRemoveApp)}
                  </span>
                </div>
                {confirmRemoveApp.version && (
                  <div className="text-[10px] text-zinc-500">
                    Version: {confirmRemoveApp.version}
                  </div>
                )}
              </div>

              <p className="text-[11px] leading-relaxed text-zinc-400">
                {getUninstallWarning(confirmRemoveApp.source)}
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-950/60 px-4 py-2.5">
              <button
                type="button"
                disabled={removing}
                onClick={() => setConfirmRemoveApp(null)}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={removing}
                onClick={() => void handleConfirmRemove()}
                className="flex items-center gap-1.5 rounded bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {removing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Removing...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove App</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
