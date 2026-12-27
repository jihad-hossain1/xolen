import React, { useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import {
  formatBytesCompact,
  formatReleaseNotesPreview,
  shouldShowUpdateBanner,
  SNOOZE_DURATION_SECS,
} from "../../lib/updater";
import { downloadAndInstallUpdate } from "../../lib/updaterActions";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { useXolenStore } from "../../store/useXolenStore";

export const UpdateBanner: React.FC = () => {
  const result = useXolenStore((s) => s.updateCheckResult);
  const config = useXolenStore((s) => s.config);
  const dismissed = useXolenStore((s) => s.updateBannerDismissed);
  const downloading = useXolenStore((s) => s.updateDownloading);
  const installing = useXolenStore((s) => s.updateInstalling);
  const progress = useXolenStore((s) => s.updateProgress);
  const downloadedPath = useXolenStore((s) => s.updateDownloadedPath);
  const updateUpdaterConfig = useXolenStore((s) => s.updateUpdaterConfig);
  const setUpdateState = useXolenStore((s) => s.setUpdateState);
  const platformName = useXolenStore((s) => s.platform.platform);

  const [showNotes, setShowNotes] = useState(false);

  const nowSecs = Math.floor(Date.now() / 1000);
  if (!shouldShowUpdateBanner(result, config, dismissed, nowSecs) || !result) {
    return null;
  }

  const pct =
    progress && progress.total_bytes > 0
      ? Math.min(100, Math.round((progress.downloaded_bytes / progress.total_bytes) * 100))
      : 0;

  const openReleasePage = () => {
    if (isTauriRuntime() && platformName !== "android" && platformName !== "ios") {
      void ipc.openSystem(result.release_url).catch(() => {
        window.open(result.release_url, "_blank", "noopener,noreferrer");
      });
      return;
    }
    window.open(result.release_url, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="border-b border-amber-500/35 bg-zinc-900/95 px-3 py-1.5 text-xs text-zinc-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="truncate font-medium">
            Update available:{" "}
            <span className="font-mono font-semibold text-amber-400">
              v{result.latest_version}
            </span>
            <span className="ml-1.5 text-[11px] text-zinc-400">
              (current v{result.current_version})
            </span>
          </span>
          {result.asset?.size ? (
            <span className="hidden rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 sm:inline">
              {formatBytesCompact(result.asset.size)}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => setShowNotes((v) => !v)}
            className="flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800"
          >
            {showNotes ? (
              <>
                Hide notes <ChevronUp className="h-3 w-3" />
              </>
            ) : (
              <>
                Notes <ChevronDown className="h-3 w-3" />
              </>
            )}
          </button>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {downloading ? (
            <div className="flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-amber-500 transition-all"
                  style={{ width: `${progress && progress.total_bytes > 0 ? pct : 35}%` }}
                />
              </div>
              <span className="font-mono text-[10px] text-zinc-300">
                {progress && progress.total_bytes > 0
                  ? `${pct}%`
                  : formatBytesCompact(progress?.downloaded_bytes ?? 0)}
              </span>
            </div>
          ) : (
            <button
              type="button"
              disabled={installing}
              onClick={() => void downloadAndInstallUpdate(result)}
              className="flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-60"
            >
              {installing ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Download className="h-3 w-3" />
              )}
              {installing
                ? "Installing…"
                : downloadedPath
                  ? "Install Now"
                  : result.asset
                    ? "Update Now"
                    : "Download"}
            </button>
          )}

          <button
            type="button"
            onClick={openReleasePage}
            title="Open release page in browser"
            className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-1 text-zinc-300 hover:bg-zinc-700"
          >
            <ExternalLink className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => {
              void updateUpdaterConfig({
                update_snoozed_until_secs: Math.floor(Date.now() / 1000) + SNOOZE_DURATION_SECS,
              });
              setUpdateState({ updateBannerDismissed: true });
            }}
            className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
          >
            Later
          </button>

          <button
            type="button"
            onClick={() => {
              void updateUpdaterConfig({
                update_skipped_version: result.latest_version,
              });
              setUpdateState({ updateBannerDismissed: true });
            }}
            className="rounded px-1.5 py-1 text-[11px] text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
          >
            Skip
          </button>

          <button
            type="button"
            onClick={() => setUpdateState({ updateBannerDismissed: true })}
            title="Dismiss for this session"
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {showNotes && (
        <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap rounded border border-zinc-800 bg-zinc-950/70 p-2 font-mono text-[11px] leading-relaxed text-zinc-300">
          {formatReleaseNotesPreview(result.notes)}
        </pre>
      )}
    </div>
  );
};
