import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckSquare,
  CornerLeftUp,
  ExternalLink,
  File,
  Folder,
  FolderPlus,
  RefreshCw,
  Server,
  Square,
  Trash2,
  Users,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes, parentPath } from "../../lib/format";
import { resolveEffectiveHostConfig } from "../../lib/sshWorkspace";
import { useXplorarStore } from "../../store/useXplorarStore";
import type {
  RemoteUserInfo,
  SftpEntry,
  SftpTransferProgress,
  SshGroup,
  SshHost,
  SshHostExecOptions,
  SshIdentity,
  VfsEntry,
} from "../../types/vfs";

interface SftpTransferTabProps {
  hosts: SshHost[];
  groups: SshGroup[];
  identities: SshIdentity[];
  initialHostId?: string | null;
  onOpenNetwork?: () => void;
}

function parentRemotePath(path: string): string {
  const trimmed = path.replace(/\/+$/, "");
  if (!trimmed || trimmed === "/") return "/";
  const idx = trimmed.lastIndexOf("/");
  if (idx <= 0) return "/";
  return trimmed.slice(0, idx);
}

export const SftpTransferTab: React.FC<SftpTransferTabProps> = ({
  hosts,
  groups,
  identities,
  initialHostId,
  onOpenNetwork,
}) => {
  const activePane = useXplorarStore((s) => s.activePane);
  const defaultLocalPath = useXplorarStore((s) => s.panes[activePane].rootPath);
  const pushToast = useXplorarStore((s) => s.pushToast);

  const [selectedHostId, setSelectedHostId] = useState<string>(
    initialHostId || hosts[0]?.id || "",
  );
  useEffect(() => {
    if (initialHostId) setSelectedHostId(initialHostId);
  }, [initialHostId]);

  const selectedHost = useMemo(
    () => hosts.find((h) => h.id === selectedHostId) ?? hosts[0] ?? null,
    [hosts, selectedHostId],
  );

  const buildOpts = useCallback(
    (host: SshHost): SshHostExecOptions => {
      const eff = resolveEffectiveHostConfig(host, groups, identities);
      return {
        host: host.address,
        port: eff.port,
        username: eff.username,
        password: eff.password,
        key_path: eff.keyPath,
        agent_forwarding: eff.agentForwarding,
        jump_host: eff.jumpHost,
        command: "",
      };
    },
    [groups, identities],
  );

  // Local pane state
  const [localPath, setLocalPath] = useState(defaultLocalPath || "/");
  const [localInput, setLocalInput] = useState(defaultLocalPath || "/");
  const [localEntries, setLocalEntries] = useState<VfsEntry[]>([]);
  const [localSelected, setLocalSelected] = useState<Set<string>>(new Set());
  const [localLoading, setLocalLoading] = useState(false);

  // Remote pane state
  const [remotePath, setRemotePath] = useState("~");
  const [remoteInput, setRemoteInput] = useState("~");
  const [remoteEntries, setRemoteEntries] = useState<SftpEntry[]>([]);
  const [remoteUsers, setRemoteUsers] = useState<RemoteUserInfo[]>([]);
  const [showUsersMenu, setShowUsersMenu] = useState(false);
  const [showSystemUsers, setShowSystemUsers] = useState(false);
  const [remoteSelected, setRemoteSelected] = useState<Set<string>>(new Set());
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [showNewDir, setShowNewDir] = useState(false);
  const [newDirName, setNewDirName] = useState("");

  // Transfer progress
  const [transferring, setTransferring] = useState(false);
  const [progress, setProgress] = useState<SftpTransferProgress | null>(null);

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    void ipc.onSftpProgress((p) => setProgress(p)).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const loadLocal = useCallback(
    async (dir: string) => {
      setLocalLoading(true);
      try {
        const list = await ipc.listDir(`file://${dir}`, {
          sort_field: "name",
          sort_order: "asc",
          show_hidden: false,
          hidden_paths: [],
          folders_first: true,
        });
        setLocalEntries(list);
        setLocalPath(dir);
        setLocalInput(dir);
        setLocalSelected(new Set());
      } catch (err) {
        pushToast("error", `Local list failed: ${String(err)}`);
      } finally {
        setLocalLoading(false);
      }
    },
    [pushToast],
  );

  const loadRemote = useCallback(
    async (dir: string) => {
      if (!selectedHost) return;
      setRemoteLoading(true);
      setRemoteError(null);
      try {
        const res = await ipc.sftpHostList(buildOpts(selectedHost), dir);
        setRemoteEntries(res.entries);
        setRemoteUsers(res.users ?? []);
        setRemotePath(res.resolved_path);
        setRemoteInput(res.resolved_path);
        setRemoteSelected(new Set());
      } catch (err) {
        setRemoteError(String(err));
        setRemoteEntries([]);
      } finally {
        setRemoteLoading(false);
      }
    },
    [selectedHost, buildOpts],
  );

  useEffect(() => {
    void loadLocal(defaultLocalPath || "/");
  }, [defaultLocalPath, loadLocal]);

  useEffect(() => {
    if (selectedHost) {
      void loadRemote("~");
    }
  }, [selectedHost?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleLocal = (p: string) => {
    setLocalSelected((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  };

  const toggleRemote = (p: string) => {
    setRemoteSelected((prev) => {
      const next = new Set(prev);
      if (next.has(p)) next.delete(p);
      else next.add(p);
      return next;
    });
  };

  const handleUpload = async () => {
    if (!selectedHost || localSelected.size === 0 || transferring) return;
    setTransferring(true);
    setProgress(null);
    try {
      const summary = await ipc.sftpHostUpload(
        buildOpts(selectedHost),
        Array.from(localSelected),
        remotePath,
      );
      pushToast(
        "success",
        `Uploaded ${summary.files_transferred} file(s) (${formatBytes(summary.bytes_transferred)}) to ${selectedHost.label}`,
      );
      await loadRemote(remotePath);
    } catch (err) {
      pushToast("error", `Upload failed: ${String(err)}`);
    } finally {
      setTransferring(false);
      setProgress(null);
    }
  };

  const handleDownload = async () => {
    if (!selectedHost || remoteSelected.size === 0 || transferring) return;
    setTransferring(true);
    setProgress(null);
    try {
      const summary = await ipc.sftpHostDownload(
        buildOpts(selectedHost),
        Array.from(remoteSelected),
        localPath,
      );
      pushToast(
        "success",
        `Downloaded ${summary.files_transferred} file(s) (${formatBytes(summary.bytes_transferred)}) to ${localPath}`,
      );
      await loadLocal(localPath);
    } catch (err) {
      pushToast("error", `Download failed: ${String(err)}`);
    } finally {
      setTransferring(false);
      setProgress(null);
    }
  };

  const handleCreateRemoteDir = async () => {
    const clean = newDirName.trim();
    if (!selectedHost || !clean) return;
    const full = remotePath.endsWith("/")
      ? `${remotePath}${clean}`
      : `${remotePath}/${clean}`;
    try {
      await ipc.sftpHostMkdir(buildOpts(selectedHost), full);
      setNewDirName("");
      setShowNewDir(false);
      await loadRemote(remotePath);
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const handleDeleteRemote = async () => {
    if (!selectedHost || remoteSelected.size === 0) return;
    try {
      for (const path of remoteSelected) {
        const entry = remoteEntries.find((e) => e.path === path);
        await ipc.sftpHostDelete(
          buildOpts(selectedHost),
          path,
          Boolean(entry?.is_dir),
        );
      }
      pushToast("info", `Deleted ${remoteSelected.size} remote item(s).`);
      await loadRemote(remotePath);
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const loginUsers = useMemo(
    () => remoteUsers.filter((u) => u.is_login),
    [remoteUsers],
  );
  const displayedUsers = showSystemUsers ? remoteUsers : loginUsers;

  const pct =
    progress && progress.bytes_total > 0
      ? Math.min(100, Math.round((progress.bytes_done / progress.bytes_total) * 100))
      : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      {/* Host Selector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <Server className="h-3.5 w-3.5 text-amber-400" />
          <span className="font-semibold text-zinc-200">SSH Host:</span>
          {hosts.length === 0 ? (
            <span className="text-zinc-400">Add a host in Vaults first.</span>
          ) : (
            <select
              value={selectedHost?.id ?? ""}
              onChange={(e) => setSelectedHostId(e.target.value)}
              className="rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100"
            >
              {hosts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.label} ({h.address})
                </option>
              ))}
            </select>
          )}
          {selectedHost && (
            <button
              type="button"
              onClick={() => void loadRemote(remotePath)}
              disabled={remoteLoading}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            >
              <RefreshCw
                className={`h-3 w-3 ${remoteLoading ? "animate-spin" : ""}`}
              />
              Connect / Refresh
            </button>
          )}
        </div>

        {onOpenNetwork && (
          <button
            type="button"
            onClick={onOpenNetwork}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-700"
          >
            <ExternalLink className="h-3 w-3" />
            Network &amp; Cloud Manager
          </button>
        )}
      </div>

      {/* Dual Pane */}
      <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-zinc-800 md:grid-cols-2 md:divide-x md:divide-y-0">
        {/* Local Pane */}
        <div className="flex min-h-0 flex-col bg-zinc-950/50">
          <div className="flex items-center gap-1.5 border-b border-zinc-800 bg-zinc-900/70 px-2 py-1.5">
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
              Local
            </span>
            <button
              type="button"
              onClick={() => void loadLocal(parentPath(localPath))}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Up"
            >
              <CornerLeftUp className="h-3.5 w-3.5" />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadLocal(localInput.trim());
              }}
              className="flex-1"
            >
              <input
                value={localInput}
                onChange={(e) => setLocalInput(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-100"
              />
            </form>
            <button
              type="button"
              onClick={() => void loadLocal(localPath)}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${localLoading ? "animate-spin" : ""}`}
              />
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-zinc-800/40">
            {localEntries.map((entry) => {
              const checked = localSelected.has(entry.path);
              return (
                <div
                  key={entry.path}
                  onClick={() => toggleLocal(entry.path)}
                  onDoubleClick={() => {
                    if (entry.kind === "directory") void loadLocal(entry.path);
                  }}
                  className={`flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 ${
                    checked ? "bg-amber-500/15" : "hover:bg-zinc-800/50"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {checked ? (
                      <CheckSquare className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : (
                      <Square className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                    )}
                    {entry.kind === "directory" ? (
                      <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    ) : (
                      <File className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                    )}
                    <span className="truncate text-zinc-200">{entry.name}</span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                    {entry.kind === "directory" ? "" : formatBytes(entry.size)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Remote Pane */}
        <div className="flex min-h-0 flex-col bg-zinc-950/50">
          <div className="flex items-center gap-1.5 border-b border-zinc-800 bg-zinc-900/70 px-2 py-1.5">
            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-emerald-300">
              Remote
            </span>
            <button
              type="button"
              onClick={() => void loadRemote(parentRemotePath(remotePath))}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Up"
            >
              <CornerLeftUp className="h-3.5 w-3.5" />
            </button>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadRemote(remoteInput.trim());
              }}
              className="flex-1"
            >
              <input
                value={remoteInput}
                onChange={(e) => setRemoteInput(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[11px] text-zinc-100"
              />
            </form>
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowUsersMenu((v) => !v)}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
                title="Remote users prefetched from /etc/passwd (click a user to open their home dir)"
              >
                <Users className="h-3 w-3 text-amber-400" />
                <span>Users ({loginUsers.length})</span>
              </button>

              {showUsersMenu && (
                <div className="absolute right-0 top-7 z-30 w-72 rounded-md border border-zinc-700 bg-zinc-900 shadow-2xl">
                  <div className="flex items-center justify-between border-b border-zinc-800 px-2.5 py-1.5 text-[10px]">
                    <span className="font-semibold uppercase tracking-wide text-zinc-400">
                      Remote Users ({displayedUsers.length}/{remoteUsers.length})
                    </span>
                    <label className="flex cursor-pointer items-center gap-1 text-zinc-400 hover:text-zinc-200">
                      <input
                        type="checkbox"
                        checked={showSystemUsers}
                        onChange={(e) => setShowSystemUsers(e.target.checked)}
                        className="accent-amber-500"
                      />
                      System
                    </label>
                  </div>
                  <div className="max-h-64 overflow-y-auto py-1">
                    {displayedUsers.length === 0 ? (
                      <div className="px-3 py-2 text-[11px] text-zinc-500">
                        No users loaded yet.
                      </div>
                    ) : (
                      displayedUsers.map((u) => (
                        <button
                          key={`${u.uid}-${u.name}`}
                          type="button"
                          onClick={() => {
                            setShowUsersMenu(false);
                            if (u.home) void loadRemote(u.home);
                          }}
                          className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-zinc-800"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-zinc-100">{u.name}</span>
                              <span className="rounded bg-zinc-800 px-1 py-0.2 font-mono text-[9px] text-zinc-400">
                                uid {u.uid}
                              </span>
                              {u.uid === 0 && (
                                <span className="rounded bg-rose-500/20 px-1 py-0.2 text-[9px] font-semibold text-rose-300">
                                  root
                                </span>
                              )}
                            </div>
                            <div className="truncate font-mono text-[10px] text-zinc-400">
                              {u.home || "/"} · {u.shell}
                            </div>
                          </div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowNewDir((v) => !v)}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-amber-300"
              title="New remote folder"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={remoteSelected.size === 0}
              onClick={() => void handleDeleteRemote()}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400 disabled:opacity-40"
              title="Delete selected remote items"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {showNewDir && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCreateRemoteDir();
              }}
              className="flex gap-1.5 border-b border-zinc-800 bg-zinc-900 px-2 py-1.5"
            >
              <input
                autoFocus
                placeholder="New remote folder name"
                value={newDirName}
                onChange={(e) => setNewDirName(e.target.value)}
                className="flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-100"
              />
              <button
                type="submit"
                className="rounded bg-amber-500 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-950"
              >
                Create
              </button>
            </form>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-zinc-800/40">
            {remoteError ? (
              <div className="m-2 rounded border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-300">
                {remoteError}
              </div>
            ) : remoteLoading ? (
              <div className="flex h-full items-center justify-center text-zinc-400">
                Connecting via SFTP...
              </div>
            ) : remoteEntries.length === 0 ? (
              <div className="flex h-full items-center justify-center text-zinc-500">
                Empty remote directory
              </div>
            ) : (
              remoteEntries.map((entry) => {
                const checked = remoteSelected.has(entry.path);
                return (
                  <div
                    key={entry.path}
                    onClick={() => toggleRemote(entry.path)}
                    onDoubleClick={() => {
                      if (entry.is_dir) void loadRemote(entry.path);
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 ${
                      checked ? "bg-amber-500/15" : "hover:bg-zinc-800/50"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      {checked ? (
                        <CheckSquare className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      ) : (
                        <Square className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
                      )}
                      {entry.is_dir ? (
                        <Folder className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                      ) : (
                        <File className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      )}
                      <span className="truncate text-zinc-200">{entry.name}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 font-mono text-[10px]">
                      {entry.owner && (
                        <span className="hidden rounded bg-zinc-800 px-1 py-0.2 text-zinc-300 sm:inline">
                          {entry.owner}
                        </span>
                      )}
                      <span
                        className="hidden text-emerald-400/90 sm:inline"
                        title={`Mode: ${entry.octal_mode}${entry.uid != null ? ` (uid:${entry.uid} gid:${entry.gid ?? 0})` : ""}`}
                      >
                        {entry.permissions}
                      </span>
                      <span className="w-14 text-right text-zinc-500">
                        {entry.is_dir ? "" : formatBytes(entry.size)}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Transfer Action & Progress Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 bg-zinc-900 px-3 py-2">
        <button
          type="button"
          disabled={!selectedHost || localSelected.size === 0 || transferring}
          onClick={() => void handleUpload()}
          className="flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
        >
          <span>Upload to Host ({localSelected.size})</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>

        {transferring && progress ? (
          <div className="flex min-w-[200px] flex-1 flex-col gap-1">
            <div className="flex justify-between text-[10px] text-zinc-300">
              <span className="truncate">{progress.current_file}</span>
              <span>
                {progress.files_done}/{progress.files_total} · {pct}%
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded bg-zinc-800">
              <div
                style={{ width: `${pct}%` }}
                className="h-full bg-amber-500 transition-all"
              />
            </div>
          </div>
        ) : (
          <span className="text-[11px] text-zinc-500">
            Select files or folders and click Upload or Download (double-click to open folders)
          </span>
        )}

        <button
          type="button"
          disabled={!selectedHost || remoteSelected.size === 0 || transferring}
          onClick={() => void handleDownload()}
          className="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 font-semibold text-zinc-100 hover:bg-zinc-700 disabled:opacity-40"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Download ({remoteSelected.size})</span>
        </button>
      </div>
    </div>
  );
};
