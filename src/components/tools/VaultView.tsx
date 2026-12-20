import React, { useEffect, useState } from "react";
import { Download, Eye, EyeOff, Info, Lock, LockOpen, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes, formatDate } from "../../lib/format";
import { useXplorarStore } from "../../store/useXplorarStore";
import type { VaultEntry, VaultStatus } from "../../types/vfs";

interface VaultViewProps {
  onClose: () => void;
}

export const VaultView: React.FC<VaultViewProps> = ({ onClose }) => {
  const activePane = useXplorarStore((s) => s.activePane);
  const pane = useXplorarStore((s) => s.panes[activePane]);
  const refreshBothPanes = useXplorarStore((s) => s.refreshBothPanes);
  const pushToast = useXplorarStore((s) => s.pushToast);

  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [entries, setEntries] = useState<VaultEntry[]>([]);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [deleteOriginals, setDeleteOriginals] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);

  const refreshVault = async () => {
    const st = await ipc.vaultStatus();
    setStatus(st);
    if (st.unlocked) {
      const list = await ipc.vaultList();
      setEntries(list);
    } else {
      setEntries([]);
    }
  };

  useEffect(() => {
    void refreshVault();
  }, []);

  const handleInitOrUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      if (status?.initialized) {
        await ipc.vaultUnlock(password);
      } else {
        if (!password) {
          setError("Master password cannot be empty.");
          return;
        }
        if (password !== confirmPassword) {
          setError("Password and confirm password do not match.");
          return;
        }
        await ipc.vaultInit(password);
      }
      setPassword("");
      setConfirmPassword("");
      await refreshVault();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleLock = async () => {
    await ipc.vaultLock();
    await refreshVault();
  };

  const handleAddSelected = async () => {
    const paths =
      pane.selectedPaths.length > 0
        ? pane.selectedPaths
        : pane.focusedPath && pane.focusedPath !== pane.rootPath
          ? [pane.focusedPath]
          : [];
    if (paths.length === 0) {
      pushToast("info", "Select files in the active pane first to encrypt into Vault.");
      return;
    }
    try {
      const added = await ipc.vaultAddFiles(paths, deleteOriginals);
      pushToast("success", `Encrypted ${added.length} file(s) into Vault`);
      await refreshVault();
      if (deleteOriginals) await refreshBothPanes();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleExtract = async (entry: VaultEntry) => {
    try {
      const outPath = await ipc.vaultExtractFile(entry.id, pane.rootPath);
      pushToast("success", `Decrypted → ${outPath}`);
      await refreshBothPanes();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleDelete = async (entry: VaultEntry) => {
    try {
      await ipc.vaultDeleteFile(entry.id);
      await refreshVault();
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        <div className="relative flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span className="font-semibold text-zinc-100">Encrypted Vault</span>
            {status?.unlocked && (
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] text-emerald-300">
                UNLOCKED
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {status?.unlocked && (
              <button
                type="button"
                onClick={() => void handleLock()}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
              >
                <Lock className="h-3.5 w-3.5 text-amber-400" />
                Lock Vault
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowInfo((v) => !v)}
              className={`rounded p-1 hover:bg-zinc-800 hover:text-zinc-100 ${
                showInfo ? "bg-zinc-800 text-amber-400" : "text-zinc-400"
              }`}
              title="Vault encryption info"
            >
              <Info className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Close Vault"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {showInfo && (
            <div className="absolute right-3 top-full z-20 mt-1 w-72 rounded-md border border-zinc-700 bg-zinc-900 p-3 text-[11px] leading-relaxed text-zinc-300 shadow-2xl">
              <div className="mb-1 font-semibold text-zinc-100">Encryption Details</div>
              <p>
                Protected with <strong>Argon2id</strong> key derivation and{" "}
                <strong>AES-256-GCM</strong> authenticated encryption for both file contents and
                the filename index.
              </p>
              <p className="mt-1.5 text-zinc-400">
                Stored locally in your user data directory.
              </p>
            </div>
          )}
        </div>

        {error && <div className="bg-rose-500/15 px-4 py-2 text-xs text-rose-300">{error}</div>}

        {!status?.unlocked ? (
          <form onSubmit={handleInitOrUnlock} className="mx-auto my-10 w-full max-w-sm space-y-4 p-4 text-xs">
            <div className="flex flex-col items-center gap-2 text-center">
              <Lock className="h-10 w-10 text-amber-400" />
              <h3 className="text-sm font-semibold text-zinc-100">
                {status?.initialized ? "Unlock Your Vault" : "Create Encrypted Vault"}
              </h3>
              <p className="text-zinc-400">
                {status?.initialized
                  ? "Enter your master password to unlock your vault."
                  : "Set a master password to protect your private files locally."}
              </p>
            </div>

            <div className="space-y-2.5">
              <div className="relative">
                <input
                  autoFocus
                  type={showPassword ? "text" : "password"}
                  placeholder="Master password..."
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 pr-9 text-sm text-zinc-100 outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
                  title={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              {!status?.initialized && (
                <div className="relative">
                  <input
                    type={showConfirmPassword ? "text" : "password"}
                    placeholder="Confirm master password..."
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 pr-9 text-sm text-zinc-100 outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
                    title={showConfirmPassword ? "Hide password" : "Show password"}
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              )}
            </div>

            <button
              type="submit"
              className="flex w-full items-center justify-center gap-1.5 rounded bg-amber-500 py-2 font-semibold text-zinc-950 hover:bg-amber-400"
            >
              <LockOpen className="h-4 w-4" />
              {status?.initialized ? "Unlock" : "Initialize Vault"}
            </button>
          </form>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/60 px-4 py-2 text-xs">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleAddSelected()}
                  className="flex items-center gap-1.5 rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Encrypt Selected from Active Pane
                </button>
                <label className="flex items-center gap-1.5 text-zinc-400">
                  <input
                    type="checkbox"
                    checked={deleteOriginals}
                    onChange={(e) => setDeleteOriginals(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Remove originals after encrypting
                </label>
              </div>
              <span className="text-zinc-500">{entries.length} encrypted file(s)</span>
            </div>

            <div className="flex-1 overflow-y-auto p-2">
              {entries.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  Vault is empty. Select files in either pane and click &ldquo;Encrypt Selected&rdquo;.
                </div>
              ) : (
                entries.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 rounded px-3 py-2 text-xs hover:bg-zinc-800/80"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-zinc-100">{entry.name}</div>
                      <div className="truncate font-mono text-[11px] text-zinc-500">
                        {formatBytes(entry.size)} · Added {formatDate(entry.added_at_ms)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleExtract(entry)}
                        className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
                        title={`Decrypt to ${pane.rootPath}`}
                      >
                        <Download className="h-3.5 w-3.5 text-sky-400" />
                        Decrypt
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(entry)}
                        className="rounded p-1 text-rose-400 hover:bg-rose-500/20"
                        title="Delete permanently from Vault"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
