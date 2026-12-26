import React, { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FolderOpen,
  Loader2,
  Power,
  Wifi,
  X,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import { useXolenStore } from "../../store/useXolenStore";
import { FolderPickerDialog } from "../dialogs/FolderPickerDialog";
import type { LanServerStatus, PortCheckResult } from "../../types/vfs";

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
  const pushToast = useXolenStore((s) => s.pushToast);

  const [status, setStatus] = useState<LanServerStatus | null>(null);
  const [rootDir, setRootDir] = useState(defaultRoot);
  const [showPicker, setShowPicker] = useState(false);

  const [portInput, setPortInput] = useState("8080");
  const [portCheck, setPortCheck] = useState<PortCheckResult | null>(null);
  const [checkingPort, setCheckingPort] = useState(false);

  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedPort = useMemo(() => {
    if (!/^\d+$/.test(portInput.trim())) return null;
    const n = Number(portInput.trim());
    if (!Number.isInteger(n) || n < 1 || n > 65535) return null;
    return n;
  }, [portInput]);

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

  useEffect(() => {
    ipc.lanServerStatus().then((st) => {
      setStatus(st);
      if (st.root_dir) setRootDir(st.root_dir);
      if (st.port) setPortInput(String(st.port));
    });
  }, []);

  useEffect(() => {
    if (!status?.running && defaultRoot && !rootDir) {
      setRootDir(defaultRoot);
    }
  }, [defaultRoot, rootDir, status?.running]);

  // Debounced device port availability check while server is stopped
  useEffect(() => {
    if (status?.running) {
      setPortCheck(null);
      setCheckingPort(false);
      return;
    }
    if (parsedPort === null) {
      setPortCheck(null);
      setCheckingPort(false);
      return;
    }

    let cancelled = false;
    setCheckingPort(true);
    const timer = window.setTimeout(() => {
      ipc
        .lanServerCheckPort(parsedPort)
        .then((res) => {
          if (!cancelled) setPortCheck(res);
        })
        .catch(() => {
          if (!cancelled) setPortCheck(null);
        })
        .finally(() => {
          if (!cancelled) setCheckingPort(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [parsedPort, status?.running]);

  const handleCopyUrl = async () => {
    if (!status?.url) return;
    try {
      await navigator.clipboard.writeText(status.url);
      setCopiedUrl(true);
      pushToast("success", "Copied LAN server address to clipboard");
      window.setTimeout(() => setCopiedUrl(false), 1500);
    } catch {
      pushToast("error", "Could not access system clipboard");
    }
  };

  const handleToggle = async () => {
    setError(null);
    try {
      if (status?.running) {
        const next = await ipc.lanServerStop();
        setStatus(next);
        return;
      }

      if (!rootDir.trim()) {
        setError("Please select a shared folder before starting the server.");
        return;
      }
      if (parsedPort === null) {
        setError("Port must be a number between 1 and 65535.");
        return;
      }

      // Final synchronous device port check right before binding
      setCheckingPort(true);
      const check = await ipc.lanServerCheckPort(parsedPort);
      setPortCheck(check);
      setCheckingPort(false);
      if (!check.available) {
        setError(
          check.suggested_port
            ? `Port ${parsedPort} is already in use. Try port ${check.suggested_port}.`
            : `Port ${parsedPort} is already in use.`,
        );
        return;
      }

      const next = await ipc.lanServerStart(rootDir.trim(), parsedPort, pin.trim() || null);
      setStatus(next);
    } catch (err) {
      setCheckingPort(false);
      setError(String(err));
    }
  };

  const selectedQuickPath = quickDirOptions.some((o) => o.path === rootDir) ? rootDir : "";
  const isPortBlocked =
    !status?.running &&
    (parsedPort === null || (portCheck !== null && portCheck.port === parsedPort && !portCheck.available));

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-900">
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <Wifi className={`h-4 w-4 ${status?.running ? "text-emerald-400" : "text-zinc-400"}`} />
          <span className="font-semibold text-zinc-100">WiFi / LAN Web File Server</span>
        </div>
        <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="mx-auto w-full max-w-xl space-y-4 text-xs">
          {error && <div className="rounded bg-rose-500/15 px-3 py-2 text-rose-300">{error}</div>}

          <div className="space-y-3">
            {/* Shared Folder with quick-select dropdown and browse dialog */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="lan-shared-folder" className="text-zinc-400">
                  Shared Folder
                </label>
                {quickDirOptions.length > 0 && (
                  <select
                    aria-label="Quick select shared folder"
                    disabled={status?.running}
                    value={selectedQuickPath}
                    onChange={(e) => {
                      if (e.target.value) {
                        setRootDir(e.target.value);
                        setError(null);
                      }
                    }}
                    className="max-w-[260px] rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200 disabled:opacity-60"
                  >
                    <option value="">Quick select folder…</option>
                    {quickDirOptions.map((opt) => (
                      <option key={opt.path} value={opt.path}>
                        {opt.label} — {opt.path}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex items-center gap-2">
                <input
                  id="lan-shared-folder"
                  type="text"
                  disabled={status?.running}
                  value={rootDir}
                  onChange={(e) => {
                    setRootDir(e.target.value);
                    setError(null);
                  }}
                  placeholder="/path/to/share"
                  className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-zinc-100 disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={status?.running}
                  onClick={() => setShowPicker(true)}
                  className="flex shrink-0 items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-700 disabled:opacity-60"
                  title="Browse and select shared directory"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                  <span>Browse</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Port with real-time device availability check */}
              <div className="space-y-1">
                <label htmlFor="lan-port" className="text-zinc-400">
                  Port
                </label>
                <input
                  id="lan-port"
                  type="number"
                  min={1}
                  max={65535}
                  disabled={status?.running}
                  value={portInput}
                  onChange={(e) => {
                    setPortInput(e.target.value);
                    setError(null);
                  }}
                  className={`w-full rounded border bg-zinc-950 px-2.5 py-1.5 font-mono text-zinc-100 disabled:opacity-60 ${
                    !status?.running &&
                    portCheck &&
                    portCheck.port === parsedPort &&
                    !portCheck.available
                      ? "border-rose-500/70"
                      : !status?.running &&
                          portCheck &&
                          portCheck.port === parsedPort &&
                          portCheck.available
                        ? "border-emerald-500/60"
                        : "border-zinc-700"
                  }`}
                />
                {!status?.running && (
                  <div className="flex min-h-[18px] flex-wrap items-center gap-1.5 text-[11px]">
                    {parsedPort === null ? (
                      <span className="flex items-center gap-1 text-rose-400">
                        <AlertCircle className="h-3 w-3 shrink-0" />
                        Enter a valid port (1–65535)
                      </span>
                    ) : checkingPort ? (
                      <span className="flex items-center gap-1 text-zinc-400">
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Checking port availability…
                      </span>
                    ) : portCheck && portCheck.port === parsedPort ? (
                      portCheck.available ? (
                        <span className="flex items-center gap-1 text-emerald-400">
                          <CheckCircle2 className="h-3 w-3 shrink-0" />
                          Port {parsedPort} is available
                        </span>
                      ) : (
                        <span className="flex flex-wrap items-center gap-1.5 text-rose-400">
                          <span className="flex items-center gap-1">
                            <AlertCircle className="h-3 w-3 shrink-0" />
                            Port {parsedPort} is in use
                          </span>
                          {portCheck.suggested_port && (
                            <button
                              type="button"
                              onClick={() => {
                                setPortInput(String(portCheck.suggested_port));
                                setError(null);
                              }}
                              className="rounded border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-300 hover:bg-amber-500/25"
                            >
                              Use {portCheck.suggested_port}
                            </button>
                          )}
                        </span>
                      )
                    ) : null}
                  </div>
                )}
              </div>

              {/* Optional PIN with Eye show/hide toggle */}
              <div className="space-y-1">
                <label htmlFor="lan-pin" className="text-zinc-400">
                  Optional PIN
                </label>
                <div className="relative">
                  <input
                    id="lan-pin"
                    type={showPin ? "text" : "password"}
                    disabled={status?.running}
                    placeholder="Leave blank for open LAN"
                    value={pin}
                    onChange={(e) => setPin(e.target.value)}
                    className="w-full rounded border border-zinc-700 bg-zinc-950 py-1.5 pl-2.5 pr-9 text-zinc-100 disabled:opacity-60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPin((v) => !v)}
                    aria-label={showPin ? "Hide PIN" : "Show PIN"}
                    title={showPin ? "Hide PIN" : "Show PIN"}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  >
                    {showPin ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={isPortBlocked || checkingPort}
            onClick={() => void handleToggle()}
            className={`flex w-full items-center justify-center gap-2 rounded py-2 font-semibold transition disabled:opacity-50 ${
              status?.running
                ? "bg-rose-600 text-white hover:bg-rose-500"
                : "bg-emerald-600 text-white hover:bg-emerald-500"
            }`}
          >
            <Power className="h-4 w-4" />
            {status?.running ? "Stop LAN Web Server" : "Start LAN Web Server"}
          </button>

          {status?.running && status.url && (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-emerald-500/30 bg-zinc-950 p-4 text-center">
              <div className="text-zinc-400">
                Open this address from your phone or another PC on the same WiFi/LAN:
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <div className="rounded bg-zinc-900 px-3 py-1.5 font-mono text-sm font-semibold text-amber-400 select-all">
                  {status.url}
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className={`flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition ${
                    copiedUrl
                      ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                      : "border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                  }`}
                  title="Copy LAN server address to clipboard"
                >
                  {copiedUrl ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
              {status.qr_svg && (
                <div
                  className="rounded border border-zinc-800 bg-zinc-950 p-2"
                  dangerouslySetInnerHTML={{ __html: status.qr_svg }}
                />
              )}
              {status.pin_protected && (
                <span className="text-[11px] text-emerald-400">PIN protection active</span>
              )}
            </div>
          )}
        </div>
      </div>

      {showPicker && (
        <FolderPickerDialog
          title="Select Shared Folder"
          initialPath={rootDir || defaultRoot || homeDir}
          onSelect={(path) => {
            setRootDir(path);
            setError(null);
            setShowPicker(false);
          }}
          onClose={() => setShowPicker(false)}
        />
      )}
    </div>
  );
};
