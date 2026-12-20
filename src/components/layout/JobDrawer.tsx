import React, { useState } from "react";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GitBranch,
  HardDrive,
  X,
  XCircle,
} from "lucide-react";
import { useXplorarStore } from "../../store/useXplorarStore";
import { formatBytes, pathBaseName } from "../../lib/format";

export const JobDrawer: React.FC = () => {
  const jobsMap = useXplorarStore((s) => s.jobs);
  const cancelJob = useXplorarStore((s) => s.cancelJob);
  const clearFinishedJobs = useXplorarStore((s) => s.clearFinishedJobs);
  const activePane = useXplorarStore((s) => s.activePane);
  const pane = useXplorarStore((s) => s.panes[activePane]);

  const diskMap = useXplorarStore((s) => s.diskMap);
  const restoreDiskMap = useXplorarStore((s) => s.restoreDiskMap);
  const closeDiskMap = useXplorarStore((s) => s.closeDiskMap);

  const gitTabs = useXplorarStore((s) => s.gitTabs);
  const activeGitTabId = useXplorarStore((s) => s.activeGitTabId);
  const selectGitTab = useXplorarStore((s) => s.selectGitTab);
  const closeGitTab = useXplorarStore((s) => s.closeGitTab);

  const [expanded, setExpanded] = useState(false);

  const jobs = Object.values(jobsMap);
  const hasMinimizedDiskMap = diskMap.isOpen && diskMap.isMinimized;
  const minimizedGitTabs = activeGitTabId === null ? gitTabs : [];
  const runningCount =
    jobs.filter((j) => j.status === "running").length +
    (hasMinimizedDiskMap && diskMap.loading ? 1 : 0) +
    minimizedGitTabs.filter((t) => t.loadingRepo).length;
  const totalJobsCount = jobs.length + (hasMinimizedDiskMap ? 1 : 0) + minimizedGitTabs.length;
  const diskMapLabel = diskMap.scanPath ? pathBaseName(diskMap.scanPath) : "Disk";

  return (
    <footer className="border-t border-zinc-800 bg-zinc-900 text-xs text-zinc-400">
      {expanded && totalJobsCount > 0 && (
        <div className="max-h-44 overflow-y-auto border-b border-zinc-800 bg-zinc-950/95 px-3 py-2">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="font-semibold text-zinc-200">Background Jobs</span>
            <button
              type="button"
              onClick={() => void clearFinishedJobs()}
              className="text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              Clear finished
            </button>
          </div>
          <div className="space-y-1.5">
            {hasMinimizedDiskMap && (
              <div className="rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 truncate">
                    {diskMap.loading && (
                      <Activity className="h-3.5 w-3.5 animate-pulse text-amber-400" />
                    )}
                    {!diskMap.loading && !diskMap.error && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                    {!diskMap.loading && diskMap.error && (
                      <XCircle className="h-3.5 w-3.5 text-rose-400" />
                    )}
                    <span className="font-medium uppercase text-zinc-200">DISK MAP</span>
                    <span className="truncate text-zinc-400" title={diskMap.scanPath ?? ""}>
                      {diskMap.scanPath}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[11px] text-zinc-300">
                      {diskMap.loading
                        ? "Scanning..."
                        : diskMap.error
                          ? "Failed"
                          : diskMap.rootNode
                            ? formatBytes(diskMap.rootNode.size)
                            : "Done"}
                    </span>
                    <button
                      type="button"
                      onClick={restoreDiskMap}
                      className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={closeDiskMap}
                      className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                      title="Dismiss Disk Map"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {diskMap.loading && (
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-zinc-800">
                    <div className="h-full w-2/3 animate-pulse bg-amber-400" />
                  </div>
                )}
                {diskMap.error && (
                  <p className="mt-1 text-[11px] text-rose-400">{diskMap.error}</p>
                )}
              </div>
            )}

            {minimizedGitTabs.map((t) => {
              const repoName = pathBaseName(t.summary?.repo_root ?? t.targetPath);
              return (
                <div
                  key={t.id}
                  className="rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 truncate">
                      <GitBranch className="h-3.5 w-3.5 shrink-0 text-orange-400" />
                      <span className="font-medium uppercase text-zinc-200">GIT</span>
                      <span className="truncate text-zinc-300">{repoName}</span>
                      {t.summary?.branch && (
                        <span className="rounded bg-orange-500/20 px-1 py-0.5 font-mono text-[10px] text-orange-300">
                          {t.summary.branch}
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => selectGitTab(t.id)}
                        className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
                      >
                        Open
                      </button>
                      <button
                        type="button"
                        onClick={() => closeGitTab(t.id)}
                        className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                        title="Close Git tab"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}

            {jobs.map((job) => {
              const pct =
                job.bytes_total > 0
                  ? Math.min(100, Math.round((job.bytes_done / job.bytes_total) * 100))
                  : job.status === "completed"
                    ? 100
                    : 0;
              return (
                <div
                  key={job.id}
                  className="rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 truncate">
                      {job.status === "running" && (
                        <Activity className="h-3.5 w-3.5 animate-pulse text-amber-400" />
                      )}
                      {job.status === "completed" && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      )}
                      {(job.status === "failed" || job.status === "cancelled") && (
                        <XCircle className="h-3.5 w-3.5 text-rose-400" />
                      )}
                      <span className="font-medium uppercase text-zinc-200">{job.kind}</span>
                      <span className="truncate text-zinc-400">{job.current_item}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span>
                        {job.items_done}/{job.items_total} ({formatBytes(job.bytes_done)} /{" "}
                        {formatBytes(job.bytes_total)})
                      </span>
                      {job.status === "running" && (
                        <button
                          type="button"
                          onClick={() => void cancelJob(job.id)}
                          className="rounded p-0.5 text-rose-400 hover:bg-zinc-800"
                          title="Cancel job"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-zinc-800">
                    <div
                      className={`h-full transition-all ${
                        job.status === "failed"
                          ? "bg-rose-500"
                          : job.status === "completed"
                            ? "bg-emerald-500"
                            : "bg-amber-400"
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  {job.error && <p className="mt-1 text-[11px] text-rose-400">{job.error}</p>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 px-3 py-1">
        <div className="flex min-w-0 items-center gap-3 truncate">
          <span>
            Selected: <strong className="text-zinc-200">{pane.selectedPaths.length}</strong>
          </span>
          <span className="truncate text-zinc-500">
            {pane.focusedPath ?? pane.rootPath}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {minimizedGitTabs.map((t) => {
            const repoName = pathBaseName(t.summary?.repo_root ?? t.targetPath);
            return (
              <div
                key={t.id}
                className="flex shrink-0 items-center overflow-hidden rounded border border-zinc-700 bg-zinc-800/80 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => selectGitTab(t.id)}
                  className="flex items-center gap-1.5 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
                  title={`Restore Git Explorer (${t.summary?.repo_root ?? t.targetPath})`}
                >
                  <GitBranch
                    className={`h-3 w-3 shrink-0 ${
                      t.loadingRepo
                        ? "animate-pulse text-amber-400"
                        : t.error
                          ? "text-rose-400"
                          : "text-orange-400"
                    }`}
                  />
                  <span className="max-w-[160px] truncate">
                    Git: {repoName}
                    {t.summary?.branch ? ` · ${t.summary.branch}` : ""}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => closeGitTab(t.id)}
                  className="border-l border-zinc-700 px-1 py-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-rose-400"
                  title="Close Git tab"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}

          {hasMinimizedDiskMap && (
            <div className="flex items-center overflow-hidden rounded border border-zinc-700 bg-zinc-800/80 text-[11px]">
              <button
                type="button"
                onClick={restoreDiskMap}
                className="flex items-center gap-1.5 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
                title={`Restore Disk Map (${diskMap.scanPath ?? ""})`}
              >
                {diskMap.loading ? (
                  <HardDrive className="h-3 w-3 animate-pulse text-amber-400" />
                ) : diskMap.error ? (
                  <XCircle className="h-3 w-3 text-rose-400" />
                ) : (
                  <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                )}
                <span className="max-w-[180px] truncate">
                  {diskMap.loading
                    ? `Scanning ${diskMapLabel}...`
                    : diskMap.error
                      ? `Disk scan failed: ${diskMapLabel}`
                      : `Disk Map: ${diskMapLabel}${diskMap.rootNode ? ` (${formatBytes(diskMap.rootNode.size)})` : ""}`}
                </span>
              </button>
              <button
                type="button"
                onClick={closeDiskMap}
                className="border-l border-zinc-700 px-1 py-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-rose-400"
                title="Dismiss minimized Disk Map"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex items-center gap-1.5 rounded px-2 py-0.5 hover:bg-zinc-800"
          >
            <Activity
              className={`h-3.5 w-3.5 ${runningCount > 0 ? "animate-pulse text-amber-400" : "text-zinc-500"}`}
            />
            <span>
              {runningCount > 0
                ? `${runningCount} running`
                : `${totalJobsCount} job${totalJobsCount === 1 ? "" : "s"}`}
            </span>
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5" />
            ) : (
              <ChevronUp className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
    </footer>
  );
};
