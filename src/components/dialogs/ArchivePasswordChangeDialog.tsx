import React, { useState } from "react";
import { Eye, EyeOff, KeyRound, X } from "lucide-react";
import { pathBaseName } from "../../lib/format";
import { useXplorarStore } from "../../store/useXplorarStore";

export const ArchivePasswordChangeDialog: React.FC = () => {
  const target = useXplorarStore((s) => s.archivePasswordChangeTarget);
  const changeArchivePassword = useXplorarStore((s) => s.changeArchivePassword);
  const closeChangeArchivePassword = useXplorarStore((s) => s.closeChangeArchivePassword);

  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [saving, setSaving] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  if (!target) return null;

  const resetAndClose = () => {
    setOldPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setValidationError(null);
    closeChangeArchivePassword();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      setValidationError("New password and confirmation do not match.");
      return;
    }
    setValidationError(null);
    setSaving(true);
    const ok = await changeArchivePassword(
      target,
      oldPassword || null,
      newPassword || null,
    );
    setSaving(false);
    if (ok) {
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
    }
  };

  const inputType = showPw ? "text" : "password";

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <KeyRound className="h-4 w-4 text-amber-400" />
            <span>Change Archive Password</span>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <p className="truncate font-mono text-zinc-400" title={target}>
            {pathBaseName(target)}
          </p>

          <label className="block space-y-1">
            <span className="text-zinc-400">Current password (leave blank if unprotected)</span>
            <input
              type={inputType}
              autoFocus
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              placeholder="Current password"
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-zinc-400">New password (leave blank to remove protection)</span>
            <input
              type={inputType}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="New password"
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-zinc-400">Confirm new password</span>
            <input
              type={inputType}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Confirm new password"
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 focus:border-amber-500 focus:outline-none"
            />
          </label>

          <button
            type="button"
            onClick={() => setShowPw((v) => !v)}
            className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-200"
          >
            {showPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            <span>{showPw ? "Hide passwords" : "Show passwords"}</span>
          </button>

          {validationError && (
            <p className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
              {validationError}
            </p>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-800 px-4 py-2.5 text-xs">
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
          >
            {saving ? "Updating..." : newPassword ? "Update Password" : "Remove Password"}
          </button>
        </div>
      </form>
    </div>
  );
};
