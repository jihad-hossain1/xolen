import React, { useMemo, useState } from "react";
import {
  Check,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileJson,
  LogOut,
  RefreshCw,
  Upload,
  User,
  X,
} from "lucide-react";
import pkg from "../../../package.json";
import type { SshWorkspaceData } from "../../types/vfs";
import {
  buildSshExportBundle,
  mergeSshWorkspaces,
  parseSshImportJson,
  type DuplicateIpPolicy,
} from "../../lib/sshSyncMerge";
import type { UseSshCloudSyncResult } from "../../hooks/useSshCloudSync";

interface SshCloudSyncModalProps {
  workspace: SshWorkspaceData;
  onApplyWorkspace: (next: SshWorkspaceData) => Promise<void>;
  cloud: UseSshCloudSyncResult;
  pushToast: (kind: "info" | "success" | "error", text: string) => void;
  onClose: () => void;
}

type ModalTab = "json" | "cloud";
type AuthMode = "login" | "register" | "forgot";

export const SshCloudSyncModal: React.FC<SshCloudSyncModalProps> = ({
  workspace,
  onApplyWorkspace,
  cloud,
  pushToast,
  onClose,
}) => {
  const [tab, setTab] = useState<ModalTab>("json");

  // JSON Export/Import state
  const [includePasswords, setIncludePasswords] = useState(true);
  const [copiedJson, setCopiedJson] = useState(false);
  const [importText, setImportText] = useState("");
  const [importPolicy, setImportPolicy] = useState<DuplicateIpPolicy>("merge");
  const [importAndPush, setImportAndPush] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Cloud Auth state
  const [authMode, setAuthMode] = useState<AuthMode>("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [cloudPolicy, setCloudPolicy] = useState<DuplicateIpPolicy>("merge");

  const importPreview = useMemo(() => {
    if (!importText.trim()) return null;
    try {
      const parsed = parseSshImportJson(importText);
      const preview = mergeSshWorkspaces(workspace, parsed, importPolicy);
      return { parsed, preview, error: null as string | null };
    } catch (err) {
      return {
        parsed: null,
        preview: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [importText, workspace, importPolicy]);

  const handleDownloadJson = () => {
    const bundle = buildSshExportBundle(workspace, pkg.version, includePasswords);
    const json = JSON.stringify(bundle, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const date = new Date().toISOString().slice(0, 10);
    const a = document.createElement("a");
    a.href = url;
    a.download = `linux-xplorar-ssh-config-${date}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(
      "success",
      `Exported ${workspace.hosts.length} host(s) to JSON${includePasswords ? "" : " (passwords stripped)"}.`,
    );
  };

  const handleCopyJson = async () => {
    const bundle = buildSshExportBundle(workspace, pkg.version, includePasswords);
    try {
      await navigator.clipboard.writeText(JSON.stringify(bundle, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1500);
      pushToast("success", "Copied SSH config JSON to clipboard.");
    } catch {
      pushToast("error", "Clipboard write failed.");
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      setImportText(typeof reader.result === "string" ? reader.result : "");
    };
    reader.onerror = () => setImportError("Failed to read selected JSON file.");
    reader.readAsText(file);
  };

  const handleConfirmImport = async () => {
    if (!importPreview || !importPreview.preview) {
      setImportError(importPreview?.error ?? "Paste or select a valid JSON file.");
      return;
    }
    const { merged, stats } = importPreview.preview;
    await onApplyWorkspace(merged);

    if (importAndPush && cloud.isAuthenticated) {
      try {
        await cloud.pushToCloud(merged);
      } catch (err) {
        pushToast("error", `Imported locally, but cloud push failed: ${String(err)}`);
      }
    }

    pushToast(
      "success",
      `Imported JSON: +${stats.hostsAdded} added, ${stats.hostsUpdated} updated, ${stats.hostsSkipped} skipped (${stats.duplicateIps.length} duplicate IP match${stats.duplicateIps.length === 1 ? "" : "es"}).`,
    );
    setImportText("");
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthInfo(null);
    setAuthBusy(true);
    try {
      if (authMode === "login") {
        const u = await cloud.login(email, password);
        pushToast("success", `Signed in as ${u.name} (${u.email})`);
        setPassword("");
      } else if (authMode === "register") {
        const res = await cloud.register(name, email, password);
        if (res.user) {
          pushToast("success", `Account created & signed in as ${res.user.email}`);
          setPassword("");
        } else {
          setAuthInfo(res.message || "Account created! You can now sign in.");
          setAuthMode("login");
        }
      } else {
        const msg = await cloud.forgotPassword(email);
        setAuthInfo(msg);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : String(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePullCloud = async () => {
    try {
      const { merged, stats } = await cloud.pullAndMerge(workspace, cloudPolicy);
      await onApplyWorkspace(merged);
      pushToast(
        "success",
        `Cloud pull complete: +${stats.hostsAdded} added, ${stats.hostsUpdated} updated, ${stats.hostsSkipped} skipped.`,
      );
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const handlePushCloud = async () => {
    try {
      await cloud.pushToCloud(workspace);
      pushToast(
        "success",
        `Synced ${workspace.hosts.length} host(s) to your cloud account.`,
      );
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-950/70 px-4 py-3">
          <div className="flex items-center gap-2">
            <Cloud className="h-4 w-4 text-amber-400" />
            <div>
              <h3 className="text-sm font-semibold">
                SSH Config Export / Import &amp; Cloud Sync
              </h3>
              <p className="text-[11px] text-zinc-400">
                Offline-first by default · Duplicate hosts identified by Host IP
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab switcher */}
        <div className="flex items-center gap-1 border-b border-zinc-800 bg-zinc-950/40 px-4 pt-2 text-xs">
          <button
            type="button"
            onClick={() => setTab("json")}
            className={`flex items-center gap-1.5 rounded-t border border-b-0 px-3 py-1.5 font-medium ${
              tab === "json"
                ? "border-zinc-700 bg-zinc-900 text-amber-300"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <FileJson className="h-3.5 w-3.5" />
            JSON Export / Import (Offline)
          </button>
          <button
            type="button"
            onMouseEnter={() => cloud.prefetchConfigs()}
            onClick={() => {
              cloud.prefetchConfigs();
              setTab("cloud");
            }}
            className={`flex items-center gap-1.5 rounded-t border border-b-0 px-3 py-1.5 font-medium ${
              tab === "cloud"
                ? "border-zinc-700 bg-zinc-900 text-amber-300"
                : "border-transparent text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {cloud.isAuthenticated ? (
              <Cloud className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <CloudOff className="h-3.5 w-3.5" />
            )}
            Cloud Sync (Optional)
          </button>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs">
          {tab === "json" ? (
            <>
              {/* Export Card */}
              <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-100">
                    Export SSH Configuration (JSON)
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400">
                    {workspace.hosts.length} hosts · {workspace.groups.length} groups ·{" "}
                    {workspace.snippets.length} snippets
                  </span>
                </div>
                <p className="text-[11px] text-zinc-400">
                  Portable JSON backup that any user can import offline or merge into their synced account.
                </p>
                <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
                  <input
                    type="checkbox"
                    checked={includePasswords}
                    onChange={(e) => setIncludePasswords(e.target.checked)}
                    className="accent-amber-500"
                  />
                  Include saved passwords in exported JSON
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyJson()}
                    className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-zinc-200 hover:bg-zinc-700"
                  >
                    {copiedJson ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    Copy JSON
                  </button>
                </div>
              </div>

              {/* Import Card */}
              <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-100">
                    Import SSH Configuration (JSON)
                  </span>
                  <label className="flex cursor-pointer items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] text-amber-300 hover:bg-zinc-700">
                    <Upload className="h-3.5 w-3.5" />
                    Choose .json file
                    <input
                      type="file"
                      accept=".json,application/json"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                <textarea
                  rows={5}
                  value={importText}
                  onChange={(e) => {
                    setImportText(e.target.value);
                    setImportError(null);
                  }}
                  placeholder='Paste exported SSH config JSON here, or click "Choose .json file"...'
                  className="w-full rounded border border-zinc-700 bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200 outline-none focus:border-amber-500"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-zinc-400">
                      On duplicate Host IP:
                    </span>
                    <select
                      value={importPolicy}
                      onChange={(e) =>
                        setImportPolicy(e.target.value as DuplicateIpPolicy)
                      }
                      className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100"
                    >
                      <option value="merge">Merge missing fields (Recommended)</option>
                      <option value="skip">Skip duplicate IPs</option>
                      <option value="overwrite">Overwrite existing host</option>
                    </select>
                  </div>

                  {cloud.isAuthenticated && (
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-zinc-300">
                      <input
                        type="checkbox"
                        checked={importAndPush}
                        onChange={(e) => setImportAndPush(e.target.checked)}
                        className="accent-amber-500"
                      />
                      Also sync to Cloud account
                    </label>
                  )}
                </div>

                {(importError || importPreview?.error) && (
                  <div className="rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
                    {importError || importPreview?.error}
                  </div>
                )}

                {importPreview?.preview && (
                  <div className="rounded border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                    Ready to import:{" "}
                    <strong>+{importPreview.preview.stats.hostsAdded}</strong> new host(s),{" "}
                    <strong>{importPreview.preview.stats.hostsUpdated}</strong> updated,{" "}
                    <strong>{importPreview.preview.stats.hostsSkipped}</strong> skipped
                    {importPreview.preview.stats.duplicateIps.length > 0 && (
                      <div className="mt-1 font-mono text-[10px] text-amber-300/90">
                        Matched duplicate IPs:{" "}
                        {importPreview.preview.stats.duplicateIps.join(", ")}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!importPreview?.preview}
                    onClick={() => void handleConfirmImport()}
                    className="flex items-center gap-1.5 rounded bg-amber-500 px-3.5 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Import into Workspace
                  </button>
                </div>
              </div>
            </>
          ) : (
            /* CLOUD SYNC TAB */
            <div className="space-y-3">
              {!cloud.apiConfigured && (
                <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-[11px] text-amber-200">
                  <strong>Cloud Sync API URL is not configured.</strong> Set{" "}
                  <code className="rounded bg-zinc-900 px-1 py-0.5">VITE_SSH_SYNC_API_URL</code>{" "}
                  (and optional{" "}
                  <code className="rounded bg-zinc-900 px-1 py-0.5">VITE_SSH_SYNC_API_KEY</code>) in{" "}
                  <code className="rounded bg-zinc-900 px-1 py-0.5">.env</code> to connect your external backend.
                  Local offline mode and JSON Export/Import continue to work normally.
                </div>
              )}

              {cloud.loadingSession ? (
                <div className="flex items-center justify-center gap-2 py-8 text-zinc-400">
                  <RefreshCw className="h-4 w-4 animate-spin text-amber-400" />
                  Checking session via /me API...
                </div>
              ) : cloud.isAuthenticated && cloud.user ? (
                <div className="space-y-3">
                  {/* Account Status Card */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3.5">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/20 text-amber-300">
                        <User className="h-4 w-4" />
                      </div>
                      <div>
                        <div className="font-semibold text-zinc-100">
                          {cloud.user.name}
                        </div>
                        <div className="font-mono text-[11px] text-zinc-400">
                          {cloud.user.email}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        cloud.logout();
                        pushToast("info", "Signed out. Local SSH configs remain available offline.");
                      }}
                      className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-700"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Sign Out
                    </button>
                  </div>

                  {/* Cloud SWR Summary + Controls */}
                  <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-100">
                        Cloud Config Status (SWR Prefetched)
                      </span>
                      <span className="font-mono text-[11px] text-zinc-400">
                        {cloud.loadingConfig
                          ? "Loading..."
                          : cloud.cloudConfig
                            ? `${cloud.cloudConfig.workspace.hosts.length} cloud host(s)`
                            : "No cloud backup yet"}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex cursor-pointer items-center gap-2 text-[11px] text-zinc-300">
                        <input
                          type="checkbox"
                          checked={cloud.autoSync}
                          onChange={(e) => cloud.setAutoSync(e.target.checked)}
                          className="accent-amber-500"
                        />
                        Auto-push to cloud whenever SSH hosts/snippets are saved
                      </label>

                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-zinc-400">Pull policy:</span>
                        <select
                          value={cloudPolicy}
                          onChange={(e) =>
                            setCloudPolicy(e.target.value as DuplicateIpPolicy)
                          }
                          className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-100"
                        >
                          <option value="merge">Merge by Host IP</option>
                          <option value="skip">Skip duplicate IPs</option>
                          <option value="overwrite">Overwrite local</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={cloud.syncing}
                        onClick={() => void handlePullCloud()}
                        className="flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
                      >
                        <CloudDownload className="h-3.5 w-3.5" />
                        Pull &amp; Merge from Cloud
                      </button>
                      <button
                        type="button"
                        disabled={cloud.syncing}
                        onClick={() => void handlePushCloud()}
                        className="flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 font-medium text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
                      >
                        <CloudUpload className="h-3.5 w-3.5 text-amber-400" />
                        Push Local to Cloud
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                /* Signed-out Auth Forms (Login / Register / Forgot Password) */
                <form
                  onSubmit={(e) => void handleAuthSubmit(e)}
                  className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/50 p-4"
                >
                  <div className="flex items-center gap-1.5 border-b border-zinc-800 pb-2">
                    {(
                      [
                        { id: "login", label: "Login" },
                        { id: "register", label: "Register" },
                        { id: "forgot", label: "Forgot Password" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setAuthMode(m.id);
                          setAuthError(null);
                          setAuthInfo(null);
                        }}
                        className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                          authMode === m.id
                            ? "bg-amber-500/20 text-amber-300"
                            : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {authError && (
                    <div className="rounded border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-300">
                      {authError}
                    </div>
                  )}
                  {authInfo && (
                    <div className="rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-emerald-300">
                      {authInfo}
                    </div>
                  )}

                  {authMode === "register" && (
                    <div className="space-y-1">
                      <label className="font-semibold text-zinc-300">Name</label>
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Your name"
                        className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 outline-none focus:border-amber-500"
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="font-semibold text-zinc-300">Email</label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 outline-none focus:border-amber-500"
                    />
                  </div>

                  {authMode !== "forgot" && (
                    <div className="space-y-1">
                      <label className="font-semibold text-zinc-300">
                        Password{" "}
                        {authMode === "register" && (
                          <span className="font-normal text-zinc-500">(min 6 chars)</span>
                        )}
                      </label>
                      <div className="relative">
                        <input
                          type={showPw ? "text" : "password"}
                          required
                          minLength={authMode === "register" ? 6 : 1}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="••••••••"
                          className="w-full rounded border border-zinc-700 bg-zinc-950 py-2 pr-9 pl-3 text-zinc-100 outline-none focus:border-amber-500"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPw((v) => !v)}
                          className="absolute top-1/2 right-2.5 -translate-y-1/2 text-zinc-400 hover:text-zinc-200"
                        >
                          {showPw ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="submit"
                      disabled={authBusy}
                      className="rounded bg-amber-500 px-4 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
                    >
                      {authBusy
                        ? "Please wait..."
                        : authMode === "login"
                          ? "Sign In"
                          : authMode === "register"
                            ? "Create Account"
                            : "Send Reset Link"}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
