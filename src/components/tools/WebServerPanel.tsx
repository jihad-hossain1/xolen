import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Info, Plus, PowerOff, Wifi, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import {
  DEFAULT_LAN_SERVER_ID,
  MAX_LAN_SERVERS,
  createDefaultLanProfile,
  createNextLanProfile,
  removeLanProfile,
} from "../../lib/lanProfiles";
import { useXolenStore } from "../../store/useXolenStore";
import { LanServerInstanceView } from "./LanServerInstanceView";
import type {
  LanClientEvent,
  LanPeerInfo,
  LanServerProfile,
  LanServerStatus,
  LanUploadEvent,
  NetworkInterfaceInfo,
} from "../../types/vfs";

interface WebServerPanelProps {
  defaultRoot: string;
  onClose: () => void;
}

interface QuickDirOption {
  label: string;
  path: string;
}

export const WebServerPanel: React.FC<WebServerPanelProps> = ({ defaultRoot, onClose }) => {
  const homeDir = useXolenStore((s) => s.homeDir);
  const panes = useXolenStore((s) => s.panes);
  const drives = useXolenStore((s) => s.drives);
  const favorites = useXolenStore((s) => s.config.favorites);
  const savedProfiles = useXolenStore((s) => s.config.lan_server_profiles);
  const updateLanConfig = useXolenStore((s) => s.updateLanConfig);
  const pushToast = useXolenStore((s) => s.pushToast);

  const [profiles, setProfiles] = useState<LanServerProfile[]>(() =>
    savedProfiles && savedProfiles.length > 0
      ? savedProfiles
      : [createDefaultLanProfile(defaultRoot || homeDir)],
  );
  const [activeId, setActiveId] = useState<string>(() =>
    savedProfiles && savedProfiles.length > 0 ? savedProfiles[0].id : DEFAULT_LAN_SERVER_ID,
  );

  const [statuses, setStatuses] = useState<Record<string, LanServerStatus>>({});
  const [uploadsByServer, setUploadsByServer] = useState<Record<string, LanUploadEvent[]>>({});
  const [clientsByServer, setClientsByServer] = useState<Record<string, LanClientEvent[]>>({});

  const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([]);
  const [peers, setPeers] = useState<LanPeerInfo[]>([]);
  const [prefetching, setPrefetching] = useState(false);
  const [scanningLan, setScanningLan] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  const saveTimerRef = useRef<number | null>(null);
  const persistProfiles = useCallback(
    (nextProfiles: LanServerProfile[]) => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        void updateLanConfig({ lan_server_profiles: nextProfiles });
      }, 250);
    },
    [updateLanConfig],
  );

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  const quickDirOptions = useMemo<QuickDirOption[]>(() => {
    const seen = new Set<string>();
    const list: QuickDirOption[] = [];
    const add = (label: string, path: string | null | undefined) => {
      const clean = path?.trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      list.push({ label, path: clean });
    };

    add("Active Folder", defaultRoot);
    add("Home", homeDir);
    add("Left Pane", panes.left.rootPath);
    add("Right Pane", panes.right.rootPath);
    for (const d of drives) {
      add(`Drive: ${d.label}`, d.mount_point);
    }
    for (const f of favorites ?? []) {
      add(`Favorite: ${f.label}`, f.path);
    }
    return list;
  }, [defaultRoot, homeDir, panes.left.rootPath, panes.right.rootPath, drives, favorites]);

  const mergePeers = useCallback((prev: LanPeerInfo[], incoming: LanPeerInfo[]) => {
    const map = new Map<string, LanPeerInfo>();
    for (const p of prev) map.set(p.ip, p);
    for (const n of incoming) {
      const existing = map.get(n.ip);
      map.set(
        n.ip,
        existing
          ? {
              ...existing,
              ...n,
              mac: n.mac ?? existing.mac,
              interface: n.interface ?? existing.interface,
              hostname: n.hostname ?? existing.hostname,
              vendor: n.vendor ?? existing.vendor,
            }
          : n,
      );
    }
    return Array.from(map.values()).sort((a, b) => {
      const aNamed = a.hostname ? 1 : 0;
      const bNamed = b.hostname ? 1 : 0;
      if (aNamed !== bNamed) return bNamed - aNamed;
      const aVendor = a.vendor ? 1 : 0;
      const bVendor = b.vendor ? 1 : 0;
      if (aVendor !== bVendor) return bVendor - aVendor;
      return a.ip.localeCompare(b.ip);
    });
  }, []);

  const prefetchNetwork = useCallback(async () => {
    setPrefetching(true);
    try {
      const [ifaces, neighbors] = await Promise.all([
        ipc.lanServerListInterfaces().catch(() => []),
        ipc.lanServerListNeighbors().catch(() => []),
      ]);
      setInterfaces(ifaces);
      setPeers((prev) => mergePeers(prev, neighbors));

      void ipc
        .lanServerDiscoverMdns(1000)
        .then((mdnsPeers) => {
          if (mdnsPeers.length > 0) {
            setPeers((prev) => mergePeers(prev, mdnsPeers));
          }
        })
        .catch(() => {});
    } finally {
      setPrefetching(false);
    }
  }, [mergePeers]);

  const handleScanLan = useCallback(
    async (targetIp?: string | null) => {
      setScanningLan(true);
      try {
        const found = await ipc.lanServerScanLan(targetIp ?? null);
        setPeers(found);
        pushToast(
          "success",
          found.length === 0
            ? "Scan finished — no other LAN devices responded"
            : `Found ${found.length} LAN device${found.length === 1 ? "" : "s"}`,
        );
      } catch (err) {
        pushToast("error", `LAN scan failed: ${String(err)}`);
      } finally {
        setScanningLan(false);
      }
    },
    [pushToast],
  );

  // Hydrate all running server statuses + per-server logs + subscribe once to live events
  useEffect(() => {
    ipc
      .lanServerList()
      .then((list) => {
        if (list.length === 0) return;
        const map: Record<string, LanServerStatus> = {};
        for (const st of list) {
          const id = st.id || DEFAULT_LAN_SERVER_ID;
          map[id] = st;
        }
        setStatuses(map);

        setProfiles((prev) => {
          const next = [...prev];
          let changed = false;
          for (const st of list) {
            const id = st.id || DEFAULT_LAN_SERVER_ID;
            if (!next.some((p) => p.id === id)) {
              next.push({
                id,
                name: st.name || "LAN Server",
                root_dir: st.root_dir || defaultRoot || homeDir,
                port: st.port || 8080,
                bind_ip: st.bind_ip || "0.0.0.0",
                exclude_hidden: st.exclude_hidden ?? true,
                allowed_ips: st.allowed_ips ?? [],
                allow_localhost: st.allow_localhost ?? true,
                mdns_override: null,
              });
              changed = true;
            }
          }
          return changed ? next : prev;
        });

        for (const st of list) {
          const id = st.id || DEFAULT_LAN_SERVER_ID;
          ipc
            .lanServerUploads(id)
            .then((u) => setUploadsByServer((prev) => ({ ...prev, [id]: u })))
            .catch(() => {});
          ipc
            .lanServerClients(id)
            .then((c) => setClientsByServer((prev) => ({ ...prev, [id]: c })))
            .catch(() => {});
        }
      })
      .catch(() => {});

    void prefetchNetwork();

    let unlistenUpload: (() => void) | null = null;
    let unlistenClient: (() => void) | null = null;
    ipc
      .onLanUpload((evt) => {
        const sid = evt.server_id || DEFAULT_LAN_SERVER_ID;
        setUploadsByServer((prev) => ({
          ...prev,
          [sid]: [evt, ...(prev[sid] ?? [])].slice(0, 50),
        }));
      })
      .then((fn) => {
        unlistenUpload = fn;
      })
      .catch(() => {});
    ipc
      .onLanClient((evt) => {
        const sid = evt.server_id || DEFAULT_LAN_SERVER_ID;
        setClientsByServer((prev) => {
          const existing = prev[sid] ?? [];
          return {
            ...prev,
            [sid]: [evt, ...existing.filter((c) => c.client_ip !== evt.client_ip)].slice(0, 50),
          };
        });
      })
      .then((fn) => {
        unlistenClient = fn;
      })
      .catch(() => {});

    return () => {
      unlistenUpload?.();
      unlistenClient?.();
    };
  }, [defaultRoot, homeDir, prefetchNetwork]);

  const runningCount = useMemo(
    () => Object.values(statuses).filter((s) => s.running).length,
    [statuses],
  );

  const handleUpdateProfile = (id: string, patch: Partial<LanServerProfile>) => {
    setProfiles((prev) => {
      const next = prev.map((p) => (p.id === id ? { ...p, ...patch } : p));
      persistProfiles(next);
      return next;
    });
  };

  const handleAddServer = () => {
    if (profiles.length >= MAX_LAN_SERVERS) {
      pushToast("info", `Maximum of ${MAX_LAN_SERVERS} LAN server tabs reached`);
      return;
    }
    const created = createNextLanProfile(profiles, defaultRoot || homeDir);
    const next = [...profiles, created];
    setProfiles(next);
    setActiveId(created.id);
    persistProfiles(next);
  };

  const handleCloseTab = async (id: string) => {
    const st = statuses[id];
    if (st?.running) {
      try {
        await ipc.lanServerStop(id);
        setStatuses((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setUploadsByServer((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
        setClientsByServer((prev) => {
          const next = { ...prev };
          delete next[id];
          return next;
        });
      } catch (err) {
        pushToast("error", `Failed to stop server: ${String(err)}`);
        return;
      }
    }
    const { profiles: nextProfiles, nextActiveId } = removeLanProfile(
      profiles,
      id,
      defaultRoot || homeDir,
    );
    setProfiles(nextProfiles);
    if (activeId === id) {
      setActiveId(nextActiveId);
    }
    persistProfiles(nextProfiles);
  };

  const handleStopAll = async () => {
    try {
      await ipc.lanServerStopAll();
      setStatuses({});
      setUploadsByServer({});
      setClientsByServer({});
      pushToast("info", "Stopped all running LAN servers");
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const effectiveActiveId = profiles.some((p) => p.id === activeId)
    ? activeId
    : profiles[0]?.id ?? DEFAULT_LAN_SERVER_ID;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-900">
      {/* Top Header */}
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <Wifi className={`h-4 w-4 ${runningCount > 0 ? "text-emerald-400" : "text-zinc-400"}`} />
          <span className="font-semibold text-zinc-100">WiFi / LAN Web File Server</span>
          {runningCount > 0 && (
            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
              {runningCount} running
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {runningCount >= 2 && (
            <button
              type="button"
              onClick={() => void handleStopAll()}
              className="flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-rose-500/20"
              title="Stop all running LAN servers"
            >
              <PowerOff className="h-3.5 w-3.5" />
              <span>Stop All</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowInfo(true)}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-amber-300"
            title="How WiFi / LAN Web File Server works"
            aria-label="How WiFi / LAN Web File Server works"
          >
            <Info className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Close"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Multi-Server Tab Bar */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-zinc-800 bg-zinc-950/60 px-3 py-1.5 text-xs">
        {profiles.map((p) => {
          const st = statuses[p.id];
          const isActive = p.id === effectiveActiveId;
          const isRunning = Boolean(st?.running);
          const displayPort = isRunning ? st?.port ?? p.port : p.port;
          return (
            <div
              key={p.id}
              className={`group flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 transition ${
                isActive
                  ? "border-amber-500/50 bg-zinc-800 text-zinc-100"
                  : "border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200"
              }`}
            >
              <button
                type="button"
                onClick={() => setActiveId(p.id)}
                className="flex items-center gap-1.5 text-left"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    isRunning ? "bg-emerald-400" : "bg-zinc-600"
                  }`}
                />
                <span className="max-w-[130px] truncate font-medium">
                  {p.name.trim() || "LAN Server"}
                </span>
                <span className="rounded bg-zinc-950/70 px-1 py-0.5 font-mono text-[10px] text-zinc-400">
                  :{displayPort}
                </span>
              </button>
              {(profiles.length > 1 || isRunning) && (
                <button
                  type="button"
                  onClick={() => void handleCloseTab(p.id)}
                  title={isRunning ? `Stop and remove "${p.name}"` : `Remove "${p.name}"`}
                  aria-label={`Remove ${p.name}`}
                  className="rounded p-0.5 text-zinc-500 hover:bg-zinc-700 hover:text-rose-300"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          );
        })}

        <button
          type="button"
          disabled={profiles.length >= MAX_LAN_SERVERS}
          onClick={handleAddServer}
          className="ml-1 flex shrink-0 items-center gap-1 rounded-md border border-dashed border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:border-amber-500/50 hover:bg-zinc-800 hover:text-amber-300 disabled:opacity-40"
          title={`Add another LAN server (up to ${MAX_LAN_SERVERS})`}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>New Server</span>
        </button>
      </div>

      {/* Per-Server View Container (keeps inactive tabs alive in memory) */}
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="mx-auto w-full max-w-2xl">
          {profiles.map((p) => (
            <div key={p.id} className={p.id === effectiveActiveId ? "block" : "hidden"}>
              <LanServerInstanceView
                profile={p}
                defaultRoot={defaultRoot}
                status={statuses[p.id] ?? null}
                uploads={uploadsByServer[p.id] ?? []}
                clients={clientsByServer[p.id] ?? []}
                interfaces={interfaces}
                peers={peers}
                prefetching={prefetching}
                scanningLan={scanningLan}
                onRefreshNetwork={prefetchNetwork}
                onScanLan={handleScanLan}
                onUpdateProfile={(patch) => handleUpdateProfile(p.id, patch)}
                onStatusChange={(next) =>
                  setStatuses((prev) => ({
                    ...prev,
                    [p.id]: next,
                  }))
                }
                onClearUploads={() =>
                  setUploadsByServer((prev) => ({
                    ...prev,
                    [p.id]: [],
                  }))
                }
                onClearClients={() =>
                  setClientsByServer((prev) => ({
                    ...prev,
                    [p.id]: [],
                  }))
                }
                quickDirOptions={quickDirOptions}
              />
            </div>
          ))}
        </div>
      </div>

      {showInfo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-4"
          onClick={() => setShowInfo(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="lan-info-title"
            className="w-full max-w-md rounded-xl border border-zinc-700 bg-zinc-900 p-5 text-xs shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Info className="h-4 w-4 text-amber-400" />
                <h3 id="lan-info-title" className="text-sm font-semibold text-zinc-100">
                  How WiFi / LAN File Server Works
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                aria-label="Close help dialog"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mb-3 text-zinc-300">
              Run up to <strong className="text-zinc-100">{MAX_LAN_SERVERS} independent</strong>{" "}
              LAN/WiFi file servers at the same time — each with its own folder, port, bind IP,
              optional PIN, IP allowlist, QR code, and live upload/connection monitor.
            </p>

            <ol className="mb-3 space-y-2 text-zinc-300">
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 font-semibold text-amber-300">
                  1
                </span>
                <span>
                  <strong className="text-zinc-100">Add &amp; name shares:</strong> Click{" "}
                  <strong className="text-zinc-100">+ New Server</strong> to spin up separate tabs
                  (e.g. Photos on <span className="font-mono text-zinc-100">:8080</span>, Docs on{" "}
                  <span className="font-mono text-zinc-100">:8081</span>).
                </span>
              </li>
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 font-semibold text-amber-300">
                  2
                </span>
                <span>
                  <strong className="text-zinc-100">Choose Bind IP &amp; access rules:</strong> Use
                  one-click <strong className="text-zinc-100">Your IP</strong> copy, or expand{" "}
                  <strong className="text-zinc-100">Allowed Client IPs</strong> to lock a share to
                  specific IPs/CIDRs (hot-reloadable live).
                </span>
              </li>
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 font-semibold text-amber-300">
                  3
                </span>
                <span>
                  <strong className="text-zinc-100">Browser features:</strong> Clients get smart
                  auto-refresh (<span className="font-mono text-zinc-100">Off/2s/3s/5s</span>),
                  multi-file/folder selection, and streaming ZIP downloads.
                </span>
              </li>
            </ol>

            <div className="mb-4 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5 text-[11px] text-zinc-400">
              <strong className="text-zinc-200">Note:</strong> Server tabs are saved automatically
              in <span className="font-mono">config.json</span> (PINs are never stored to disk).
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowInfo(false)}
                className="rounded bg-amber-500 px-3.5 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
