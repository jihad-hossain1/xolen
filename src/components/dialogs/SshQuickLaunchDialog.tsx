import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  ExternalLink,
  FolderOpen,
  Loader2,
  Search,
  Server,
  Shield,
  Terminal,
  X,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import {
  detectOsBadge,
  filterSshHosts,
  parseQuickConnectTarget,
  resolveEffectiveHostConfig,
} from "../../lib/sshWorkspace";
import { useXolenStore } from "../../store/useXolenStore";
import type { SshHost, SshWorkspaceData } from "../../types/vfs";

interface SshQuickLaunchDialogProps {
  onClose: () => void;
}

const EMPTY_WORKSPACE: SshWorkspaceData = {
  groups: [],
  identities: [],
  snippets: [],
  hosts: [],
};

export const SshQuickLaunchDialog: React.FC<SshQuickLaunchDialogProps> = ({
  onClose,
}) => {
  const platform = useXolenStore((s) => s.platform);
  const isAndroid = platform.platform === "android" || platform.platform === "ios";
  const sshWorkspaces = useXolenStore((s) => s.sshWorkspaces);
  const launchInSshWorkspace = useXolenStore((s) => s.launchInSshWorkspace);
  const focusSshWorkspace = useXolenStore((s) => s.focusSshWorkspace);
  const closeSshWorkspace = useXolenStore((s) => s.closeSshWorkspace);
  const pushToast = useXolenStore((s) => s.pushToast);

  const [workspace, setWorkspace] = useState<SshWorkspaceData>(EMPTY_WORKSPACE);
  const [loading, setLoading] = useState(true);
  const [quickInput, setQuickInput] = useState("");
  const [quickError, setQuickError] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [hostError, setHostError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");

  useEffect(() => {
    let active = true;
    ipc
      .sshWorkspaceLoad()
      .then((data) => {
        if (active) setWorkspace(data);
      })
      .catch((err) => {
        if (active) pushToast("error", `Failed to load SSH hosts: ${String(err)}`);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [pushToast]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const groupNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of workspace.groups) {
      map.set(g.id, g.name);
    }
    return map;
  }, [workspace.groups]);

  const filteredHosts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return workspace.hosts;
    const base = filterSshHosts(workspace.hosts, q, null, null);
    const baseIds = new Set(base.map((h) => h.id));
    const groupMatches = workspace.hosts.filter((h) => {
      if (baseIds.has(h.id) || !h.group_id) return false;
      const gName = groupNameMap.get(h.group_id);
      return Boolean(gName && gName.toLowerCase().includes(q));
    });
    return [...base, ...groupMatches];
  }, [workspace.hosts, searchQuery, groupNameMap]);

  const handleQuickConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (connectingId) return;
    const parsed = parseQuickConnectTarget(quickInput);
    if (!parsed) {
      setQuickError("Enter a valid target such as user@host or user@host:2222.");
      return;
    }
    const sshOpts = {
      host: parsed.host,
      port: parsed.port,
      username: parsed.username,
      password: null,
      key_path: null,
      agent_forwarding: false,
      jump_host: null,
      command: "",
    };
    setQuickError(null);
    setHostError(null);
    setConnectingId("quick");
    try {
      await ipc.sshTestConnection(sshOpts);
    } catch (err) {
      const msg = String(err);
      setQuickError(msg);
      pushToast("error", `Quick Connect failed: ${msg}`);
      return;
    } finally {
      setConnectingId(null);
    }
    launchInSshWorkspace({
      kind: "session",
      session: {
        kind: "ssh",
        title: parsed.label,
        sshOpts,
        colorTheme: workspace.default_terminal_theme ?? null,
      },
    });
    onClose();
  };

  const handleConnectHost = async (host: SshHost) => {
    if (connectingId) return;
    const eff = resolveEffectiveHostConfig(
      host,
      workspace.groups,
      workspace.identities,
    );
    const startupSnippet = host.startup_snippet_id
      ? workspace.snippets.find((sn) => sn.id === host.startup_snippet_id)
      : undefined;
    const sshOpts = {
      host: host.address,
      port: eff.port,
      username: eff.username,
      password: eff.password,
      key_path: eff.keyPath,
      agent_forwarding: eff.agentForwarding,
      jump_host: eff.jumpHost,
      command: "",
    };

    setHostError(null);
    setQuickError(null);
    setConnectingId(host.id);
    try {
      await ipc.sshTestConnection(sshOpts);
    } catch (err) {
      const msg = String(err);
      setHostError(`${host.label || host.address}: ${msg}`);
      pushToast("error", `Failed to connect to ${host.label || host.address}: ${msg}`);
      return;
    } finally {
      setConnectingId(null);
    }

    launchInSshWorkspace({
      kind: "session",
      session: {
        kind: "ssh",
        title: host.label || host.address,
        host,
        sshOpts,
        startupCommand: startupSnippet?.command ?? null,
        colorTheme: host.color_theme ?? workspace.default_terminal_theme ?? null,
      },
    });
    onClose();
  };

  const handleOpenSftp = (host: SshHost) => {
    launchInSshWorkspace({ kind: "sftp", hostId: host.id });
    onClose();
  };

  const handleOpenExternal = async (host: SshHost) => {
    const eff = resolveEffectiveHostConfig(
      host,
      workspace.groups,
      workspace.identities,
    );
    try {
      await ipc.sshOpenExternal({
        host: host.address,
        port: eff.port,
        username: eff.username,
        key_path: eff.keyPath,
        agent_forwarding: eff.agentForwarding,
        jump_host: eff.jumpHost,
        command: "",
      });
      onClose();
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const handleOpenLocalShell = () => {
    launchInSshWorkspace({
      kind: "session",
      session: {
        kind: "local",
        title: "Local Terminal",
        colorTheme: workspace.default_terminal_theme ?? null,
      },
    });
    onClose();
  };

  const handleOpenFullWorkspace = () => {
    launchInSshWorkspace({ kind: "vaults" });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Terminal className="h-4 w-4 text-emerald-400" />
            <span>SSH Quick Launch</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Close (Esc)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick-Connect Bar */}
        <form
          onSubmit={handleQuickConnect}
          className="border-b border-zinc-800 bg-zinc-950/60 px-4 py-3"
        >
          <label className="mb-1.5 block text-[11px] font-medium text-zinc-400">
            Quick Connect
          </label>
          <div className="flex items-center gap-2">
            <input
              type="text"
              autoFocus
              value={quickInput}
              onChange={(e) => {
                setQuickInput(e.target.value);
                if (quickError) setQuickError(null);
              }}
              placeholder="user@host or user@host:2222"
              className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!quickInput.trim() || connectingId !== null}
              className="flex shrink-0 items-center gap-1 rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
            >
              {connectingId === "quick" ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Connecting...</span>
                </>
              ) : (
                <>
                  <span>Connect</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>
          {quickError && (
            <p className="mt-1.5 text-[11px] text-rose-300">{quickError}</p>
          )}
        </form>

        {/* Active / Minimized SSH Workspaces */}
        {sshWorkspaces.length > 0 && (
          <div className="border-b border-zinc-800 px-4 py-2.5">
            <div className="mb-1.5 text-[11px] font-medium text-zinc-400">
              Open SSH Workspaces
            </div>
            <div className="flex flex-wrap gap-1.5">
              {sshWorkspaces.map((ws) => (
                <div
                  key={ws.id}
                  className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => {
                      focusSshWorkspace(ws.id);
                      onClose();
                    }}
                    className="flex items-center gap-1.5 px-2.5 py-1 text-zinc-100 hover:text-amber-300"
                    title={`Switch to ${ws.title}`}
                  >
                    <Terminal className="h-3 w-3 text-emerald-400" />
                    <span className="font-medium">{ws.title}</span>
                    <span className="rounded bg-zinc-900 px-1.5 py-0.2 text-[10px] text-zinc-400">
                      {ws.sessionCount} {ws.sessionCount === 1 ? "tab" : "tabs"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => closeSshWorkspace(ws.id)}
                    className="mr-1 rounded p-0.5 text-zinc-500 hover:bg-zinc-700 hover:text-rose-300"
                    title={`Close ${ws.title}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Saved Hosts */}
        <div className="flex min-h-0 flex-1 flex-col px-4 py-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-zinc-400">
              Saved Hosts ({workspace.hosts.length})
            </span>
          </div>

          {hostError && (
            <div className="mb-2 flex items-center justify-between gap-2 rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
              <span className="break-words">{hostError}</span>
              <button
                type="button"
                onClick={() => setHostError(null)}
                className="shrink-0 rounded p-0.5 text-rose-300 hover:bg-rose-500/20"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          {workspace.hosts.length > 0 && (
            <div className="relative mb-2">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by name, address, group, or tag..."
                className="w-full rounded border border-zinc-700 bg-zinc-950 py-1.5 pl-8 pr-2.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
          )}

          <div className="min-h-0 max-h-72 flex-1 overflow-y-auto pr-0.5">
            {loading ? (
              <div className="py-8 text-center text-xs text-zinc-500">
                Loading saved hosts...
              </div>
            ) : workspace.hosts.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded border border-dashed border-zinc-800 bg-zinc-950/40 px-4 py-7 text-center">
                <Server className="h-6 w-6 text-zinc-600" />
                <p className="text-xs text-zinc-400">
                  No saved SSH hosts yet. Use Quick Connect above or open the Full SSH Workspace to add hosts.
                </p>
              </div>
            ) : filteredHosts.length === 0 ? (
              <div className="py-6 text-center text-xs text-zinc-500">
                No hosts match "{searchQuery}".
              </div>
            ) : (
              <div className="space-y-1">
                {filteredHosts.map((host) => {
                  const eff = resolveEffectiveHostConfig(
                    host,
                    workspace.groups,
                    workspace.identities,
                  );
                  const badge = detectOsBadge(host);
                  const groupName = host.group_id
                    ? groupNameMap.get(host.group_id)
                    : undefined;
                  const targetStr = `${eff.username ? `${eff.username}@` : ""}${host.address}${eff.port !== 22 ? `:${eff.port}` : ""}`;
                  const isConnecting = connectingId === host.id;

                  return (
                    <div
                      key={host.id}
                      onClick={() => void handleConnectHost(host)}
                      className={`group flex cursor-pointer items-center justify-between gap-2 rounded-md border px-2.5 py-2 transition ${
                        isConnecting
                          ? "border-amber-500/60 bg-amber-500/10"
                          : "border-zinc-800 bg-zinc-950/50 hover:border-amber-500/50 hover:bg-zinc-800/70"
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <span
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded border font-mono text-[10px] font-bold ${badge.colorClass}`}
                        >
                          {isConnecting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                          ) : (
                            badge.label
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-xs font-medium text-zinc-100 group-hover:text-amber-300">
                              {host.label || host.address}
                            </span>
                            {isConnecting && (
                              <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                                Connecting...
                              </span>
                            )}
                            {groupName && (
                              <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                                {groupName}
                              </span>
                            )}
                          </div>
                          <div className="truncate font-mono text-[11px] text-zinc-400">
                            {targetStr}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenSftp(host);
                          }}
                          className="rounded border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-300 hover:border-amber-500/60 hover:text-amber-300"
                          title="Open SFTP for this host"
                        >
                          <FolderOpen className="h-3.5 w-3.5" />
                        </button>
                        {!isAndroid && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleOpenExternal(host);
                            }}
                            className="rounded border border-zinc-700 bg-zinc-800 p-1.5 text-zinc-300 hover:border-emerald-500/60 hover:text-emerald-300"
                            title="Open in External Terminal"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-950/60 px-4 py-2.5 text-xs">
          <div>
            {!isAndroid && (
              <button
                type="button"
                onClick={handleOpenLocalShell}
                className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-700"
              >
                <Terminal className="h-3.5 w-3.5 text-amber-400" />
                <span>Local Shell</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={handleOpenFullWorkspace}
            className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 font-medium text-amber-300 hover:bg-zinc-700"
          >
            <Shield className="h-3.5 w-3.5" />
            <span>Open Full SSH Workspace</span>
          </button>
        </div>
      </div>
    </div>
  );
};
