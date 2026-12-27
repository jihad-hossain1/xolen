import React, { useState } from "react";
import { Search, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes, parentPath } from "../../lib/format";
import { useXolenStore } from "../../store/useXolenStore";
import { EntryIcon } from "../common/EntryIcon";
import type { SearchHit } from "../../types/vfs";

interface SearchDialogProps {
  onClose: () => void;
  onBackToFiles: () => void;
}

export const SearchDialog: React.FC<SearchDialogProps> = ({
  onClose,
  onBackToFiles,
}) => {
  const activePane = useXolenStore((s) => s.activePane);
  const rootPath = useXolenStore((s) => s.panes[s.activePane].rootPath);
  const navigateRoot = useXolenStore((s) => s.navigateRoot);
  const setFocused = useXolenStore((s) => s.setFocused);

  const [namePattern, setNamePattern] = useState("");
  const [contentQuery, setContentQuery] = useState("");
  const [useRegex, setUseRegex] = useState(false);
  const [includeHidden, setIncludeHidden] = useState(false);
  const [searchInArchives, setSearchInArchives] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [error, setError] = useState<string | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await ipc.search({
        root_path: rootPath,
        name_pattern: namePattern.trim(),
        use_regex: useRegex,
        case_sensitive: false,
        content_query: contentQuery.trim() || null,
        min_size: null,
        max_size: null,
        include_hidden: includeHidden,
        search_in_archives: searchInArchives,
        max_results: 500,
      });
      setHits(res);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  const jumpToHit = async (hit: SearchHit) => {
    const targetDir =
      hit.entry.kind === "directory" ? hit.entry.path : parentPath(hit.entry.path);
    await navigateRoot(activePane, targetDir);
    setFocused(activePane, hit.entry.path);
    onBackToFiles();
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-900">
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-zinc-100">
            Search in <span className="font-mono text-amber-400">{rootPath}</span>
          </h2>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSearch} className="space-y-3 border-b border-zinc-800 p-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-zinc-400">Filename pattern (glob or regex)</span>
              <input
                autoFocus
                type="text"
                placeholder="*.rs or report"
                value={namePattern}
                onChange={(e) => setNamePattern(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
              />
            </label>
            <label className="space-y-1">
              <span className="text-zinc-400">Containing text (optional)</span>
              <input
                type="text"
                placeholder="Search inside text files..."
                value={contentQuery}
                onChange={(e) => setContentQuery(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
              />
            </label>
          </div>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-1.5 text-zinc-300">
                <input
                  type="checkbox"
                  checked={useRegex}
                  onChange={(e) => setUseRegex(e.target.checked)}
                  className="accent-amber-500"
                />
                Use Regex
              </label>
              <label className="flex items-center gap-1.5 text-zinc-300">
                <input
                  type="checkbox"
                  checked={includeHidden}
                  onChange={(e) => setIncludeHidden(e.target.checked)}
                  className="accent-amber-500"
                />
                Include hidden files
              </label>
              <label className="flex items-center gap-1.5 text-zinc-300">
                <input
                  type="checkbox"
                  checked={searchInArchives}
                  onChange={(e) => setSearchInArchives(e.target.checked)}
                  className="accent-amber-500"
                />
                Search inside archives
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex items-center gap-1.5 rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
            >
              <Search className="h-3.5 w-3.5" />
              {loading ? "Searching..." : "Search"}
            </button>
          </div>
        </form>

        {error && <div className="bg-rose-500/15 px-4 py-2 text-xs text-rose-300">{error}</div>}

        <div className="flex-1 overflow-y-auto p-2">
          <div className="mb-1 px-2 text-[11px] text-zinc-500">{hits.length} result(s)</div>
          {hits.map((hit) => (
            <button
              key={hit.entry.path}
              type="button"
              onClick={() => void jumpToHit(hit)}
              className="flex w-full flex-col gap-0.5 rounded px-2.5 py-1.5 text-left text-xs hover:bg-zinc-800"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 truncate">
                  <EntryIcon
                    isDir={hit.entry.kind === "directory"}
                    isArchive={hit.entry.kind === "archive"}
                    isSymlink={hit.entry.is_symlink}
                    name={hit.entry.name}
                    extension={hit.entry.extension}
                    className="h-3.5 w-3.5"
                  />
                  <span className="font-medium text-zinc-100">{hit.entry.name}</span>
                  <span className="truncate font-mono text-[11px] text-zinc-500">
                    {hit.entry.path}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                  {hit.entry.kind === "directory" ? "" : formatBytes(hit.entry.size)}
                </span>
              </div>
              {hit.matched_line && (
                <div className="truncate pl-6 font-mono text-[11px] text-emerald-400/90">
                  {hit.matched_line}
                </div>
              )}
            </button>
          ))}
        </div>
    </div>
  );
};
