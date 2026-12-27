import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Lock,
  LockOpen,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes, formatDate } from "../../lib/format";
import { useXolenStore } from "../../store/useXolenStore";
import { EntryIcon } from "../common/EntryIcon";
import type { VaultEntry, VaultStatus } from "../../types/vfs";

interface VaultViewProps {
  onClose: () => void;
}

type LockedPanelMode = "unlock" | "recover" | "reset";

export const VaultView: React.FC<VaultViewProps> = ({ onClose }) => {
  const activePane = useXolenStore((s) => s.activePane);
  const activeWorkspacePage = useXolenStore((s) => s.activeWorkspacePage);
  const pane = useXolenStore((s) => s.panes[activePane]);
  const pendingVaultPaths = useXolenStore((s) => s.pendingVaultPaths);
  const clearPendingVaultPaths = useXolenStore((s) => s.clearPendingVaultPaths);
  const clearSelection = useXolenStore((s) => s.clearSelection);
  const refreshBothPanes = useXolenStore((s) => s.refreshBothPanes);
  const pushToast = useXolenStore((s) => s.pushToast);

  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [entries, setEntries] = useState<VaultEntry[]>([]);

  // Init / Unlock form
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Forgot password modes
  const [lockedMode, setLockedMode] = useState<LockedPanelMode>("unlock");
  const [recoveryInput, setRecoveryInput] = useState("");
  const [recoverNewPassword, setRecoverNewPassword] = useState("");
  const [recoverConfirmPassword, setRecoverConfirmPassword] = useState("");
  const [showRecoverPw, setShowRecoverPw] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState("");

  // Unlocked modals: one-time Recovery Key display & Change Password
  const [displayedRecoveryKey, setDisplayedRecoveryKey] = useState<string | null>(null);
  const [copiedRecoveryKey, setCopiedRecoveryKey] = useState(false);
  const [showChangePwModal, setShowChangePwModal] = useState(false);
  const [currentPw, setCurrentPw] = useState("");
  const [nextPw, setNextPw] = useState("");
  const [nextPwConfirm, setNextPwConfirm] = useState("");
  const [showChangePw, setShowChangePw] = useState(false);
  const [showRegenConfirm, setShowRegenConfirm] = useState(false);

  const [deleteOriginals, setDeleteOriginals] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showInfo, setShowInfo] = useState(false);

  const flushPendingVaultItems = async () => {
    const queued = useXolenStore.getState().pendingVaultPaths;
    if (queued.length === 0) return;
    try {
      const added = await ipc.vaultAddFiles(queued, true);
      clearPendingVaultPaths();
      clearSelection(activePane);
      await refreshBothPanes();
      pushToast("success", `Moved ${added.length} queued item(s) into Encrypted Vault`);
    } catch (err) {
      setError(String(err));
    }
  };

  const refreshVault = async () => {
    const st = await ipc.vaultStatus();
    setStatus(st);
    if (st.unlocked) {
      if (useXolenStore.getState().pendingVaultPaths.length > 0) {
        await flushPendingVaultItems();
      }
      const list = await ipc.vaultList();
      setEntries(list);
    } else {
      setEntries([]);
    }
  };

  useEffect(() => {
    if (activeWorkspacePage === "vault") {
      void refreshVault();
    }
  }, [activeWorkspacePage]);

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
        const res = await ipc.vaultInit(password);
        setDisplayedRecoveryKey(res.recovery_key);
      }
      setPassword("");
      setConfirmPassword("");
      setLockedMode("unlock");
      await refreshVault();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleRecoverWithKey = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!recoveryInput.trim()) {
      setError("Enter your recovery key.");
      return;
    }
    if (recoverNewPassword.length < 4) {
      setError("New master password must be at least 4 characters.");
      return;
    }
    if (recoverNewPassword !== recoverConfirmPassword) {
      setError("New password and confirm password do not match.");
      return;
    }
    try {
      await ipc.vaultRecoverWithKey(recoveryInput.trim(), recoverNewPassword);
      setRecoveryInput("");
      setRecoverNewPassword("");
      setRecoverConfirmPassword("");
      setLockedMode("unlock");
      pushToast("success", "Vault recovered and master password updated");
      await refreshVault();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleResetVault = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (resetConfirmText.trim().toUpperCase() !== "RESET") {
      setError('Type "RESET" to confirm permanent deletion of the vault.');
      return;
    }
    try {
      await ipc.vaultReset();
      setResetConfirmText("");
      setPassword("");
      setConfirmPassword("");
      setLockedMode("unlock");
      pushToast("info", "Vault wiped. You can now create a new Vault.");
      await refreshVault();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (nextPw.length < 4) {
      setError("New master password must be at least 4 characters.");
      return;
    }
    if (nextPw !== nextPwConfirm) {
      setError("New password and confirm password do not match.");
      return;
    }
    try {
      await ipc.vaultChangePassword(currentPw, nextPw);
      setCurrentPw("");
      setNextPw("");
      setNextPwConfirm("");
      setShowChangePwModal(false);
      pushToast("success", "Master password changed successfully");
      await refreshVault();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleRegenerateRecoveryKey = async () => {
    setError(null);
    try {
      const key = await ipc.vaultRegenerateRecoveryKey();
      setShowRegenConfirm(false);
      setDisplayedRecoveryKey(key);
      await refreshVault();
    } catch (err) {
      setError(String(err));
    }
  };

  const handleCopyRecoveryKey = async () => {
    if (!displayedRecoveryKey) return;
    try {
      await navigator.clipboard.writeText(displayedRecoveryKey);
      setCopiedRecoveryKey(true);
      pushToast("success", "Copied recovery key to clipboard");
      window.setTimeout(() => setCopiedRecoveryKey(false), 1800);
    } catch {
      pushToast("error", "Could not access system clipboard");
    }
  };

  const handleDownloadRecoveryKey = () => {
    if (!displayedRecoveryKey) return;
    const text = [
      "XOLEN Encrypted Vault — Recovery Key",
      "====================================",
      "",
      `Recovery Key: ${displayedRecoveryKey}`,
      "",
      "Keep this file in a safe offline location (e.g. password manager or printed copy).",
      "Use this key to recover your Vault and set a new master password if you forget it.",
      "",
    ].join("\n");
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "xolen-vault-recovery-key.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLock = async () => {
    await ipc.vaultLock();
    setDisplayedRecoveryKey(null);
    setShowChangePwModal(false);
    setShowRegenConfirm(false);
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
      pushToast("info", "Select files or folders in the active pane first to encrypt into Vault.");
      return;
    }
    try {
      const added = await ipc.vaultAddFiles(paths, deleteOriginals);
      pushToast("success", `Encrypted ${added.length} item(s) into Vault`);
      clearSelection(activePane);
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
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-900">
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
        <div className="flex flex-wrap items-center gap-1.5">
          {status?.unlocked && (
            <>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setShowChangePwModal(true);
                }}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
                title="Change master password"
              >
                <KeyRound className="h-3.5 w-3.5 text-sky-400" />
                <span className="hidden sm:inline">Change Password</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  if (status.has_recovery_key) {
                    setShowRegenConfirm(true);
                  } else {
                    void handleRegenerateRecoveryKey();
                  }
                }}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
                title={
                  status.has_recovery_key
                    ? "Generate a new recovery key (replaces previous key)"
                    : "Generate a one-time recovery key for this vault"
                }
              >
                <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
                <span className="hidden sm:inline">
                  {status.has_recovery_key ? "New Recovery Key" : "Create Recovery Key"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleLock()}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
              >
                <Lock className="h-3.5 w-3.5 text-amber-400" />
                <span>Lock Vault</span>
              </button>
            </>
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
              <strong>AES-256-GCM</strong> authenticated encryption for both file contents and the
              filename index.
            </p>
            <p className="mt-1.5 text-zinc-400">
              Your master password is never stored. Keep your <strong>Recovery Key</strong> safe to
              regain access if you ever forget your password.
            </p>
          </div>
        )}
      </div>

      {error && <div className="bg-rose-500/15 px-4 py-2 text-xs text-rose-300">{error}</div>}

      {!status?.unlocked && pendingVaultPaths.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-500/30 bg-emerald-500/10 px-4 py-2 text-[11px] text-emerald-200">
          <span>
            <strong>{pendingVaultPaths.length}</strong> selected item(s) queued to encrypt &amp;
            move into Vault once unlocked.
          </span>
          <button
            type="button"
            onClick={clearPendingVaultPaths}
            className="rounded border border-emerald-500/40 px-2 py-0.5 text-[10px] hover:bg-emerald-500/20"
          >
            Cancel queue
          </button>
        </div>
      )}

      {!status?.unlocked ? (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {status?.initialized && lockedMode === "recover" ? (
            <form
              onSubmit={handleRecoverWithKey}
              className="mx-auto my-8 w-full max-w-sm space-y-4 p-4 text-xs"
            >
              <div className="flex flex-col items-center gap-2 text-center">
                <KeyRound className="h-10 w-10 text-emerald-400" />
                <h3 className="text-sm font-semibold text-zinc-100">Recover Vault Access</h3>
                <p className="text-zinc-400">
                  Enter your saved Recovery Key to unlock your vault and set a new master password
                  without losing any files.
                </p>
              </div>

              <div className="space-y-2.5">
                <input
                  autoFocus
                  type="text"
                  placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                  value={recoveryInput}
                  onChange={(e) => setRecoveryInput(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-xs uppercase text-zinc-100 outline-none focus:border-amber-500"
                />
                <div className="relative">
                  <input
                    type={showRecoverPw ? "text" : "password"}
                    placeholder="New master password..."
                    value={recoverNewPassword}
                    onChange={(e) => setRecoverNewPassword(e.target.value)}
                    className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 pr-9 text-sm text-zinc-100 outline-none focus:border-amber-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRecoverPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
                    title={showRecoverPw ? "Hide password" : "Show password"}
                  >
                    {showRecoverPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <input
                  type={showRecoverPw ? "text" : "password"}
                  placeholder="Confirm new master password..."
                  value={recoverConfirmPassword}
                  onChange={(e) => setRecoverConfirmPassword(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 outline-none focus:border-amber-500"
                />
              </div>

              <button
                type="submit"
                className="flex w-full items-center justify-center gap-1.5 rounded bg-emerald-600 py-2 font-semibold text-white hover:bg-emerald-500"
              >
                <LockOpen className="h-4 w-4" />
                Recover &amp; Set New Password
              </button>

              <div className="flex items-center justify-between pt-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setLockedMode("unlock");
                  }}
                  className="text-zinc-400 hover:text-zinc-200"
                >
                  ← Back to Unlock
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setLockedMode("reset");
                  }}
                  className="text-rose-400 hover:text-rose-300"
                >
                  Lost Recovery Key? Reset Vault
                </button>
              </div>
            </form>
          ) : status?.initialized && lockedMode === "reset" ? (
            <form
              onSubmit={handleResetVault}
              className="mx-auto my-8 w-full max-w-sm space-y-4 p-4 text-xs"
            >
              <div className="flex flex-col items-center gap-2 text-center">
                <AlertTriangle className="h-10 w-10 text-rose-400" />
                <h3 className="text-sm font-semibold text-rose-300">Wipe &amp; Reset Vault</h3>
                <p className="text-zinc-400">
                  Without your master password or Recovery Key, encrypted files cannot be decrypted.
                  Resetting permanently deletes all encrypted files so you can create a new Vault.
                </p>
              </div>

              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-[11px] text-rose-200">
                This action is <strong>irreversible</strong>. All files stored inside{" "}
                <span className="break-all font-mono">{status.vault_dir}</span> will be permanently
                deleted.
              </div>

              <div className="space-y-1.5">
                <label className="block text-zinc-400">
                  Type <strong className="font-mono text-zinc-100">RESET</strong> to confirm:
                </label>
                <input
                  autoFocus
                  type="text"
                  placeholder="RESET"
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  className="w-full rounded border border-rose-500/50 bg-zinc-950 px-3 py-2 font-mono text-sm uppercase text-zinc-100 outline-none focus:border-rose-400"
                />
              </div>

              <button
                type="submit"
                disabled={resetConfirmText.trim().toUpperCase() !== "RESET"}
                className="flex w-full items-center justify-center gap-1.5 rounded bg-rose-600 py-2 font-semibold text-white hover:bg-rose-500 disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" />
                Permanently Wipe &amp; Reset Vault
              </button>

              <div className="flex items-center justify-between pt-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setResetConfirmText("");
                    setLockedMode("unlock");
                  }}
                  className="text-zinc-400 hover:text-zinc-200"
                >
                  ← Back to Unlock
                </button>
                {status.has_recovery_key && (
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setLockedMode("recover");
                    }}
                    className="text-emerald-400 hover:text-emerald-300"
                  >
                    Use Recovery Key instead
                  </button>
                )}
              </div>
            </form>
          ) : (
            <form
              onSubmit={handleInitOrUnlock}
              className="mx-auto my-10 w-full max-w-sm space-y-4 p-4 text-xs"
            >
              <div className="flex flex-col items-center gap-2 text-center">
                <Lock className="h-10 w-10 text-amber-400" />
                <h3 className="text-sm font-semibold text-zinc-100">
                  {status?.initialized ? "Unlock Your Vault" : "Create Encrypted Vault"}
                </h3>
                <p className="text-zinc-400">
                  {status?.initialized
                    ? "Enter your master password to unlock your vault."
                    : "Set a master password to protect your private files locally. A one-time Recovery Key will be generated automatically."}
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

              {status?.initialized && (
                <div className="flex items-center justify-center gap-3 pt-1 text-[11px]">
                  {status.has_recovery_key && (
                    <button
                      type="button"
                      onClick={() => {
                        setError(null);
                        setLockedMode("recover");
                      }}
                      className="text-amber-400 hover:text-amber-300"
                    >
                      Forgot password? Use Recovery Key
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setLockedMode("reset");
                    }}
                    className="text-zinc-400 hover:text-rose-300"
                  >
                    {status.has_recovery_key ? "Reset Vault" : "Forgot password? Reset Vault"}
                  </button>
                </div>
              )}
            </form>
          )}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          {!status.has_recovery_key && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-[11px] text-amber-200">
              <span>
                No Recovery Key is configured for this vault yet. Generate one so you can recover
                access if you ever forget your master password.
              </span>
              <button
                type="button"
                onClick={() => void handleRegenerateRecoveryKey()}
                className="shrink-0 rounded bg-amber-500 px-2.5 py-1 font-semibold text-zinc-950 hover:bg-amber-400"
              >
                Generate Recovery Key
              </button>
            </div>
          )}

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
            <span className="text-zinc-500">{entries.length} encrypted item(s)</span>
          </div>

          <div className="flex-1 overflow-y-auto p-2">
            {entries.length === 0 ? (
              <div className="py-12 text-center text-xs text-zinc-500">
                Vault is empty. Select files or folders in either pane and click &ldquo;Encrypt Selected&rdquo; or right-click → &ldquo;Send to Vault&rdquo;.
              </div>
            ) : (
              entries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-center justify-between gap-3 rounded px-3 py-2 text-xs hover:bg-zinc-800/80"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <EntryIcon isDir={Boolean(entry.is_dir)} name={entry.name} className="h-4 w-4" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-medium text-zinc-100">{entry.name}</span>
                        {entry.is_dir && (
                          <span className="shrink-0 rounded bg-amber-500/15 px-1 py-0.2 text-[9px] text-amber-300">
                            Folder
                          </span>
                        )}
                      </div>
                      <div className="truncate font-mono text-[11px] text-zinc-500">
                        {formatBytes(entry.size)} · Added {formatDate(entry.added_at_ms)}
                      </div>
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

      {/* One-Time Recovery Key Modal */}
      {displayedRecoveryKey && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md space-y-4 rounded-xl border border-amber-500/50 bg-zinc-900 p-5 text-xs shadow-2xl"
          >
            <div className="flex items-center gap-2 text-amber-300">
              <KeyRound className="h-5 w-5 shrink-0" />
              <h3 className="text-sm font-semibold text-zinc-100">Save Your Recovery Key</h3>
            </div>
            <p className="text-zinc-300">
              Store this one-time Recovery Key in a safe place (like a password manager or printed
              note). If you ever forget your master password, this key is the{" "}
              <strong className="text-zinc-100">only way</strong> to recover your Vault files.
            </p>
            <div className="rounded-lg border border-zinc-700 bg-zinc-950 p-3 text-center font-mono text-sm font-semibold tracking-wider text-amber-300 select-all break-all">
              {displayedRecoveryKey}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyRecoveryKey()}
                className="flex flex-1 items-center justify-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-3 py-2 font-medium text-zinc-100 hover:bg-zinc-700"
              >
                {copiedRecoveryKey ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Key</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadRecoveryKey}
                className="flex flex-1 items-center justify-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-3 py-2 font-medium text-zinc-100 hover:bg-zinc-700"
              >
                <Download className="h-3.5 w-3.5 text-sky-400" />
                <span>Download .txt</span>
              </button>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setDisplayedRecoveryKey(null)}
                className="rounded bg-amber-500 px-4 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
              >
                I&apos;ve Saved My Key
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Regenerate Recovery Key Confirm Modal */}
      {showRegenConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-4"
          onClick={() => setShowRegenConfirm(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm space-y-4 rounded-xl border border-zinc-700 bg-zinc-900 p-5 text-xs shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-zinc-100">Generate New Recovery Key?</h3>
            <p className="text-zinc-300">
              Generating a new Recovery Key will immediately invalidate your previous Recovery Key.
              Your files and master password will stay unchanged.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRegenConfirm(false)}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-zinc-200 hover:bg-zinc-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleRegenerateRecoveryKey()}
                className="rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
              >
                Generate New Key
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Master Password Modal */}
      {showChangePwModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-4"
          onClick={() => setShowChangePwModal(false)}
        >
          <form
            role="dialog"
            aria-modal="true"
            onSubmit={handleChangePassword}
            className="w-full max-w-sm space-y-3 rounded-xl border border-zinc-700 bg-zinc-900 p-5 text-xs shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-zinc-100">Change Master Password</h3>
              <button
                type="button"
                onClick={() => setShowChangePwModal(false)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2">
              <div className="relative">
                <input
                  autoFocus
                  type={showChangePw ? "text" : "password"}
                  placeholder="Current master password..."
                  value={currentPw}
                  onChange={(e) => setCurrentPw(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 pr-9 text-zinc-100 outline-none focus:border-amber-500"
                />
                <button
                  type="button"
                  onClick={() => setShowChangePw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
                  title={showChangePw ? "Hide passwords" : "Show passwords"}
                >
                  {showChangePw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <input
                type={showChangePw ? "text" : "password"}
                placeholder="New master password..."
                value={nextPw}
                onChange={(e) => setNextPw(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 outline-none focus:border-amber-500"
              />
              <input
                type={showChangePw ? "text" : "password"}
                placeholder="Confirm new master password..."
                value={nextPwConfirm}
                onChange={(e) => setNextPwConfirm(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 outline-none focus:border-amber-500"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowChangePwModal(false)}
                className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-zinc-200 hover:bg-zinc-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-amber-500 px-3.5 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
              >
                Update Password
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
