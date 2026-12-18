import React, { useEffect, useMemo, useState } from "react";
import { FolderOpen, Package, Play, Trash2, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import { parentPath } from "../../lib/format";
import { useXplorarStore } from "../../store/useXplorarStore";
import type { LinuxAppInfo } from "../../types/vfs";

interface AppManagerViewProps {
  onClose: () => void;
}

export const AppManagerView: React.FC<AppManagerViewProps> = ({ onClose }) => {
  const activePane = useXplorarStore((s) => s.activePane);
  const navigateRoot = useXplorarStore((s) => s.navigateRoot);
  const pushToast = useXplorarStore((s) => s.pushToast);

  const [apps, setApps] = useState<LinuxAppInfo[]>([]);
  const [includeSystem, setIncludeSystem] = useState(true);
  const [filterText, setFilterText] = useState("");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [loading, setLoading] = useState(true);

  const loadApps = async (sys: boolean) => {
    setLoading(true);
    try {
      const list = await ipc.appsList(sys);
      setApps(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadApps(includeSystem);
  }, [includeSystem]);

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    return apps.filter((a) => {
      if (sourceFilter !== "all" && a.source !== sourceFilter) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q) ||
        (a.comment ?? "").toLowerCase().includes(q)
      );
    });
  }, [apps, filterText, sourceFilter]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex h-[86vh] w-[90vw] max-w-4xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <Package className="h-4 w-4 text-sky-400" />
            <span className="font-semibold text-zinc-100">Linux Application Manager</span>
            <span className="text-zinc-500">({filtered.length} apps)</span>
          </div>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-800 bg-zinc-950/60 px-4 py-2 text-xs">
          <input
            type="text"
            placeholder="Filter applications..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100 outline-none focus:border-amber-500"
          />
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className="rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200"
          >
            <option value="all">All Sources</option>
            <option value="desktop">.desktop Apps</option>
            <option value="flatpak">Flatpak</option>
            <option value="app_image">AppImage</option>
          </select>
          <label className="flex items-center gap-1.5 text-zinc-300">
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
            <div className="py-12 text-center text-xs text-zinc-500">Scanning installed apps...</div>
          ) : (
            filtered.map((app) => (
              <div
                key={`${app.source}-${app.id}`}
                className="flex items-center justify-between gap-3 rounded px-3 py-2 text-xs hover:bg-zinc-800/80"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-zinc-100">{app.name}</span>
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] uppercase text-zinc-400">
                      {app.source}
                    </span>
                    {app.version && (
                      <span className="font-mono text-[10px] text-zinc-500">{app.version}</span>
                    )}
                  </div>
                  <div className="truncate text-[11px] text-zinc-500">
                    {app.comment ?? app.id}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await ipc.appsLaunch(app);
                        pushToast("success", `Launched ${app.name}`);
                      } catch (err) {
                        pushToast("error", String(err));
                      }
                    }}
                    className="flex items-center gap-1 rounded bg-emerald-600/80 px-2 py-1 text-white hover:bg-emerald-500"
                  >
                    <Play className="h-3 w-3" />
                    Open
                  </button>

                  {app.path && (
                    <button
                      type="button"
                      onClick={() => {
                        void navigateRoot(activePane, parentPath(app.path!));
                        onClose();
                      }}
                      className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
                      title="Show file location in pane"
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                    </button>
                  )}

                  {app.source === "flatpak" && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await ipc.appsUninstallFlatpak(app.id);
                          pushToast("success", `Uninstalled ${app.name}`);
                          void loadApps(includeSystem);
                        } catch (err) {
                          pushToast("error", String(err));
                        }
                      }}
                      className="rounded p-1 text-rose-400 hover:bg-rose-500/20"
                      title="Uninstall Flatpak"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
