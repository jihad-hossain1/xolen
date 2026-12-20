import React, { useState } from "react";
import {
  Activity,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GitBranch,
  HardDrive,
  Terminal,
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

  const diskMapTabs = useXplorarStore((s) => s.diskMapTabs);
  const activeDiskMapId = useXplorarStore((s) => s.activeDiskMapId);
  const selectDiskMapTab = useXplorarStore((s) => s.selectDiskMapTab);
  const closeDiskMapTab = useXplorarStore((s) => s.closeDiskMapTab);

  const gitTabs = useXplorarStore((s) => s.gitTabs);
  const activeGitTabId = useXplorarStore((s) => s.activeGitTabId);
  const selectGitTab = useXplorarStore((s) => s.selectGitTab);
  const closeGitTab = useXplorarStore((s) => s.closeGitTab);

  const sshWorkspaces = useXplorarStore((s) => s.sshWorkspaces);
  const activeSshWorkspaceId = useXplorarStore((s) => s.activeSshWorkspaceId);
  const focusSshWorkspace = useXplorarStore((s) => s.focusSshWorkspace);
  const closeSshWorkspace = useXplorarStore((s) => s.closeSshWorkspace);

  const archiveQueue = useXplorarStore((s) => s.archiveQueue);
  const dismissArchiveJob = useXplorarStore((s) => s.dismissArchiveJob);

  const archiveViewerTabs = useXplorarStore((s) => s.archiveViewerTabs);
  const activeArchiveTabId = useXplorarStore((s) => s.activeArchiveTabId);
  const selectArchiveTab = useXplorarStore((s) => s.selectArchiveTab);
  const closeArchiveTab = useXplorarStore((s) => s.closeArchiveTab);

  const [expanded, setExpanded] = useState(false);

  const jobs = Object.values(jobsMap);
  const minimizedDiskMaps = activeDiskMapId === null ? diskMapTabs : [];
  const minimizedArchiveTabs = activeArchiveTabId === null ? archiveViewerTabs : [];
  const minimizedGitTabs = activeGitTabId === null ? gitTabs : [];
  const minimizedSshWorkspaces =
    activeSshWorkspaceId === null ? sshWorkspaces : [];
  const activeArchiveJob = archiveQueue.find((j) => j.status === "running");
  const queuedArchiveCount = archiveQueue.filter((j) => j.status === "queued").length;
  const runningCount =
    jobs.filter((j) => j.status === "running").length +
    minimizedDiskMaps.filter((d) => d.loading).length +
    minimizedGitTabs.filter((t) => t.loadingRepo).length +
    (activeArchiveJob ? 1 : 0);
  const totalJobsCount =
    jobs.length +
    minimizedDiskMaps.length +
    minimizedArchiveTabs.length +
    minimizedGitTabs.length +
    minimizedSshWorkspaces.length +
    archiveQueue.length;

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
            {minimizedArchiveTabs.map((t) => (
              <div
                key={t.id}
                className="rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 truncate">
                    <Archive className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span className="font-medium uppercase text-zinc-200">ARCHIVE</span>
                    <span className="truncate text-zinc-300" title={t.archivePath}>
                      {pathBaseName(t.archivePath)}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => selectArchiveTab(t.id)}
                      className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => closeArchiveTab(t.id)}
                      className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                      title="Close Archive Extractor"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}

            {minimizedDiskMaps.map((dm) => (
              <div
                key={dm.id}
                className="rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 truncate">
                    {dm.loading && (
                      <Activity className="h-3.5 w-3.5 animate-pulse text-amber-400" />
                    )}
                    {!dm.loading && !dm.error && dm.rootNode && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                    {!dm.loading && !dm.error && !dm.rootNode && (
                      <HardDrive className="h-3.5 w-3.5 text-zinc-400" />
                    )}
                    {!dm.loading && dm.error && (
                      <XCircle className="h-3.5 w-3.5 text-rose-400" />
                    )}
                    <span className="font-medium uppercase text-zinc-200">DISK MAP</span>
                    <span className="truncate text-zinc-400" title={dm.scanPath}>
                      {dm.scanPath}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[11px] text-zinc-300">
                      {dm.loading
                        ? "Scanning..."
                        : dm.error
                          ? "Failed"
                          : dm.rootNode
                            ? formatBytes(dm.rootNode.size)
                            : "Ready"}
                    </span>
                    <button
                      type="button"
                      onClick={() => selectDiskMapTab(dm.id)}
                      className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => closeDiskMapTab(dm.id)}
                      className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                      title="Close Disk Map"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {dm.loading && (
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-zinc-800">
                    <div className="h-full w-2/3 animate-pulse bg-amber-400" />
                  </div>
                )}
                {dm.error && (
                  <p className="mt-1 text-[11px] text-rose-400">{dm.error}</p>
                )}
              </div>
            ))}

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

            {archiveQueue.map((aj) => (
              <div
                key={aj.id}
                className="rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 truncate">
                    {aj.status === "running" && (
                      <Activity className="h-3.5 w-3.5 animate-pulse text-amber-400" />
                    )}
                    {aj.status === "queued" && (
                      <Archive className="h-3.5 w-3.5 text-zinc-400" />
                    )}
                    {aj.status === "completed" && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    )}
                    {aj.status === "failed" && (
                      <XCircle className="h-3.5 w-3.5 text-rose-400" />
                    )}
                    <span className="font-medium uppercase text-zinc-200">
                      {aj.options.format}
                    </span>
                    <span className="truncate text-zinc-300" title={aj.outputPath}>
                      {aj.archiveName}
                    </span>
                    <span className="rounded bg-zinc-800 px-1 py-0.5 text-[10px] text-zinc-400">
                      {aj.options.compression_level}
                    </span>
                    {aj.options.password && (
                      <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[10px] text-amber-300">
                        Encrypted
                      </span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-[11px] text-zinc-400">
                    <span>
                      {aj.status === "queued"
                        ? "Queued"
                        : aj.status === "running"
                          ? "Compressing..."
                          : aj.status === "completed"
                            ? `Done (${aj.fileCount ?? aj.sources.length} items)`
                            : "Failed"}
                    </span>
                    {aj.status !== "running" && (
                      <button
                        type="button"
                        onClick={() => dismissArchiveJob(aj.id)}
                        className="rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                        title={aj.status === "queued" ? "Remove from queue" : "Dismiss"}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                {aj.status === "running" && (
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-zinc-800">
                    <div className="h-full w-2/3 animate-pulse bg-amber-400" />
                  </div>
                )}
                {aj.error && <p className="mt-1 text-[11px] text-rose-400">{aj.error}</p>}
              </div>
            ))}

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
          {minimizedArchiveTabs.map((t) => (
            <div
              key={t.id}
              className="flex shrink-0 items-center overflow-hidden rounded border border-zinc-700 bg-zinc-800/80 text-[11px]"
            >
              <button
                type="button"
                onClick={() => selectArchiveTab(t.id)}
                className="flex items-center gap-1.5 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
                title={`Restore ${t.archivePath}`}
              >
                <Archive className="h-3 w-3 shrink-0 text-amber-400" />
                <span className="max-w-[160px] truncate">
                  {pathBaseName(t.archivePath)}
                </span>
              </button>
              <button
                type="button"
                onClick={() => closeArchiveTab(t.id)}
                className="border-l border-zinc-700 px-1 py-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-rose-400"
                title="Close Archive Extractor"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}

          {(activeArchiveJob || queuedArchiveCount > 0) && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="flex shrink-0 items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-200 hover:bg-amber-500/20"
              title="Open background compression queue"
            >
              <Archive className="h-3 w-3 animate-pulse text-amber-400" />
              <span className="max-w-[200px] truncate">
                {activeArchiveJob
                  ? `Compressing ${activeArchiveJob.archiveName}...`
                  : `${queuedArchiveCount} queued`}
                {activeArchiveJob && queuedArchiveCount > 0
                  ? ` (+${queuedArchiveCount} queued)`
                  : ""}
              </span>
            </button>
          )}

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

          {minimizedSshWorkspaces.map((ws) => (
            <div
              key={ws.id}
              className="flex shrink-0 items-center overflow-hidden rounded border border-zinc-700 bg-zinc-800/80 text-[11px]"
            >
              <button
                type="button"
                onClick={() => focusSshWorkspace(ws.id)}
                className="flex items-center gap-1.5 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
                title={`Restore ${ws.title}`}
              >
                <Terminal className="h-3 w-3 shrink-0 text-emerald-400" />
                <span className="max-w-[160px] truncate">
                  {ws.title}
                  {ws.sessionCount > 0 ? ` (${ws.sessionCount})` : ""}
                </span>
              </button>
              <button
                type="button"
                onClick={() => closeSshWorkspace(ws.id)}
                className="border-l border-zinc-700 px-1 py-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-rose-400"
                title={`Close ${ws.title}`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}

          {minimizedDiskMaps.map((dm) => {
            const label = pathBaseName(dm.scanPath);
            return (
              <div
                key={dm.id}
                className="flex shrink-0 items-center overflow-hidden rounded border border-zinc-700 bg-zinc-800/80 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => selectDiskMapTab(dm.id)}
                  className="flex items-center gap-1.5 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700"
                  title={`Restore Disk Map (${dm.scanPath})`}
                >
                  {dm.loading ? (
                    <HardDrive className="h-3 w-3 animate-pulse text-amber-400" />
                  ) : dm.error ? (
                    <XCircle className="h-3 w-3 text-rose-400" />
                  ) : dm.rootNode ? (
                    <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <HardDrive className="h-3 w-3 text-zinc-400" />
                  )}
                  <span className="max-w-[180px] truncate">
                    {dm.loading
                      ? `Scanning ${label}...`
                      : dm.error
                        ? `Disk scan failed: ${label}`
                        : dm.rootNode
                          ? `Disk Map: ${label} (${formatBytes(dm.rootNode.size)})`
                          : `Disk Map: ${label}`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => closeDiskMapTab(dm.id)}
                  className="border-l border-zinc-700 px-1 py-0.5 text-zinc-400 hover:bg-zinc-700 hover:text-rose-400"
                  title="Close Disk Map"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}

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
