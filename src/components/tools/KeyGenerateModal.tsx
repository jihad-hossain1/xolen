import React, { useState } from "react";
import { KeyRound, Loader2, Shield, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import type { GeneratedSshKeypair } from "../../types/vfs";

export interface GeneratedKeyResult {
  label: string;
  passphrase: string;
  keypair: GeneratedSshKeypair;
  saveToSshDir: boolean;
}

interface KeyGenerateModalProps {
  isMobile: boolean;
  defaultAlgorithm?: "ed25519" | "ecdsa-p256" | "rsa-2048" | "rsa-4096" | "ed25519-sk";
  onGenerated: (result: GeneratedKeyResult) => void;
  onClose: () => void;
}

const ALGORITHMS: Array<{
  id: "ed25519" | "ecdsa-p256" | "rsa-2048" | "rsa-4096" | "ed25519-sk";
  label: string;
  desc: string;
  desktopOnly?: boolean;
}> = [
  { id: "ed25519", label: "ED25519", desc: "Recommended · Fast, compact & secure" },
  { id: "ecdsa-p256", label: "ECDSA P-256", desc: "NIST curve · Broad enterprise compatibility" },
  { id: "rsa-4096", label: "RSA 4096", desc: "Maximum legacy compatibility · Slower to generate" },
  { id: "rsa-2048", label: "RSA 2048", desc: "Legacy compatibility · Fast generation" },
  {
    id: "ed25519-sk",
    label: "ED25519-SK (FIDO2)",
    desc: "Hardware security key via OpenSSH ssh-keygen",
    desktopOnly: true,
  },
];

export const KeyGenerateModal: React.FC<KeyGenerateModalProps> = ({
  isMobile,
  defaultAlgorithm = "ed25519",
  onGenerated,
  onClose,
}) => {
  const [label, setLabel] = useState("");
  const [algorithm, setAlgorithm] = useState(defaultAlgorithm);
  const [comment, setComment] = useState("xolen-key");
  const [passphrase, setPassphrase] = useState("");
  const [confirmPassphrase, setConfirmPassphrase] = useState("");
  const [saveToSshDir, setSaveToSshDir] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) {
      setError("Please enter a label for this key.");
      return;
    }
    if (passphrase && passphrase !== confirmPassphrase) {
      setError("Passphrases do not match.");
      return;
    }
    setGenerating(true);
    setError(null);
    try {
      const keypair = await ipc.sshKeyGenerate(
        algorithm,
        comment.trim() || label.trim(),
        passphrase || null,
      );
      onGenerated({
        label: label.trim(),
        passphrase,
        keypair,
        saveToSshDir: !isMobile && saveToSshDir,
      });
    } catch (err) {
      setError(String(err));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3 text-sm font-semibold text-zinc-100">
          <span className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-amber-400" />
            Generate SSH Key Pair
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4 text-xs">
          <div>
            <label className="mb-1 block font-medium text-zinc-300">Label *</label>
            <input
              autoFocus
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="e.g. Production Server Key"
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="mb-1 block font-medium text-zinc-300">Algorithm</label>
            <div className="space-y-1.5">
              {ALGORITHMS.filter((a) => !a.desktopOnly || !isMobile).map((alg) => (
                <label
                  key={alg.id}
                  className={`flex cursor-pointer items-center justify-between rounded border px-2.5 py-1.5 transition-colors ${
                    algorithm === alg.id
                      ? "border-amber-500 bg-amber-500/10 text-zinc-100"
                      : "border-zinc-800 bg-zinc-950/60 text-zinc-300 hover:border-zinc-700"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="ssh-alg"
                      checked={algorithm === alg.id}
                      onChange={() => setAlgorithm(alg.id)}
                      className="accent-amber-500"
                    />
                    <div>
                      <div className="font-semibold">{alg.label}</div>
                      <div className="text-[10px] text-zinc-400">{alg.desc}</div>
                    </div>
                  </div>
                  {alg.desktopOnly && <Shield className="h-3.5 w-3.5 text-amber-400" />}
                </label>
              ))}
            </div>
          </div>

          <div>
            <label className="mb-1 block font-medium text-zinc-300">Comment</label>
            <input
              type="text"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="user@machine"
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block font-medium text-zinc-300">
                Passphrase <span className="text-zinc-500">(optional)</span>
              </label>
              <input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Encrypt key"
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-300">Confirm</label>
              <input
                type="password"
                value={confirmPassphrase}
                onChange={(e) => setConfirmPassphrase(e.target.value)}
                placeholder="Repeat passphrase"
                disabled={!passphrase}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none disabled:opacity-50"
              />
            </div>
          </div>

          {!isMobile && (
            <label className="flex items-center gap-2 text-zinc-300">
              <input
                type="checkbox"
                checked={saveToSshDir}
                onChange={(e) => setSaveToSshDir(e.target.checked)}
                className="accent-amber-500"
              />
              <span>Also save a copy to ~/.ssh/ (mode 0600)</span>
            </label>
          )}

          {error && (
            <div className="rounded border border-rose-500/40 bg-rose-950/50 px-2.5 py-1.5 text-[11px] text-rose-300">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 px-4 py-2.5 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={generating}
            className="flex items-center gap-1.5 rounded bg-amber-500 px-3.5 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-60"
          >
            {generating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Generate
          </button>
        </div>
      </form>
    </div>
  );
};
