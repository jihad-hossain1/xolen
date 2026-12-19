import React, { useEffect, useState } from "react";
import { Cloud, CornerLeftUp, Download, Folder, File, Globe, Plug, Plus, Radio, Trash2, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes, parentPath } from "../../lib/format";
import { useXplorarStore } from "../../store/useXplorarStore";
import type { DlnaDevice, RemoteEntry, RemoteProfile, RemoteProtocol } from "../../types/vfs";

interface NetworkManagerViewProps {
  onClose: () => void;
}

export const NetworkManagerView: React.FC<NetworkManagerViewProps> = ({ onClose }) => {
  const activePane = useXplorarStore((s) => s.activePane);
  const platform = useXplorarStore((s) => s.platform);
  const destDir = useXplorarStore((s) => s.panes[activePane].rootPath);
  const refreshBothPanes = useXplorarStore((s) => s.refreshBothPanes);
  const pushToast = useXplorarStore((s) => s.pushToast);

  const [profiles, setProfiles] = useState<RemoteProfile[]>([]);
  const [selected, setSelected] = useState<RemoteProfile | null>(null);
  const [currentPath, setCurrentPath] = useState("");
  const [entries, setEntries] = useState<RemoteEntry[]>([]);
  const [dlnaDevices, setDlnaDevices] = useState<DlnaDevice[]>([]);
  const [rcloneRemotes, setRcloneRemotes] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Add profile form
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState("");
  const [protocol, setProtocol] = useState<RemoteProtocol>("webdav");
  const [host, setHost] = useState("");
  const [port, setPort] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [basePath, setBasePath] = useState("/");

  useEffect(() => {
    ipc.remoteProfilesLoad().then(setProfiles);
    if (platform.supports_rclone) {
      ipc.cloudListRcloneRemotes().then(setRcloneRemotes).catch(() => {});
    }
  }, [platform.supports_rclone]);

  const browse = async (prof: RemoteProfile, path: string) => {
    setSelected(prof);
    setCurrentPath(path);
    setLoading(true);
    setError(null);
    try {
      const list = await ipc.remoteBrowse(prof, path);
      setEntries(list);
    } catch (err) {
      setError(String(err));
      setEntries([]);
    } finally {
      setLoading(false);
    }
  };

  const handleAddProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !host.trim()) return;
    const next: RemoteProfile = {
      id: `${Date.now()}`,
      name: name.trim(),
      protocol,
      host: host.trim(),
      port: port ? Number(port) : null,
      username: username.trim() || null,
      password: password || null,
      base_path: basePath.trim() || "/",
    };
    const updated = [...profiles, next];
    await ipc.remoteProfilesSave(updated);
    setProfiles(updated);
    setShowAdd(false);
    setName("");
    setHost("");
    setPassword("");
  };

  const handleDeleteProfile = async (id: string) => {
    const updated = profiles.filter((p) => p.id !== id);
    await ipc.remoteProfilesSave(updated);
    setProfiles(updated);
    setError(null);
    if (selected?.id === id) {
      setSelected(null);
      setEntries([]);
    }
  };

  const handleTestConnection = async (prof: RemoteProfile) => {
    setLoading(true);
    setError(null);
    try {
      const msg = await ipc.remoteTest(prof);
      pushToast("success", msg);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleDownload = async (entry: RemoteEntry) => {
    if (!selected) return;
    try {
      const saved = await ipc.remoteDownloadFile(selected, entry.path, destDir);
      pushToast("success", `Downloaded → ${saved}`);
      await refreshBothPanes();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDiscoverDlna = async () => {
    setLoading(true);
    try {
      const devs = await ipc.dlnaDiscover();
      setDlnaDevices(devs);
      pushToast("info", `Found ${devs.length} DLNA/UPnP media server(s) on LAN`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex h-[86vh] w-[92vw] max-w-6xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-cyan-400" />
            <span className="font-semibold text-zinc-100">
              Network &amp; Cloud Storage (FTP · SFTP · SMB · WebDAV · DLNA · Cloud)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDiscoverDlna()}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            >
              <Radio className="h-3.5 w-3.5 text-emerald-400" />
              Scan DLNA
            </button>
            <button
              type="button"
              onClick={() => setShowAdd((v) => !v)}
              className="flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 font-semibold text-zinc-950 hover:bg-amber-400"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Server
            </button>
            <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {showAdd && (
          <form
            onSubmit={handleAddProfile}
            className="grid grid-cols-3 gap-2 border-b border-zinc-800 bg-zinc-950 p-3 text-xs"
          >
            <input
              required
              placeholder="Profile name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
            />
            <select
              value={protocol}
              onChange={(e) => setProtocol(e.target.value as RemoteProtocol)}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
            >
              <option value="webdav">WebDAV (Nextcloud / Box / HTTPS)</option>
              <option value="ftp">FTP</option>
              {platform.supports_ssh && <option value="sftp">SFTP (OpenSSH)</option>}
              {platform.supports_smb && <option value="smb">LAN / SMB (Samba)</option>}
              {platform.supports_rclone && (
                <option value="cloud_rclone">Cloud (rclone: GDrive/OneDrive/Dropbox)</option>
              )}
            </select>
            <input
              required
              placeholder={protocol === "webdav" ? "https://cloud.example.com/dav" : protocol === "cloud_rclone" ? "gdrive" : "192.168.1.10"}
              value={host}
              onChange={(e) => setHost(e.target.value)}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
            />
            <input
              placeholder="Port (optional)"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
            />
            <input
              placeholder="Username (optional)"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
            />
            <input
              type="password"
              placeholder="Password (optional)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
            />
            <input
              placeholder="Base path / Share name"
              value={basePath}
              onChange={(e) => setBasePath(e.target.value)}
              className="col-span-2 rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100"
            />
            <button
              type="submit"
              className="rounded bg-emerald-600 px-3 py-1 font-semibold text-white hover:bg-emerald-500"
            >
              Save Connection
            </button>
          </form>
        )}

        <div className="flex min-h-0 flex-1 overflow-hidden">
          {/* Left sidebar: Saved Connections + rclone Cloud + DLNA */}
          <aside className="w-64 shrink-0 space-y-4 overflow-y-auto border-r border-zinc-800 bg-zinc-900/60 p-2.5 text-xs">
            <div>
              <div className="mb-1.5 font-semibold text-zinc-400">Saved Servers</div>
              {profiles.length === 0 && (
                <p className="text-[11px] text-zinc-500">Click &ldquo;Add Server&rdquo; to connect.</p>
              )}
              {profiles.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between rounded px-2 py-1.5 ${
                    selected?.id === p.id ? "bg-amber-500/20 text-amber-200" : "hover:bg-zinc-800"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void browse(p, p.base_path)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-medium">{p.name}</div>
                    <div className="truncate font-mono text-[10px] uppercase text-zinc-500">
                      {p.protocol} · {p.host}
                      {p.port ? `:${p.port}` : ""}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleTestConnection(p)}
                    className="rounded p-1 text-emerald-400 hover:bg-emerald-500/20"
                    title="Test connection"
                  >
                    <Plug className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteProfile(p.id)}
                    className="rounded p-1 text-rose-400 hover:bg-rose-500/20"
                    title="Delete server"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>

            {rcloneRemotes.length > 0 && (
              <div>
                <div className="mb-1.5 flex items-center gap-1 font-semibold text-zinc-400">
                  <Cloud className="h-3.5 w-3.5 text-sky-400" />
                  <span>Detected Cloud (rclone)</span>
                </div>
                {rcloneRemotes.map((rem) => (
                  <button
                    key={rem}
                    type="button"
                    onClick={() =>
                      void browse(
                        {
                          id: `rclone-${rem}`,
                          name: rem,
                          protocol: "cloud_rclone",
                          host: rem,
                          port: null,
                          username: null,
                          password: null,
                          base_path: "",
                        },
                        "",
                      )
                    }
                    className="block w-full rounded px-2 py-1 text-left text-zinc-300 hover:bg-zinc-800"
                  >
                    {rem}:
                  </button>
                ))}
              </div>
            )}

            {dlnaDevices.length > 0 && (
              <div>
                <div className="mb-1.5 font-semibold text-zinc-400">
                  DLNA / UPnP Devices ({dlnaDevices.length})
                </div>
                {dlnaDevices.map((d) => (
                  <div key={d.location} className="mb-1 rounded bg-zinc-950 p-1.5 text-[10px]">
                    <div className="truncate font-medium text-emerald-300">{d.server || "MediaServer"}</div>
                    <div className="truncate font-mono text-zinc-500">{d.location}</div>
                  </div>
                ))}
              </div>
            )}
          </aside>

          {/* Right: Remote directory listing */}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/60 px-3 py-1.5 font-mono text-xs text-zinc-400">
              <div className="flex items-center gap-2 truncate">
                {selected && currentPath && currentPath !== "/" && (
                  <button
                    type="button"
                    onClick={() => void browse(selected, parentPath(currentPath))}
                    className="rounded border border-zinc-700 bg-zinc-800 p-0.5 text-zinc-200 hover:bg-zinc-700"
                    title="Up one folder"
                  >
                    <CornerLeftUp className="h-3.5 w-3.5" />
                  </button>
                )}
                <span className="truncate">
                  {selected ? `${selected.name}: ${currentPath || "/"}` : "Select a server to browse"}
                </span>
              </div>
              {selected && (
                <button
                  type="button"
                  onClick={() => void handleTestConnection(selected)}
                  className="flex shrink-0 items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-sans text-[11px] text-emerald-300 hover:bg-zinc-700"
                >
                  <Plug className="h-3 w-3" />
                  Test
                </button>
              )}
            </div>
            {error && <div className="bg-rose-500/15 px-3 py-2 text-xs text-rose-300">{error}</div>}
            <div className="flex-1 overflow-y-auto p-2">
              {loading ? (
                <div className="py-12 text-center text-xs text-zinc-500">Connecting...</div>
              ) : (
                entries.map((entry) => (
                  <div
                    key={entry.path}
                    className="flex items-center justify-between gap-2 rounded px-2.5 py-1.5 text-xs hover:bg-zinc-800/80"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (entry.is_dir && selected) void browse(selected, entry.path);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      {entry.is_dir ? (
                        <Folder className="h-4 w-4 shrink-0 text-amber-400" />
                      ) : (
                        <File className="h-4 w-4 shrink-0 text-zinc-400" />
                      )}
                      <span className="truncate text-zinc-200">{entry.name}</span>
                    </button>
                    <span className="font-mono text-[11px] text-zinc-500">
                      {entry.is_dir ? "" : formatBytes(entry.size)}
                    </span>
                    {!entry.is_dir && (
                      <button
                        type="button"
                        onClick={() => void handleDownload(entry)}
                        className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
                        title={`Download to ${destDir}`}
                      >
                        <Download className="h-3 w-3 text-sky-400" />
                        Get
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
