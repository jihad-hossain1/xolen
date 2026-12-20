import React, { useEffect, useState } from "react";
import { Archive, Eye, EyeOff, Lock, X } from "lucide-react";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { useXplorarStore } from "../../store/useXplorarStore";
import type {
  ArchiveCompressionLevel,
  ArchiveCreateOptions,
  ArchiveFormatMode,
  ArchiveToolStatus,
} from "../../types/vfs";

interface ArchiveCompressDialogProps {
  onConfirm: (filename: string, options: ArchiveCreateOptions) => void;
  onClose: () => void;
}

export const ArchiveCompressDialog: React.FC<ArchiveCompressDialogProps> = ({
  onConfirm,
  onClose,
}) => {
  const config = useXplorarStore((s) => s.config);
  const archiveQueueRunning = useXplorarStore((s) => s.archiveQueueRunning);
  const defaultFormat: ArchiveFormatMode = config.archive_default_format ?? "zip";
  const defaultLevel: ArchiveCompressionLevel = config.archive_compression_level ?? "normal";
  const defaultEncrypted = (config.archive_default_encryption ?? "none") === "aes256";

  const [format, setFormat] = useState<ArchiveFormatMode>(defaultFormat);
  const [name, setName] = useState(`archive.${defaultFormat}`);
  const [level, setLevel] = useState<ArchiveCompressionLevel>(defaultLevel);
  const [usePassword, setUsePassword] = useState(defaultEncrypted);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [tools, setTools] = useState<ArchiveToolStatus | null>(null);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    ipc
      .archiveToolStatus()
      .then(setTools)
      .catch(() => setTools(null));
  }, []);

  const handleFormatChange = (nextFmt: ArchiveFormatMode) => {
    setFormat(nextFmt);
    setName((prev) => {
      const stripped = prev.replace(/\.(zip|rar)$/i, "");
      return `${stripped || "archive"}.${nextFmt}`;
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    if (!cleaned) return;
    onConfirm(cleaned, {
      format,
      compression_level: level,
      password: usePassword && password.length > 0 ? password : null,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Archive className="h-4 w-4 text-amber-400" />
            <span>Create Archive ({format.toUpperCase()})</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          {/* Filename */}
          <label className="block space-y-1">
            <span className="text-zinc-400">Archive filename</span>
            <input
              type="text"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
          </label>

          {/* Format + Compression Level */}
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-zinc-400">Format</span>
              <select
                value={format}
                onChange={(e) => handleFormatChange(e.target.value as ArchiveFormatMode)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100 focus:border-amber-500 focus:outline-none"
              >
                <option value="zip">ZIP (AES-256 native)</option>
                <option value="rar">RAR (requires rar CLI)</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-zinc-400">Compression level</span>
              <select
                value={level}
                onChange={(e) => setLevel(e.target.value as ArchiveCompressionLevel)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-zinc-100 focus:border-amber-500 focus:outline-none"
              >
                <option value="store">Store (No compression)</option>
                <option value="fast">Fast</option>
                <option value="normal">Normal (Balanced)</option>
                <option value="best">Best (Smallest)</option>
              </select>
            </label>
          </div>

          {format === "rar" && tools && !tools.rar_available && (
            <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
              <strong>rar</strong> CLI was not detected in PATH. Install RAR or switch format to ZIP.
            </div>
          )}

          {/* Password protection */}
          <div className="space-y-2 rounded-md border border-zinc-800 bg-zinc-950/70 p-2.5">
            <label className="flex cursor-pointer items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 font-medium text-zinc-200">
                <Lock className="h-3.5 w-3.5 text-amber-400" />
                <span>
                  Protect with password ({format === "zip" ? "AES-256" : "RAR -hp header + data"})
                </span>
              </span>
              <input
                type="checkbox"
                checked={usePassword}
                onChange={(e) => setUsePassword(e.target.checked)}
                className="h-4 w-4 accent-amber-500"
              />
            </label>

            {usePassword && (
              <div className="relative">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter archive password"
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 pr-8 text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-800 px-4 py-2.5 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim() || (usePassword && !password)}
            className="rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
          >
            {archiveQueueRunning ? "Queue Compression" : "Compress in Background"}
          </button>
        </div>
      </form>
    </div>
  );
};
