import React, { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import {
  Check,
  Code2,
  Copy,
  Eye,
  FolderOpen,
  GitBranch,
  GitCommit,
  Minus,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import { formatCommitDiffAsMarkdown } from "../../lib/gitMarkdown";
import { pathBaseName } from "../../lib/format";
import { useXplorarStore } from "../../store/useXplorarStore";
import { FolderPickerDialog } from "../dialogs/FolderPickerDialog";

export const GitExplorerView: React.FC = () => {
  const gitTabs = useXplorarStore((s) => s.gitTabs);
  const activeGitTabId = useXplorarStore((s) => s.activeGitTabId);
  const activePane = useXplorarStore((s) => s.activePane);
  const panes = useXplorarStore((s) => s.panes);
  const pushToast = useXplorarStore((s) => s.pushToast);

  const openNewGitTab = useXplorarStore((s) => s.openNewGitTab);
  const selectGitTab = useXplorarStore((s) => s.selectGitTab);
  const minimizeGitModal = useXplorarStore((s) => s.minimizeGitModal);
  const closeGitTab = useXplorarStore((s) => s.closeGitTab);
  const setGitTabPathInput = useXplorarStore((s) => s.setGitTabPathInput);
  const inspectGitTab = useXplorarStore((s) => s.inspectGitTab);
  const selectGitTabCommit = useXplorarStore((s) => s.selectGitTabCommit);
  const checkoutGitTabBranch = useXplorarStore((s) => s.checkoutGitTabBranch);
  const setGitTabViewMode = useXplorarStore((s) => s.setGitTabViewMode);

  const [showPicker, setShowPicker] = useState(false);
  const [copied, setCopied] = useState(false);

  const tab = gitTabs.find((t) => t.id === activeGitTabId) ?? gitTabs[0];

  const markdownContent = useMemo(
    () => (tab?.diffText ? formatCommitDiffAsMarkdown(tab.diffText) : ""),
    [tab?.diffText],
  );

  if (!tab) return null;

  const handleInspectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = tab.pathInput.trim();
    if (!cleaned) return;
    void inspectGitTab(tab.id, cleaned);
  };

  const handleCopy = async () => {
    const content = tab.viewMode === "preview" ? markdownContent : tab.diffText;
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      pushToast(
        "success",
        tab.viewMode === "preview" ? "Copied Markdown diff" : "Copied raw diff",
      );
      setTimeout(() => setCopied(false), 1500);
    } catch {
      pushToast("error", "Could not access system clipboard");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
      <div className="flex h-[88vh] w-[94vw] max-w-6xl flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        {/* Multi-tab strip */}
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/80 px-2 pt-1.5 text-xs">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {gitTabs.map((t) => {
              const isActive = t.id === tab.id;
              const repoName = pathBaseName(t.summary?.repo_root ?? t.targetPath);
              return (
                <div
                  key={t.id}
                  className={`group flex shrink-0 items-center gap-1.5 rounded-t border border-b-0 px-2.5 py-1 text-[11px] ${
                    isActive
                      ? "border-zinc-700 bg-zinc-900 font-semibold text-zinc-100"
                      : "border-transparent bg-zinc-900/40 text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-200"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectGitTab(t.id)}
                    className="flex items-center gap-1.5"
                    title={t.summary?.repo_root ?? t.targetPath}
                  >
                    <GitBranch className="h-3 w-3 shrink-0 text-orange-400" />
                    <span className="max-w-[140px] truncate">{repoName}</span>
                    {t.summary?.branch && (
                      <span className="rounded bg-orange-500/20 px-1 py-0.5 font-mono text-[10px] text-orange-300">
                        {t.summary.branch}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => closeGitTab(t.id)}
                    className="rounded p-0.5 text-zinc-500 hover:bg-zinc-700 hover:text-rose-400"
                    title="Close tab"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => openNewGitTab(panes[activePane].rootPath)}
              className="mb-1 ml-1 shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Open new Git Explorer tab"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mb-1 flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={minimizeGitModal}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Minimize Git tabs to bottom bar"
            >
              <Minus className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => closeGitTab(tab.id)}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
              title="Close active Git tab"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Path & Inspect bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <GitBranch className="h-4 w-4 shrink-0 text-orange-400" />
            <span className="shrink-0 font-semibold text-zinc-100">Git Explorer</span>
            {tab.summary && (
              <select
                value={tab.summary.branch}
                disabled={tab.switchingBranch || tab.loadingRepo}
                onChange={(e) => void checkoutGitTabBranch(tab.id, e.target.value)}
                className="max-w-[200px] shrink-0 rounded border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] text-amber-300 focus:border-amber-400 focus:outline-none disabled:opacity-50"
                title="Switch branch"
              >
                {!tab.summary.branches.includes(tab.summary.branch) && (
                  <option value={tab.summary.branch} className="bg-zinc-900 text-zinc-100">
                    {tab.summary.branch}
                  </option>
                )}
                {tab.summary.branches.map((branch) => (
                  <option
                    key={branch}
                    value={branch}
                    className="bg-zinc-900 text-zinc-100"
                  >
                    {branch}
                  </option>
                ))}
              </select>
            )}
          </div>

          <form
            onSubmit={handleInspectSubmit}
            className="flex min-w-0 flex-1 items-center gap-1.5 max-w-xl"
          >
            <input
              type="text"
              value={tab.pathInput}
              onChange={(e) => setGitTabPathInput(tab.id, e.target.value)}
              placeholder="Path to Git repository..."
              className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-200 focus:border-amber-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPicker(true)}
              className="flex shrink-0 items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
              title="Browse for directory"
            >
              <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
              <span>Browse</span>
            </button>
            <button
              type="submit"
              disabled={tab.loadingRepo}
              className="flex shrink-0 items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${tab.loadingRepo ? "animate-spin" : ""}`} />
              <span>Inspect</span>
            </button>
          </form>
        </div>

        {/* Body */}
        {tab.error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center text-xs">
            <p className="max-w-xl text-rose-300">
              Not a Git repository (or git unavailable): {tab.error}
            </p>
            <button
              type="button"
              onClick={() => setShowPicker(true)}
              className="flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Select Directory</span>
            </button>
          </div>
        ) : tab.loadingRepo || !tab.summary ? (
          <div className="flex flex-1 items-center justify-center gap-2 p-6 text-xs text-zinc-500">
            <RefreshCw className="h-4 w-4 animate-spin text-amber-400" />
            <span>Loading Git repository...</span>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 overflow-hidden">
            {/* Left: Status + Commits */}
            <div className="flex w-80 shrink-0 flex-col overflow-hidden border-r border-zinc-800 lg:w-96">
              {tab.summary.status.length > 0 && (
                <div className="max-h-36 overflow-y-auto border-b border-zinc-800 bg-zinc-950/60 p-2 text-xs">
                  <div className="mb-1 font-semibold text-zinc-300">
                    Working Tree ({tab.summary.status.length})
                  </div>
                  {tab.summary.status.map((st, idx) => (
                    <div key={idx} className="flex gap-2 font-mono text-[11px]">
                      <span className="w-6 text-amber-400">{st.status}</span>
                      <span className="truncate text-zinc-300">{st.path}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-2">
                <div className="mb-1.5 px-1 text-[11px] font-semibold text-zinc-400">
                  Recent Commits ({tab.summary.commits.length})
                </div>
                {tab.summary.commits.map((c) => (
                  <button
                    key={c.hash}
                    type="button"
                    onClick={() => void selectGitTabCommit(tab.id, c.hash)}
                    className={`mb-1 flex w-full flex-col gap-0.5 rounded px-2 py-1.5 text-left text-xs ${
                      tab.selectedCommit === c.hash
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

            {/* Right: Commit Preview / Raw */}
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-zinc-950">
              <div className="flex items-center justify-between border-b border-zinc-800 bg-zinc-900/60 px-3 py-1.5 text-[11px]">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setGitTabViewMode(tab.id, "preview")}
                    className={`flex items-center gap-1 rounded px-2 py-0.5 ${
                      tab.viewMode === "preview"
                        ? "bg-amber-500 font-semibold text-zinc-950"
                        : "text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    <Eye className="h-3 w-3" />
                    <span>Preview</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGitTabViewMode(tab.id, "raw")}
                    className={`flex items-center gap-1 rounded px-2 py-0.5 ${
                      tab.viewMode === "raw"
                        ? "bg-amber-500 font-semibold text-zinc-950"
                        : "text-zinc-300 hover:bg-zinc-800"
                    }`}
                  >
                    <Code2 className="h-3 w-3" />
                    <span>Raw</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  disabled={!tab.diffText}
                  className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
                >
                  {copied ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>{tab.viewMode === "preview" ? "Copy MD" : "Copy Raw"}</span>
                    </>
                  )}
                </button>
              </div>

              {tab.loadingDiff ? (
                <div className="flex flex-1 items-center justify-center gap-2 text-xs text-zinc-500">
                  <RefreshCw className="h-4 w-4 animate-spin text-amber-400" />
                  <span>Loading commit diff...</span>
                </div>
              ) : !tab.diffText ? (
                <div className="p-4 text-xs text-zinc-500">
                  Select a commit to inspect its diff.
                </div>
              ) : tab.viewMode === "preview" ? (
                <div className="markdown-preview flex-1 overflow-auto p-4 text-xs leading-6 text-zinc-200">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    rehypePlugins={[rehypeHighlight]}
                  >
                    {markdownContent}
                  </ReactMarkdown>
                </div>
              ) : (
                <pre className="flex-1 overflow-auto p-3 font-mono text-[11px] leading-5 text-zinc-200">
                  {tab.diffText}
                </pre>
              )}
            </div>
          </div>
        )}
      </div>

      {showPicker && (
        <FolderPickerDialog
          title="Select Git Repository Folder"
          initialPath={tab.pathInput.trim() || tab.targetPath}
          onSelect={(selected) => {
            void inspectGitTab(tab.id, selected);
          }}
          onClose={() => setShowPicker(false)}
        />
      )}
    </div>
  );
};
