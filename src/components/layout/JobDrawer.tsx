import React, { useState } from "react";
import { Activity, CheckCircle2, ChevronDown, ChevronUp, X, XCircle } from "lucide-react";
import { useXplorarStore } from "../../store/useXplorarStore";
import { formatBytes } from "../../lib/format";

export const JobDrawer: React.FC = () => {
  const jobsMap = useXplorarStore((s) => s.jobs);
  const cancelJob = useXplorarStore((s) => s.cancelJob);
  const clearFinishedJobs = useXplorarStore((s) => s.clearFinishedJobs);
  const activePane = useXplorarStore((s) => s.activePane);
  const pane = useXplorarStore((s) => s.panes[activePane]);

  const [expanded, setExpanded] = useState(false);

  const jobs = Object.values(jobsMap);
  const running = jobs.filter((j) => j.status === "running");

  return (
    <footer className="border-t border-zinc-800 bg-zinc-900 text-xs text-zinc-400">
      {expanded && jobs.length > 0 && (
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
                    <div className="flex items-center gap-2 shrink-0">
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

      <div className="flex items-center justify-between px-3 py-1">
        <div className="flex items-center gap-3 truncate">
          <span>
            Selected: <strong className="text-zinc-200">{pane.selectedPaths.length}</strong>
          </span>
          <span className="truncate text-zinc-500">
            {pane.focusedPath ?? pane.rootPath}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1.5 rounded px-2 py-0.5 hover:bg-zinc-800"
        >
          <Activity
            className={`h-3.5 w-3.5 ${running.length > 0 ? "animate-pulse text-amber-400" : "text-zinc-500"}`}
          />
          <span>
            {running.length > 0
              ? `${running.length} running`
              : `${jobs.length} job${jobs.length === 1 ? "" : "s"}`}
          </span>
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
        </button>
      </div>
    </footer>
  );
};
