import React, { useEffect, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes, formatDate } from "../../lib/format";
import { useXplorarStore } from "../../store/useXplorarStore";
import type { MimeHandlerInfo, VfsEntry } from "../../types/vfs";

interface PropertiesDialogProps {
  entry: VfsEntry;
  onClose: () => void;
}

export const PropertiesDialog: React.FC<PropertiesDialogProps> = ({ entry, onClose }) => {
  const rootMode = useXplorarStore((s) => s.config.root_mode);
  const platform = useXplorarStore((s) => s.platform);
  const pushToast = useXplorarStore((s) => s.pushToast);
  const refreshBothPanes = useXplorarStore((s) => s.refreshBothPanes);

  const [octal, setOctal] = useState(entry.permissions_octal ?? "0644");
  const [mime, setMime] = useState<MimeHandlerInfo | null>(null);
  const [copiedPath, setCopiedPath] = useState(false);

  const handleCopyFullPath = async () => {
    try {
      await navigator.clipboard.writeText(entry.path);
      setCopiedPath(true);
      pushToast("success", "Copied full path to clipboard");
      setTimeout(() => setCopiedPath(false), 1800);
    } catch {
      pushToast("error", "Could not access system clipboard");
    }
  };

  useEffect(() => {
    if (entry.kind !== "directory" && platform.platform === "linux") {
      ipc
        .queryMime(entry.path)
        .then(setMime)
        .catch(() => setMime(null));
    }
  }, [entry, platform.platform]);

  const handleSavePermissions = async () => {
    try {
      await ipc.setPermissions(entry.path, octal, rootMode);
      pushToast("success", `Updated permissions to ${octal}`);
      await refreshBothPanes();
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const handleClearDefaultApp = async () => {
    if (!mime) return;
    try {
      const cleared = await ipc.clearDefaultApp(mime.mime_type);
      pushToast(
        "info",
        cleared
          ? `Cleared custom default handler for ${mime.mime_type}`
          : `No user override found for ${mime.mime_type}`,
      );
      const updated = await ipc.queryMime(entry.path);
      setMime(updated);
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-lg rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
          <h2 className="truncate text-sm font-semibold text-zinc-100">
            Properties — {entry.name}
          </h2>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <div className="grid grid-cols-3 gap-2">
            <span className="text-zinc-400">Full Path</span>
            <div className="col-span-2 flex items-start justify-between gap-2">
              <span className="break-all font-mono text-zinc-200 select-all">{entry.path}</span>
              <button
                type="button"
                onClick={() => void handleCopyFullPath()}
                className="flex shrink-0 items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
                title="Copy full path"
              >
                {copiedPath ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy Full Path</span>
                  </>
                )}
              </button>
            </div>

            <span className="text-zinc-400">Type</span>
            <span className="col-span-2 capitalize text-zinc-200">{entry.kind}</span>

            <span className="text-zinc-400">Size</span>
            <span className="col-span-2 font-mono text-zinc-200">
              {formatBytes(entry.size)} ({entry.size.toLocaleString()} bytes)
            </span>

            <span className="text-zinc-400">Modified</span>
            <span className="col-span-2 text-zinc-200">{formatDate(entry.modified_ms)}</span>

            {entry.symlink_target && (
              <>
                <span className="text-zinc-400">Symlink Target</span>
                <span className="col-span-2 break-all font-mono text-cyan-300">
                  {entry.symlink_target}
                </span>
              </>
            )}
          </div>

          {platform.platform !== "windows" && entry.permissions_octal !== null && (
            <div className="border-t border-zinc-800 pt-3">
              <label className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Unix Permissions (octal)</span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={octal}
                    onChange={(e) => setOctal(e.target.value)}
                    className="w-24 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSavePermissions()}
                    className="rounded bg-amber-500 px-2.5 py-1 font-semibold text-zinc-950 hover:bg-amber-400"
                  >
                    Apply
                  </button>
                </div>
              </label>
            </div>
          )}

          {mime && (
            <div className="space-y-2 border-t border-zinc-800 pt-3">
              <div className="flex items-center justify-between">
                <span className="text-zinc-400">MIME Type</span>
                <span className="font-mono text-zinc-200">{mime.mime_type}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Default Handler</span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-zinc-200">
                    {mime.default_desktop_file ?? "None"}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleClearDefaultApp()}
                    className="rounded border border-zinc-700 px-2 py-1 text-zinc-300 hover:bg-zinc-800"
                  >
                    Clear Default
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end border-t border-zinc-800 px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
