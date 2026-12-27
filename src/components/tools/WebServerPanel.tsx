import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FolderOpen,
  Info,
  Loader2,
  Power,
  Radar,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  Wifi,
  X,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes } from "../../lib/format";
import {
  deriveSubnetCidr,
  removeIpHistoryEntry,
  updateIpHistoryLabel,
  upsertIpHistory,
  validateIpOrCidr,
} from "../../lib/lanIp";
import { useXolenStore } from "../../store/useXolenStore";
import { FolderPickerDialog } from "../dialogs/FolderPickerDialog";
import { LanIpCombobox } from "./LanIpCombobox";
import type {
  FirewallStatus,
  LanClientEvent,
  LanPeerInfo,
  LanServerStatus,
  LanUploadEvent,
  NetworkInterfaceInfo,
  PortCheckResult,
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
  const platform = useXolenStore((s) => s.platform);
  const panes = useXolenStore((s) => s.panes);
  const drives = useXolenStore((s) => s.drives);
  const favorites = useXolenStore((s) => s.config.favorites);
  const bindHistory = useXolenStore((s) => s.config.lan_bind_ip_history) ?? [];
  const allowedHistory = useXolenStore((s) => s.config.lan_allowed_ip_history) ?? [];
  const updateLanConfig = useXolenStore((s) => s.updateLanConfig);
  const activePane = useXolenStore((s) => s.activePane);
  const navigateRoot = useXolenStore((s) => s.navigateRoot);
  const selectWorkspacePage = useXolenStore((s) => s.selectWorkspacePage);
  const pushToast = useXolenStore((s) => s.pushToast);

  const isMobile = platform.platform === "android" || platform.platform === "ios";
  const isLinuxDesktop = platform.platform === "linux" && !isMobile;

  const [status, setStatus] = useState<LanServerStatus | null>(null);
  const [uploads, setUploads] = useState<LanUploadEvent[]>([]);
  const [clients, setClients] = useState<LanClientEvent[]>([]);
  const [rootDir, setRootDir] = useState(defaultRoot);
  const [showPicker, setShowPicker] = useState(false);

  const [bindIp, setBindIp] = useState("0.0.0.0");
  const [allowedIps, setAllowedIps] = useState<string[]>([]);
  const [allowInput, setAllowInput] = useState("");
  const [pendingPublicRule, setPendingPublicRule] = useState<{
    normalized: string;
    label?: string | null;
  } | null>(null);
  const [allowLocalhost, setAllowLocalhost] = useState(true);
  const [mdnsOverride, setMdnsOverride] = useState<boolean | null>(null);

  const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([]);
  const [peers, setPeers] = useState<LanPeerInfo[]>([]);
  const [prefetching, setPrefetching] = useState(false);
  const [scanningLan, setScanningLan] = useState(false);

  const [firewallStatus, setFirewallStatus] = useState<FirewallStatus | null>(null);
  const [firewallBusy, setFirewallBusy] = useState<"apply" | "remove" | null>(null);
  const [copiedKey, setCopiedKey] = useState<"ip" | "local" | "fw-apply" | "fw-remove" | null>(
    null,
  );

  const [portInput, setPortInput] = useState("8080");
  const [portCheck, setPortCheck] = useState<PortCheckResult | null>(null);
  const [checkingPort, setCheckingPort] = useState(false);

  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [excludeHidden, setExcludeHidden] = useState(true);

  const [showInfo, setShowInfo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedPort = useMemo(() => {
    if (!/^\d+$/.test(portInput.trim())) return null;
    const n = Number(portInput.trim());
    if (!Number.isInteger(n) || n < 1 || n > 65535) return null;
    return n;
  }, [portInput]);

  const bindValidation = useMemo(() => {
    const clean = bindIp.trim() || "0.0.0.0";
    return validateIpOrCidr(clean, false);
  }, [bindIp]);

  const effectiveMdns = status?.running
    ? Boolean(status.mdns_enabled)
    : mdnsOverride !== null
      ? mdnsOverride
      : allowedIps.length === 0;

  const primarySubnet = useMemo(() => {
    const candidate =
      bindIp.trim() && bindIp.trim() !== "0.0.0.0"
        ? bindIp.trim()
        : interfaces.find((i) => !i.is_ipv6 && !i.is_loopback)?.ip ?? "";
    return candidate ? deriveSubnetCidr(candidate) : null;
  }, [bindIp, interfaces]);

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

  const prefetchNetwork = useCallback(async () => {
    setPrefetching(true);
    try {
      const [ifaces, neighbors] = await Promise.all([
        ipc.lanServerListInterfaces().catch(() => []),
        ipc.lanServerListNeighbors().catch(() => []),
      ]);
      setInterfaces(ifaces);
      setPeers((prev) => {
        const map = new Map<string, LanPeerInfo>();
        for (const p of prev) map.set(p.ip, p);
        for (const n of neighbors) {
          const existing = map.get(n.ip);
          map.set(n.ip, existing ? { ...existing, ...n, mac: n.mac ?? existing.mac } : n);
        }
        return Array.from(map.values()).sort((a, b) => a.ip.localeCompare(b.ip));
      });
    } finally {
      setPrefetching(false);
    }
  }, []);

  const refreshFirewallStatus = useCallback(
    async (portVal: number, bindVal: string, rules: string[]) => {
      if (!isLinuxDesktop) return;
      try {
        const fw = await ipc.lanServerFirewallStatus(portVal, bindVal || "0.0.0.0", rules);
        setFirewallStatus(fw);
      } catch {
        setFirewallStatus(null);
      }
    },
    [isLinuxDesktop],
  );

  useEffect(() => {
    ipc.lanServerStatus().then((st) => {
      setStatus(st);
      if (st.root_dir) setRootDir(st.root_dir);
      if (st.port) setPortInput(String(st.port));
      if (st.bind_ip) setBindIp(st.bind_ip);
      if (Array.isArray(st.allowed_ips)) setAllowedIps(st.allowed_ips);
      if (typeof st.allow_localhost === "boolean") setAllowLocalhost(st.allow_localhost);
      if (typeof st.exclude_hidden === "boolean") setExcludeHidden(st.exclude_hidden);
    });
    ipc
      .lanServerUploads()
      .then(setUploads)
      .catch(() => {});
    ipc
      .lanServerClients()
      .then(setClients)
      .catch(() => {});

    void prefetchNetwork();

    let unlistenUpload: (() => void) | null = null;
    let unlistenClient: (() => void) | null = null;
    ipc
      .onLanUpload((evt) => {
        setUploads((prev) => [evt, ...prev].slice(0, 50));
      })
      .then((fn) => {
        unlistenUpload = fn;
      })
      .catch(() => {});
    ipc
      .onLanClient((evt) => {
        setClients((prev) => [evt, ...prev.filter((c) => c.client_ip !== evt.client_ip)].slice(0, 50));
      })
      .then((fn) => {
        unlistenClient = fn;
      })
      .catch(() => {});

    return () => {
      unlistenUpload?.();
      unlistenClient?.();
    };
  }, [prefetchNetwork]);

  useEffect(() => {
    if (!status?.running && defaultRoot && !rootDir) {
      setRootDir(defaultRoot);
    }
  }, [defaultRoot, rootDir, status?.running]);

  // Debounced device port availability check against selected bind IP while server is stopped
  useEffect(() => {
    if (status?.running) {
      setPortCheck(null);
      setCheckingPort(false);
      return;
    }
    if (parsedPort === null || !bindValidation.valid) {
      setPortCheck(null);
      setCheckingPort(false);
      return;
    }

    const cleanBind = bindIp.trim() || "0.0.0.0";
    let cancelled = false;
    setCheckingPort(true);
    const timer = window.setTimeout(() => {
      ipc
        .lanServerCheckPort(parsedPort, cleanBind)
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
  }, [parsedPort, bindIp, bindValidation.valid, status?.running]);

  // Keep firewall status & tailored commands up to date (Linux desktop only)
  useEffect(() => {
    if (!isLinuxDesktop || parsedPort === null || !bindValidation.valid) return;
    const timer = window.setTimeout(() => {
      void refreshFirewallStatus(parsedPort, bindIp.trim() || "0.0.0.0", allowedIps);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [isLinuxDesktop, parsedPort, bindIp, bindValidation.valid, allowedIps, refreshFirewallStatus]);

  const handleScanLan = async () => {
    setScanningLan(true);
    try {
      const target =
        bindIp.trim() && bindIp.trim() !== "0.0.0.0" ? bindIp.trim() : null;
      const found = await ipc.lanServerScanLan(target);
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
  };

  const applyLiveAccessControl = async (nextRules: string[], nextAllowLocal: boolean) => {
    if (!status?.running) return;
    try {
      const next = await ipc.lanServerUpdateAccess(nextRules, nextAllowLocal);
      setStatus(next);
      pushToast("success", "Updated allowed client IPs live");
    } catch (err) {
      pushToast("error", `Failed to update access control: ${String(err)}`);
    }
  };

  const commitAllowedRule = async (
    raw: string,
    label?: string | null,
    skipPublicConfirm = false,
  ) => {
    const check = validateIpOrCidr(raw, true);
    if (!check.valid) {
      setError(check.error || "Invalid IP address or CIDR");
      return;
    }
    if (!check.isPrivate && !skipPublicConfirm) {
      setPendingPublicRule({ normalized: check.normalized, label });
      return;
    }

    setPendingPublicRule(null);
    setError(null);
    const exists = allowedIps.some((r) => r.toLowerCase() === check.normalized.toLowerCase());
    const nextRules = exists ? allowedIps : [...allowedIps, check.normalized];
    setAllowedIps(nextRules);
    setAllowInput("");

    const nextHistory = upsertIpHistory(allowedHistory, check.normalized, label);
    await updateLanConfig({ lan_allowed_ip_history: nextHistory });

    if (status?.running) {
      await applyLiveAccessControl(nextRules, allowLocalhost);
    }
  };

  const handleRemoveAllowedRule = async (rule: string) => {
    const nextRules = allowedIps.filter((r) => r !== rule);
    setAllowedIps(nextRules);
    if (status?.running) {
      await applyLiveAccessControl(nextRules, allowLocalhost);
    }
  };

  const handleToggleAllowLocalhost = async (checked: boolean) => {
    setAllowLocalhost(checked);
    if (status?.running) {
      await applyLiveAccessControl(allowedIps, checked);
    }
  };

  const handleToggleMdns = async (checked: boolean) => {
    setMdnsOverride(checked);
    if (status?.running) {
      try {
        const next = await ipc.lanServerSetMdns(checked);
        setStatus(next);
        pushToast(
          "info",
          checked ? "mDNS (xolen.local) broadcast enabled" : "mDNS broadcast disabled",
        );
      } catch (err) {
        pushToast("error", `Failed to update mDNS: ${String(err)}`);
      }
    }
  };

  const handleCopyText = async (
    value: string,
    key: "ip" | "local" | "fw-apply" | "fw-remove",
    msg: string,
  ) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      pushToast("success", msg);
      window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1500);
    } catch {
      pushToast("error", "Could not access system clipboard");
    }
  };

  const handleFirewallAction = async (action: "apply" | "remove") => {
    if (parsedPort === null) return;
    setFirewallBusy(action);
    try {
      const msg = await ipc.lanServerFirewallAction(
        action,
        parsedPort,
        bindIp.trim() || "0.0.0.0",
        allowedIps,
      );
      pushToast("success", msg);
      await refreshFirewallStatus(parsedPort, bindIp.trim() || "0.0.0.0", allowedIps);
    } catch (err) {
      pushToast("error", String(err));
    } finally {
      setFirewallBusy(null);
    }
  };

  const handleToggle = async () => {
    setError(null);
    try {
      if (status?.running) {
        const next = await ipc.lanServerStop();
        setStatus(next);
        setUploads([]);
        setClients([]);
        return;
      }

      if (!rootDir.trim()) {
        setError("Please select a shared folder before starting the server.");
        return;
      }
      if (!bindValidation.valid) {
        setError(bindValidation.error || "Invalid bind IP address.");
        return;
      }
      if (parsedPort === null) {
        setError("Port must be a number between 1 and 65535.");
        return;
      }

      const cleanBind = bindValidation.normalized || "0.0.0.0";

      // Final synchronous device port check right before binding
      setCheckingPort(true);
      const check = await ipc.lanServerCheckPort(parsedPort, cleanBind);
      setPortCheck(check);
      setCheckingPort(false);
      if (!check.available) {
        setError(
          check.suggested_port
            ? `Port ${parsedPort} is already in use on ${cleanBind}. Try port ${check.suggested_port}.`
            : `Port ${parsedPort} is already in use on ${cleanBind}.`,
        );
        return;
      }

      const next = await ipc.lanServerStart({
        rootDir: rootDir.trim(),
        port: parsedPort,
        bindIp: cleanBind,
        pin: pin.trim() || null,
        excludeHidden,
        allowedIps,
        allowLocalhost,
        mdnsEnabled: mdnsOverride,
      });
      setStatus(next);
      setClients([]);

      // Save bind IP & allowed IPs into history
      let nextBindHistory = bindHistory;
      if (cleanBind !== "0.0.0.0") {
        nextBindHistory = upsertIpHistory(nextBindHistory, cleanBind);
      }
      let nextAllowedHistory = allowedHistory;
      for (const rule of allowedIps) {
        nextAllowedHistory = upsertIpHistory(nextAllowedHistory, rule);
      }
      await updateLanConfig({
        lan_bind_ip_history: nextBindHistory,
        lan_allowed_ip_history: nextAllowedHistory,
      });
    } catch (err) {
      setCheckingPort(false);
      setError(String(err));
    }
  };

  const selectedQuickPath = quickDirOptions.some((o) => o.path === rootDir) ? rootDir : "";
  const isPortBlocked =
    !status?.running &&
    (parsedPort === null ||
      !bindValidation.valid ||
      (portCheck !== null && portCheck.port === parsedPort && !portCheck.available));

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-900">
      <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2">
          <Wifi className={`h-4 w-4 ${status?.running ? "text-emerald-400" : "text-zinc-400"}`} />
          <span className="font-semibold text-zinc-100">WiFi / LAN Web File Server</span>
          {status?.running && (
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                (status.allowed_ips?.length ?? 0) > 0
                  ? "bg-amber-500/20 text-amber-300"
                  : "bg-emerald-500/15 text-emerald-300"
              }`}
            >
              {(status.allowed_ips?.length ?? 0) > 0
                ? `Restricted (${status.allowed_ips?.length})`
                : "Open LAN"}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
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

      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        <div className="mx-auto w-full max-w-2xl space-y-4 text-xs">
          {error && (
            <div className="flex items-center justify-between gap-2 rounded bg-rose-500/15 px-3 py-2 text-rose-300">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => setError(null)}
                className="rounded p-0.5 hover:bg-rose-500/20"
                aria-label="Dismiss error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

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

            {/* Bind IP / Network Interface */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="lan-bind-ip" className="text-zinc-400">
                  Bind IP / Interface{" "}
                  <span className="text-[10px] text-zinc-500">
                    (0.0.0.0 = all interfaces, 127.0.0.1 = this device only)
                  </span>
                </label>
                <button
                  type="button"
                  disabled={prefetching}
                  onClick={() => void prefetchNetwork()}
                  className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
                  title="Refresh local network interfaces and neighbor table"
                >
                  <RefreshCw className={`h-3 w-3 ${prefetching ? "animate-spin" : ""}`} />
                  <span>Refresh IPs</span>
                </button>
              </div>

              <LanIpCombobox
                id="lan-bind-ip"
                mode="bind"
                value={bindIp}
                onChange={(next) => {
                  setBindIp(next);
                  setError(null);
                }}
                onCommit={(ip, label) => {
                  setBindIp(ip);
                  if (ip.trim() && ip.trim() !== "0.0.0.0") {
                    const nextHist = upsertIpHistory(bindHistory, ip, label);
                    void updateLanConfig({ lan_bind_ip_history: nextHist });
                  }
                }}
                placeholder="0.0.0.0 (or pick Wi-Fi / Ethernet / VPN IP)"
                disabled={status?.running}
                history={bindHistory}
                onRemoveHistory={(ip) => {
                  void updateLanConfig({
                    lan_bind_ip_history: removeIpHistoryEntry(bindHistory, ip),
                  });
                }}
                onEditHistoryLabel={(ip, label) => {
                  void updateLanConfig({
                    lan_bind_ip_history: updateIpHistoryLabel(bindHistory, ip, label),
                  });
                }}
                onClearHistory={() => {
                  void updateLanConfig({ lan_bind_ip_history: [] });
                }}
                interfaces={interfaces}
                peers={peers}
              />

              {!bindValidation.valid && bindIp.trim() && (
                <div className="flex items-center gap-1 text-[11px] text-rose-400">
                  <AlertCircle className="h-3 w-3 shrink-0" />
                  <span>{bindValidation.error}</span>
                </div>
              )}
              {bindValidation.valid && !bindValidation.isPrivate && (
                <div className="flex items-center gap-1 text-[11px] text-amber-300">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  <span>
                    Public/non-private bind IP selected. Make sure you restrict client IPs or use a
                    firewall.
                  </span>
                </div>
              )}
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
                          Port {parsedPort} is available on {bindIp.trim() || "0.0.0.0"}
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

            {/* Dedicated / Allowed Client IPs (Access Control) */}
            <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                  <Shield className="h-3.5 w-3.5 text-amber-400" />
                  <span>Allowed Client IPs (Access Control)</span>
                  {status?.running && (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-normal text-emerald-300">
                      Live
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {primarySubnet && !allowedIps.includes(primarySubnet) && (
                    <button
                      type="button"
                      onClick={() => void commitAllowedRule(primarySubnet, "Local Subnet")}
                      className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-mono text-[10px] text-zinc-300 hover:bg-zinc-700 hover:text-amber-300"
                      title={`Allow entire local subnet ${primarySubnet}`}
                    >
                      + {primarySubnet}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={scanningLan}
                    onClick={() => void handleScanLan()}
                    className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
                    title="Actively probe your local /24 subnet for reachable devices"
                  >
                    {scanningLan ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Radar className="h-3 w-3 text-emerald-400" />
                    )}
                    <span>{scanningLan ? "Scanning…" : "Scan LAN"}</span>
                  </button>
                </div>
              </div>

              <p className="text-[11px] text-zinc-400">
                Leave empty to allow any device on the network. Add exact IPv4/IPv6 addresses or
                CIDR subnets (e.g. <span className="font-mono text-zinc-200">192.168.1.42</span> or{" "}
                <span className="font-mono text-zinc-200">192.168.1.0/24</span>) to block all
                other clients. Changes apply immediately even while running.
              </p>

              <LanIpCombobox
                id="lan-allowed-ip"
                mode="client"
                value={allowInput}
                onChange={(next) => {
                  setAllowInput(next);
                  setPendingPublicRule(null);
                  setError(null);
                }}
                onCommit={(ip, label) => {
                  void commitAllowedRule(ip, label);
                }}
                placeholder="Search saved / discovered IPs or enter IP / CIDR"
                history={allowedHistory}
                onRemoveHistory={(ip) => {
                  void updateLanConfig({
                    lan_allowed_ip_history: removeIpHistoryEntry(allowedHistory, ip),
                  });
                }}
                onEditHistoryLabel={(ip, label) => {
                  void updateLanConfig({
                    lan_allowed_ip_history: updateIpHistoryLabel(allowedHistory, ip, label),
                  });
                }}
                onClearHistory={() => {
                  void updateLanConfig({ lan_allowed_ip_history: [] });
                }}
                interfaces={interfaces}
                peers={peers}
                commitLabel="Allow"
              />

              {pendingPublicRule && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-200">
                  <div className="flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span>
                      <strong className="font-mono">{pendingPublicRule.normalized}</strong> is
                      outside private/LAN IP ranges. Allow it anyway?
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void commitAllowedRule(
                          pendingPublicRule.normalized,
                          pendingPublicRule.label,
                          true,
                        )
                      }
                      className="rounded bg-amber-500 px-2 py-0.5 text-[10px] font-semibold text-zinc-950 hover:bg-amber-400"
                    >
                      Allow anyway
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingPublicRule(null)}
                      className="rounded border border-zinc-700 px-2 py-0.5 text-[10px] text-zinc-300 hover:bg-zinc-800"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {allowedIps.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {allowedIps.map((rule) => {
                    const check = validateIpOrCidr(rule, true);
                    const savedLabel = allowedHistory.find(
                      (h) => h.value.toLowerCase() === rule.toLowerCase(),
                    )?.label;
                    return (
                      <span
                        key={rule}
                        className={`inline-flex items-center gap-1.5 rounded border px-2 py-1 font-mono text-[11px] ${
                          check.isPrivate
                            ? "border-amber-500/40 bg-amber-500/10 text-amber-200"
                            : "border-rose-500/40 bg-rose-500/10 text-rose-200"
                        }`}
                      >
                        <span>{rule}</span>
                        {savedLabel && (
                          <span className="font-sans text-[10px] text-zinc-400">
                            ({savedLabel})
                          </span>
                        )}
                        {!check.isPrivate && (
                          <span className="rounded bg-rose-500/20 px-1 text-[9px] uppercase">
                            public
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleRemoveAllowedRule(rule)}
                          className="rounded p-0.5 hover:bg-zinc-800 hover:text-zinc-100"
                          title={`Remove ${rule}`}
                          aria-label={`Remove ${rule}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => {
                      setAllowedIps([]);
                      if (status?.running) {
                        void applyLiveAccessControl([], allowLocalhost);
                      }
                    }}
                    className="rounded px-1.5 py-1 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                  >
                    Clear all
                  </button>
                </div>
              ) : (
                <div className="text-[11px] text-zinc-500">
                  No IP restrictions — all devices on the reachable network can access this server.
                </div>
              )}

              <div className="flex flex-wrap gap-3 pt-1">
                <label className="flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-zinc-300">
                  <input
                    type="checkbox"
                    checked={allowLocalhost}
                    onChange={(e) => void handleToggleAllowLocalhost(e.target.checked)}
                    className="h-3.5 w-3.5 accent-amber-500"
                  />
                  <span>Always allow localhost (127.0.0.1 / ::1)</span>
                </label>

                <label
                  className="flex cursor-pointer select-none items-center gap-1.5 text-[11px] text-zinc-300"
                  title="Auto-disabled when an IP allowlist is active so restricted servers are not advertised broadly"
                >
                  <input
                    type="checkbox"
                    checked={effectiveMdns}
                    onChange={(e) => void handleToggleMdns(e.target.checked)}
                    className="h-3.5 w-3.5 accent-amber-500"
                  />
                  <span>Broadcast mDNS (xolen.local)</span>
                </label>
              </div>
            </div>

            <label
              className={`flex w-fit cursor-pointer select-none items-center gap-2 rounded border border-zinc-700/80 bg-zinc-950/70 px-2.5 py-1.5 text-[11px] text-zinc-300 hover:bg-zinc-800/60 ${
                status?.running ? "cursor-default opacity-60" : ""
              }`}
              title="Hide dotfiles & hidden folders in the browser and block direct access/upload over LAN"
            >
              <input
                type="checkbox"
                disabled={status?.running}
                checked={excludeHidden}
                onChange={(e) => setExcludeHidden(e.target.checked)}
                className="h-3.5 w-3.5 accent-amber-500"
              />
              <span>Exclude hidden files &amp; folders (blocks access over LAN)</span>
            </label>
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
                Open this address from an authorized device on the same WiFi/LAN:
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <div className="rounded bg-zinc-900 px-3 py-1.5 font-mono text-sm font-semibold text-amber-400 select-all">
                  {status.url}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(
                      status.url!,
                      "ip",
                      "Copied LAN server address to clipboard",
                    )
                  }
                  className={`flex items-center gap-1.5 rounded border px-2.5 py-1.5 text-xs font-medium transition ${
                    copiedKey === "ip"
                      ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                      : "border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                  }`}
                  title="Copy LAN server IP address to clipboard"
                >
                  {copiedKey === "ip" ? (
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
              {status.local_url && (
                <div className="flex flex-col items-center gap-1">
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <div className="rounded bg-zinc-900 px-2.5 py-1 font-mono text-xs text-sky-400 select-all">
                      {status.local_url}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          status.local_url!,
                          "local",
                          "Copied .local domain address to clipboard",
                        )
                      }
                      className={`flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition ${
                        copiedKey === "local"
                          ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                          : "border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                      }`}
                      title="Copy .local domain address to clipboard"
                    >
                      {copiedKey === "local" ? (
                        <>
                          <Check className="h-3 w-3" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <span className="text-[10px] text-zinc-500">
                    Friendly mDNS address (works on networks/devices supporting .local)
                  </span>
                </div>
              )}
              {status.qr_svg && (
                <div
                  className="rounded border border-zinc-800 bg-zinc-950 p-2"
                  dangerouslySetInnerHTML={{ __html: status.qr_svg }}
                />
              )}
              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px]">
                <span className="rounded bg-zinc-900 px-2 py-0.5 font-mono text-zinc-400">
                  Bound: {status.bind_ip ?? "0.0.0.0"}:{status.port}
                </span>
                {status.pin_protected && (
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-400">
                    PIN protected
                  </span>
                )}
                {(status.allowed_ips?.length ?? 0) > 0 && (
                  <span className="rounded bg-amber-500/15 px-2 py-0.5 text-amber-300">
                    {status.allowed_ips?.length} IP rule
                    {status.allowed_ips?.length === 1 ? "" : "s"} active
                  </span>
                )}
                {status.exclude_hidden !== false && (
                  <span className="rounded bg-zinc-900 px-2 py-0.5 text-zinc-400">
                    Hidden excluded
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Live Connections & Blocked Attempts */}
          {(status?.running || clients.length > 0) && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                  <Activity className="h-3.5 w-3.5 text-sky-400" />
                  <span>Connections &amp; Blocked Attempts</span>
                  {clients.length > 0 && (
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                      {clients.length}
                    </span>
                  )}
                </div>
                {clients.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      void ipc.lanServerClearClients();
                      setClients([]);
                    }}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                    title="Clear connections log"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              {clients.length === 0 ? (
                <div className="py-2 text-center text-[11px] text-zinc-500">
                  No incoming client connections yet. Allowed and blocked IPs will appear here live.
                </div>
              ) : (
                <div className="max-h-56 divide-y divide-zinc-800/80 overflow-y-auto">
                  {clients.map((evt) => {
                    const timeStr = new Date(evt.timestamp_secs * 1000).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    });
                    const hasExactRule = allowedIps.some(
                      (r) => r.toLowerCase() === evt.client_ip.toLowerCase(),
                    );
                    return (
                      <div
                        key={evt.client_ip}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            {evt.allowed ? (
                              <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-300">
                                <ShieldCheck className="h-3 w-3" />
                                Allowed
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-medium text-rose-300">
                                <ShieldAlert className="h-3 w-3" />
                                Blocked
                              </span>
                            )}
                            <span className="font-mono font-semibold text-zinc-100">
                              {evt.client_ip}
                            </span>
                            <span className="text-zinc-500">
                              {evt.device_label} · {evt.hits} hit{evt.hits === 1 ? "" : "s"} ·{" "}
                              {timeStr}
                            </span>
                          </div>
                          <div className="truncate font-mono text-[10px] text-zinc-500">
                            Last path: {evt.last_path}
                          </div>
                        </div>
                        <div className="shrink-0">
                          {!evt.allowed ? (
                            <button
                              type="button"
                              onClick={() => void commitAllowedRule(evt.client_ip, evt.device_label)}
                              className="rounded border border-emerald-500/50 bg-emerald-500/15 px-2 py-1 text-[10px] font-medium text-emerald-300 hover:bg-emerald-500/25"
                            >
                              Allow IP
                            </button>
                          ) : hasExactRule ? (
                            <button
                              type="button"
                              onClick={() => void handleRemoveAllowedRule(evt.client_ip)}
                              className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[10px] font-medium text-rose-300 hover:bg-rose-500/20"
                            >
                              Revoke
                            </button>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Optional OS-Level Firewall Helper (Linux desktop only) */}
          {isLinuxDesktop && firewallStatus && (
            <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                  <span>OS Firewall Helper (Linux)</span>
                  {firewallStatus.backend && (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-normal ${
                        firewallStatus.active
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-zinc-800 text-zinc-400"
                      }`}
                    >
                      {firewallStatus.backend}
                      {firewallStatus.active ? " · active" : " · inactive"}
                    </span>
                  )}
                </div>
                {parsedPort !== null && (
                  <button
                    type="button"
                    onClick={() =>
                      void refreshFirewallStatus(parsedPort, bindIp.trim() || "0.0.0.0", allowedIps)
                    }
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                    title="Re-check firewall status"
                  >
                    <RefreshCw className="h-3 w-3" />
                  </button>
                )}
              </div>

              {firewallStatus.rules_summary && (
                <div className="text-[11px] text-zinc-400">{firewallStatus.rules_summary}</div>
              )}

              {firewallStatus.apply_command && (
                <div className="space-y-1.5">
                  <div className="flex items-start gap-2 rounded border border-zinc-800 bg-zinc-900/90 p-2">
                    <code className="min-w-0 flex-1 break-all font-mono text-[10px] text-amber-300">
                      {firewallStatus.apply_command}
                    </code>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopyText(
                          firewallStatus.apply_command!,
                          "fw-apply",
                          "Copied firewall apply command",
                        )
                      }
                      className="shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                      title="Copy apply command"
                    >
                      {copiedKey === "fw-apply" ? (
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={firewallBusy !== null || parsedPort === null}
                      onClick={() => void handleFirewallAction("apply")}
                      className="flex items-center gap-1.5 rounded border border-amber-500/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                    >
                      {firewallBusy === "apply" && <Loader2 className="h-3 w-3 animate-spin" />}
                      <span>Apply via pkexec</span>
                    </button>

                    {firewallStatus.backend !== "nftables" && (
                      <button
                        type="button"
                        disabled={firewallBusy !== null || parsedPort === null}
                        onClick={() => void handleFirewallAction("remove")}
                        className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
                      >
                        {firewallBusy === "remove" && <Loader2 className="h-3 w-3 animate-spin" />}
                        <span>Remove via pkexec</span>
                      </button>
                    )}

                    {firewallStatus.remove_command && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            firewallStatus.remove_command!,
                            "fw-remove",
                            "Copied firewall remove/list command",
                          )
                        }
                        className="flex items-center gap-1 rounded px-2 py-1 text-[10px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                      >
                        {copiedKey === "fw-remove" ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>Copy remove cmd</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {firewallStatus.note && (
                <div className="text-[10px] text-zinc-500">{firewallStatus.note}</div>
              )}
            </div>
          )}

          {(status?.running || uploads.length > 0) && (
            <div className="rounded-lg border border-zinc-800 bg-zinc-950/70 p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
                  <Upload className="h-3.5 w-3.5 text-amber-400" />
                  <span>Recent Uploads</span>
                  {uploads.length > 0 && (
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-mono text-zinc-400">
                      {uploads.length}
                    </span>
                  )}
                </div>
                {uploads.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      void ipc.lanServerClearUploads();
                      setUploads([]);
                    }}
                    className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                    title="Clear recent uploads list"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              {uploads.length === 0 ? (
                <div className="py-2 text-center text-[11px] text-zinc-500">
                  No files uploaded yet. Incoming uploads from LAN devices will appear here.
                </div>
              ) : (
                <div className="max-h-56 divide-y divide-zinc-800/80 overflow-y-auto">
                  {uploads.map((evt) => {
                    const sender = evt.sender_name
                      ? `${evt.sender_name} (${evt.device_label} · ${evt.client_ip})`
                      : `${evt.device_label} · ${evt.client_ip}`;
                    const timeStr = new Date(evt.timestamp_secs * 1000).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    });
                    return (
                      <div key={evt.id} className="flex items-start justify-between gap-2 py-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
                            <span className="font-semibold text-amber-300">{sender}</span>
                            <span className="text-zinc-500">{timeStr}</span>
                          </div>
                          <div className="space-y-0.5">
                            {evt.files.map((f, idx) => (
                              <div
                                key={`${evt.id}-${f.name}-${idx}`}
                                className="flex items-center justify-between gap-2 font-mono text-[11px] text-zinc-300"
                              >
                                <span className="truncate">{f.name}</span>
                                <span className="shrink-0 text-zinc-500">
                                  {formatBytes(f.size)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            void navigateRoot(activePane, evt.target_dir);
                            selectWorkspacePage("files");
                          }}
                          className="shrink-0 rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700 hover:text-amber-300"
                          title={`Open ${evt.target_dir} in Files`}
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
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
              Share any folder from this device with phones, tablets, or other computers on the{" "}
              <strong className="text-zinc-100">same WiFi or LAN</strong> — with strict interface
              binding and dedicated client IP access control.
            </p>

            <ol className="mb-3 space-y-2 text-zinc-300">
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 font-semibold text-amber-300">
                  1
                </span>
                <span>
                  <strong className="text-zinc-100">Choose folder &amp; Bind IP:</strong> Use{" "}
                  <span className="font-mono text-zinc-100">0.0.0.0</span> for all interfaces, or
                  pick a specific Wi-Fi/Ethernet/VPN interface or{" "}
                  <span className="font-mono text-zinc-100">127.0.0.1</span>.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 font-semibold text-amber-300">
                  2
                </span>
                <span>
                  <strong className="text-zinc-100">Restrict client IPs:</strong> Search saved
                  history, prefetched neighbors, or click{" "}
                  <strong className="text-zinc-100">Scan LAN</strong> to allow only specific IPs or
                  CIDR subnets. Updates apply live while running.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 font-semibold text-amber-300">
                  3
                </span>
                <span>
                  <strong className="text-zinc-100">Live monitoring &amp; OS firewall:</strong> View
                  allowed and blocked connection attempts in real time with one-click Allow/Revoke.
                  On Linux desktop, optionally apply matching{" "}
                  <span className="font-mono text-zinc-100">ufw/firewalld/nftables</span> rules via{" "}
                  <span className="font-mono text-zinc-100">pkexec</span>.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-500/20 font-semibold text-amber-300">
                  4
                </span>
                <span>
                  <strong className="text-zinc-100">Security notes:</strong> XOLEN checks only the
                  real TCP peer address (ignoring spoofable proxy headers) and auto-disables mDNS
                  broadcast while IP restrictions are active.
                </span>
              </li>
            </ol>

            <div className="mb-4 rounded-lg border border-zinc-800 bg-zinc-950/70 p-2.5 text-[11px] text-zinc-400">
              <strong className="text-zinc-200">Tip:</strong> Previously used bind and client IPs
              are saved automatically (up to 20 each) with optional custom labels like &ldquo;My
              Phone&rdquo;.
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
