import React, { useEffect, useState } from "react";
import { GitBranch, GitCommit, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import type { GitRepoSummary } from "../../types/vfs";

interface GitExplorerViewProps {
  initialPath: string;
  onClose: () => void;
}

export const GitExplorerView: React.FC<GitExplorerViewProps> = ({ initialPath, onClose }) => {
  const [summary, setSummary] = useState<GitRepoSummary | null>(null);
  const [selectedCommit, setSelectedCommit] = useState<string | null>(null);
  const [diffText, setDiffText] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    ipc
      .gitInspect(initialPath)
      .then((res) => {
        setSummary(res);
        if (res.commits.length > 0) {
          setSelectedCommit(res.commits[0].hash);
        }
      })
      .catch((err) => setError(String(err)));
  }, [initialPath]);

  useEffect(() => {
    if (!summary || !selectedCommit) return;
    ipc
      .gitCommitDiff(summary.repo_root, selectedCommit)
      .then(setDiffText)
      .catch((err) => setDiffText(String(err)));
  }, [summary, selectedCommit]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex h-[86vh] w-[92vw] max-w-6xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs">
          <div className="flex items-center gap-2 truncate">
            <GitBranch className="h-4 w-4 text-orange-400" />
            <span className="font-semibold text-zinc-100">Git Explorer</span>
            {summary && (
              <>
                <span className="rounded bg-orange-500/20 px-1.5 py-0.5 font-mono text-orange-300">
                  {summary.branch}
                </span>
                <span className="truncate font-mono text-zinc-400">{summary.repo_root}</span>
              </>
            )}
          </div>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        {error ? (
          <div className="p-6 text-center text-xs text-rose-300">
            Not a Git repository (or git unavailable): {error}
          </div>
        ) : !summary ? (
          <div className="p-6 text-center text-xs text-zinc-500">Loading Git repository...</div>
        ) : (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Left: Status + Commits */}
            <div className="flex w-96 shrink-0 flex-col border-r border-zinc-800 overflow-hidden">
              {summary.status.length > 0 && (
                <div className="max-h-36 overflow-y-auto border-b border-zinc-800 bg-zinc-950/60 p-2 text-xs">
                  <div className="mb-1 font-semibold text-zinc-300">
                    Working Tree ({summary.status.length})
                  </div>
                  {summary.status.map((st, idx) => (
                    <div key={idx} className="flex gap-2 font-mono text-[11px]">
                      <span className="w-6 text-amber-400">{st.status}</span>
                      <span className="truncate text-zinc-300">{st.path}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-2">
                <div className="mb-1.5 px-1 text-[11px] font-semibold text-zinc-400">
                  Recent Commits ({summary.commits.length})
                </div>
                {summary.commits.map((c) => (
                  <button
                    key={c.hash}
                    type="button"
                    onClick={() => setSelectedCommit(c.hash)}
                    className={`mb-1 flex w-full flex-col gap-0.5 rounded px-2 py-1.5 text-left text-xs ${
                      selectedCommit === c.hash
                        ? "bg-amber-500/20 text-amber-100"
                        : "text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1 font-mono text-[11px] text-orange-400">
                        <GitCommit className="h-3 w-3" />
                        {c.short_hash}
                      </span>
                      <span className="text-[10px] text-zinc-500">{c.date}</span>
                    </div>
                    <div className="truncate font-medium">{c.message}</div>
                    <div className="text-[10px] text-zinc-500">{c.author}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Right: Commit Diff */}
            <pre className="flex-1 overflow-auto bg-zinc-950 p-3 font-mono text-[11px] leading-5 text-zinc-200">
              {diffText || "Select a commit to inspect its diff."}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
