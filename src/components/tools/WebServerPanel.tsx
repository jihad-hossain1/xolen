import React, { useEffect, useState } from "react";
import { Power, Wifi, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import type { LanServerStatus } from "../../types/vfs";

interface WebServerPanelProps {
  defaultRoot: string;
  onClose: () => void;
}

export const WebServerPanel: React.FC<WebServerPanelProps> = ({ defaultRoot, onClose }) => {
  const [status, setStatus] = useState<LanServerStatus | null>(null);
  const [rootDir, setRootDir] = useState(defaultRoot);
  const [port, setPort] = useState(8080);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ipc.lanServerStatus().then((st) => {
      setStatus(st);
      if (st.root_dir) setRootDir(st.root_dir);
      if (st.port) setPort(st.port);
    });
  }, []);

  useEffect(() => {
    if (!status?.running && defaultRoot) {
      setRootDir(defaultRoot);
    }
  }, [defaultRoot, status?.running]);

  const handleToggle = async () => {
    setError(null);
    try {
      if (status?.running) {
        const next = await ipc.lanServerStop();
        setStatus(next);
      } else {
        const next = await ipc.lanServerStart(rootDir, port, pin.trim() || null);
        setStatus(next);
      }
    } catch (err) {
      setError(String(err));
    }
  };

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

          <div className="space-y-2.5">
            <label className="block space-y-1">
              <span className="text-zinc-400">Shared Folder</span>
              <input
                type="text"
                disabled={status?.running}
                value={rootDir}
                onChange={(e) => setRootDir(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-zinc-100 disabled:opacity-60"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-zinc-400">Port</span>
                <input
                  type="number"
                  disabled={status?.running}
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value) || 8080)}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-zinc-100 disabled:opacity-60"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-zinc-400">Optional PIN</span>
                <input
                  type="password"
                  disabled={status?.running}
                  placeholder="Leave blank for open LAN"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 disabled:opacity-60"
                />
              </label>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleToggle()}
            className={`flex w-full items-center justify-center gap-2 rounded py-2 font-semibold ${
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
              <div className="rounded bg-zinc-900 px-3 py-1.5 font-mono text-sm font-semibold text-amber-400 select-all">
                {status.url}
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
    </div>
  );
};
