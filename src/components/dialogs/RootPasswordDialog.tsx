import React, { useState } from "react";
import { Lock, ShieldAlert, X } from "lucide-react";
import { useXplorarStore } from "../../store/useXplorarStore";

export const RootPasswordDialog: React.FC = () => {
  const rootPromptOpen = useXplorarStore((s) => s.rootPromptOpen);
  const rootPromptReason = useXplorarStore((s) => s.rootPromptReason);
  const rootPromptError = useXplorarStore((s) => s.rootPromptError);
  const rootUnlocking = useXplorarStore((s) => s.rootUnlocking);
  const unlockRoot = useXplorarStore((s) => s.unlockRoot);
  const closeRootPrompt = useXplorarStore((s) => s.closeRootPrompt);

  const [password, setPassword] = useState("");

  if (!rootPromptOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || rootUnlocking) return;
    const ok = await unlockRoot(password);
    if (ok) {
      setPassword("");
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <ShieldAlert className="h-4 w-4 text-amber-400" />
            <span>Unlock Root Session</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setPassword("");
              closeRootPrompt();
            }}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Cancel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <p className="text-zinc-300">
            {rootPromptReason ??
              "Enter your sudo password once for this session to modify system files and directories."}
          </p>

          <label className="block space-y-1">
            <span className="text-zinc-400">Password</span>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                type="password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="sudo password"
                disabled={rootUnlocking}
                className="w-full rounded border border-zinc-700 bg-zinc-950 py-1.5 pl-8 pr-3 text-zinc-100 focus:border-amber-500 focus:outline-none disabled:opacity-50"
              />
            </div>
          </label>

          {rootPromptError && (
            <p className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
              {rootPromptError}
            </p>
          )}

          <p className="text-[11px] text-zinc-500">
            Stored only in memory for this app session and cleared when Root Mode is turned off or
            the app closes.
          </p>
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-800 px-4 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => {
              setPassword("");
              closeRootPrompt();
            }}
            className="rounded border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!password || rootUnlocking}
            className="rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
          >
            {rootUnlocking ? "Verifying..." : "Unlock"}
          </button>
        </div>
      </form>
    </div>
  );
};
