import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownUp,
  Bookmark,
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  ExternalLink,
  FolderInput,
  FolderOpen,
  History,
  Loader2,
  MoveRight,
  Pencil,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import { formatBytes, parentPath } from "../../lib/format";
import {
  DEFAULT_EXCLUDE_PRESET,
  EXTENSION_CATEGORIES,
  computeDuplicateSavings,
  datePresetToBounds,
  filterAndSortHits,
  highlightSnippetParts,
  parseCsvList,
  sizeToBytes,
  upsertSearchHistory,
  upsertSearchPreset,
  type DatePreset,
  type SearchSortDir,
  type SearchSortField,
  type SizeUnit,
} from "../../lib/searchHelpers";
import { useXolenStore } from "../../store/useXolenStore";
import { EntryIcon } from "../common/EntryIcon";
import { BatchRenameDialog } from "./BatchRenameDialog";
import { FolderPickerDialog } from "./FolderPickerDialog";
import type {
  EntryTypeFilter,
  SearchFilterPreset,
  SearchHit,
  SearchHistoryEntry,
  SearchMode,
} from "../../types/vfs";

interface SearchDialogProps {
  onClose: () => void;
  onBackToFiles: () => void;
}

const BOTH_PANES_SENTINEL = "__BOTH_PANES__";

export const SearchDialog: React.FC<SearchDialogProps> = ({ onClose, onBackToFiles }) => {
  const activePane = useXolenStore((s) => s.activePane);
  const otherPane = activePane === "left" ? "right" : "left";
  const panes = useXolenStore((s) => s.panes);
  const homeDir = useXolenStore((s) => s.homeDir);
  const drives = useXolenStore((s) => s.drives);
  const favorites = useXolenStore((s) => s.config.favorites);
  const searchHistory = useXolenStore((s) => s.config.search_history) ?? [];
  const searchPresets = useXolenStore((s) => s.config.search_presets) ?? [];
  const updateSearchConfig = useXolenStore((s) => s.updateSearchConfig);
  const navigateRoot = useXolenStore((s) => s.navigateRoot);
  const setFocused = useXolenStore((s) => s.setFocused);
  const openItem = useXolenStore((s) => s.openItem);
  const copyPathsText = useXolenStore((s) => s.copyPathsText);
  const transferToOtherPane = useXolenStore((s) => s.transferToOtherPane);
  const deleteSelected = useXolenStore((s) => s.deleteSelected);
  const pushToast = useXolenStore((s) => s.pushToast);

  const activeRoot = panes[activePane].rootPath;
  const otherRoot = panes[otherPane].rootPath;

  const [mode, setMode] = useState<SearchMode>("files");
  const [rootInput, setRootInput] = useState(activeRoot);
  const [useBothPanes, setUseBothPanes] = useState(false);
  const [showPicker, setShowPicker] = useState(false);

  const [namePattern, setNamePattern] = useState("");
  const [contentQuery, setContentQuery] = useState("");
  const [useRegex, setUseRegex] = useState(false);
  const [contentRegex, setContentRegex] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [includeHidden, setIncludeHidden] = useState(false);
  const [searchInArchives, setSearchInArchives] = useState(false);

  // Collapsible advanced filters (default folded)
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [entryType, setEntryType] = useState<EntryTypeFilter>("all");
  const [extensionsInput, setExtensionsInput] = useState("");
  const [minSizeVal, setMinSizeVal] = useState("");
  const [minSizeUnit, setMinSizeUnit] = useState<SizeUnit>("KB");
  const [maxSizeVal, setMaxSizeVal] = useState("");
  const [maxSizeUnit, setMaxSizeUnit] = useState<SizeUnit>("MB");
  const [datePreset, setDatePreset] = useState<DatePreset>("any");
  const [customDateFrom, setCustomDateFrom] = useState("");
  const [customDateTo, setCustomDateTo] = useState("");
  const [excludeInput, setExcludeInput] = useState("");
  const [maxDepthInput, setMaxDepthInput] = useState("");
  const [maxResultsInput, setMaxResultsInput] = useState("1000");

  // History & Presets menu
  const [showSavedMenu, setShowSavedMenu] = useState(false);
  const [newPresetName, setNewPresetName] = useState("");
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editingPresetName, setEditingPresetName] = useState("");
  const savedMenuRef = useRef<HTMLDivElement | null>(null);

  // Execution & streaming progress
  const activeSearchIdRef = useRef<string | null>(null);
  const searchGenRef = useRef<number>(0);
  const [loading, setLoading] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [scannedCount, setScannedCount] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [wasCancelled, setWasCancelled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Results toolbar & selection
  const [quickFilter, setQuickFilter] = useState("");
  const [sortField, setSortField] = useState<SearchSortField>("name");
  const [sortDir, setSortDir] = useState<SearchSortDir>("asc");
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [batchRenamePaths, setBatchRenamePaths] = useState<string[] | null>(null);

  useEffect(() => {
    if (!showSavedMenu) return;
    const onDown = (e: MouseEvent) => {
      if (savedMenuRef.current && !savedMenuRef.current.contains(e.target as Node)) {
        setShowSavedMenu(false);
        setEditingPresetId(null);
      }
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [showSavedMenu]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | null = null;
    ipc
      .onSearchProgress((evt) => {
        if (disposed || !activeSearchIdRef.current || evt.search_id !== activeSearchIdRef.current) {
          return;
        }
        setScannedCount(evt.scanned);
        setElapsedMs(evt.elapsed_ms);
        setTruncated(evt.truncated);
        setWasCancelled(evt.cancelled);
        if (evt.hits.length > 0) {
          setHits((prev) => {
            const seen = new Set(prev.map((h) => h.entry.uri || h.entry.path));
            const next = prev.slice();
            for (const h of evt.hits) {
              const key = h.entry.uri || h.entry.path;
              if (!seen.has(key)) {
                seen.add(key);
                next.push(h);
              }
            }
            return next;
          });
        }
        if (evt.done) {
          setLoading(false);
          activeSearchIdRef.current = null;
        }
      })
      .then((fn) => {
        if (disposed) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  const scopeOptions = useMemo(() => {
    const items: Array<{ label: string; value: string }> = [
      { label: `Active Pane — ${activeRoot}`, value: activeRoot },
    ];
    if (otherRoot && otherRoot !== activeRoot) {
      items.push({ label: `Other Pane — ${otherRoot}`, value: otherRoot });
      items.push({ label: "Both Panes (left + right)", value: BOTH_PANES_SENTINEL });
    }
    if (homeDir && homeDir !== activeRoot && homeDir !== otherRoot) {
      items.push({ label: `Home — ${homeDir}`, value: homeDir });
    }
    for (const d of drives) {
      items.push({ label: `Drive: ${d.label} — ${d.mount_point}`, value: d.mount_point });
    }
    for (const f of favorites ?? []) {
      items.push({ label: `Favorite: ${f.label} — ${f.path}`, value: f.path });
    }
    return items;
  }, [activeRoot, otherRoot, homeDir, drives, favorites]);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (entryType !== "all") n++;
    if (extensionsInput.trim()) n++;
    if (minSizeVal.trim() || maxSizeVal.trim()) n++;
    if (datePreset !== "any") n++;
    if (excludeInput.trim()) n++;
    if (maxDepthInput.trim()) n++;
    return n;
  }, [entryType, extensionsInput, minSizeVal, maxSizeVal, datePreset, excludeInput, maxDepthInput]);

  const visibleHits = useMemo(
    () => filterAndSortHits(hits, quickFilter, sortField, sortDir),
    [hits, quickFilter, sortField, sortDir],
  );

  const duplicateStats = useMemo(
    () => (mode === "duplicates" ? computeDuplicateSavings(hits) : null),
    [mode, hits],
  );

  const allVisibleSelected =
    visibleHits.length > 0 && visibleHits.every((h) => selectedPaths.has(h.entry.path));
  const someVisibleSelected =
    visibleHits.some((h) => selectedPaths.has(h.entry.path)) && !allVisibleSelected;

  const handleStop = () => {
    const sid = activeSearchIdRef.current;
    if (!sid) return;
    void ipc.searchCancel(sid);
  };

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (loading) {
      handleStop();
      return;
    }

    const roots = useBothPanes
      ? Array.from(new Set([activeRoot, otherRoot].filter(Boolean)))
      : [rootInput.trim()].filter(Boolean);
    if (roots.length === 0) {
      setError("Please select a search folder.");
      return;
    }

    const extensions = parseCsvList(extensionsInput);
    const excludePatterns = parseCsvList(excludeInput);
    const minSize = sizeToBytes(minSizeVal, minSizeUnit);
    const maxSize = sizeToBytes(maxSizeVal, maxSizeUnit);
    const { min_modified_ms, max_modified_ms } = datePresetToBounds(
      datePreset,
      customDateFrom,
      customDateTo,
    );
    const maxDepth =
      maxDepthInput.trim() && /^\d+$/.test(maxDepthInput.trim())
        ? Number(maxDepthInput.trim())
        : null;
    const maxResults =
      maxResultsInput.trim() && /^\d+$/.test(maxResultsInput.trim())
        ? Math.max(1, Number(maxResultsInput.trim()))
        : 1000;

    const searchId = `srch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const myGen = ++searchGenRef.current;
    activeSearchIdRef.current = searchId;
    setLoading(true);
    setError(null);
    setHits([]);
    setSelectedPaths(new Set());
    setScannedCount(0);
    setElapsedMs(0);
    setTruncated(false);
    setWasCancelled(false);

    // Save to search history
    const nextHistory = upsertSearchHistory(searchHistory, {
      name_pattern: namePattern.trim(),
      content_query: contentQuery.trim(),
      use_regex: useRegex,
      content_regex: contentRegex,
      case_sensitive: caseSensitive,
      mode,
      extensions,
      exclude_patterns: excludePatterns,
    });
    void updateSearchConfig({ search_history: nextHistory });

    try {
      const res = await ipc.search(
        {
          root_path: roots[0],
          root_paths: roots,
          mode,
          name_pattern: namePattern.trim(),
          use_regex: useRegex,
          case_sensitive: caseSensitive,
          content_query: mode === "files" ? contentQuery.trim() || null : null,
          content_regex: contentRegex,
          entry_type: entryType,
          extensions,
          exclude_patterns: excludePatterns,
          max_depth: maxDepth,
          min_size: minSize,
          max_size: maxSize,
          min_modified_ms,
          max_modified_ms,
          include_hidden: includeHidden,
          search_in_archives: mode === "files" && searchInArchives,
          max_results: maxResults,
        },
        searchId,
      );
      if (searchGenRef.current === myGen) {
        const seen = new Set<string>();
        const deduped: SearchHit[] = [];
        for (const h of res) {
          const key = h.entry.uri || h.entry.path;
          if (!seen.has(key)) {
            seen.add(key);
            deduped.push(h);
          }
        }
        setHits(deduped);
        if (mode === "duplicates") {
          setSortField("size");
          setSortDir("desc");
        }
      }
    } catch (err) {
      if (searchGenRef.current === myGen) {
        setError(String(err));
      }
    } finally {
      if (searchGenRef.current === myGen && activeSearchIdRef.current === searchId) {
        activeSearchIdRef.current = null;
      }
      if (searchGenRef.current === myGen) {
        setLoading(false);
      }
    }
  };

  const resetAdvancedFilters = () => {
    setEntryType("all");
    setExtensionsInput("");
    setMinSizeVal("");
    setMaxSizeVal("");
    setDatePreset("any");
    setCustomDateFrom("");
    setCustomDateTo("");
    setExcludeInput("");
    setMaxDepthInput("");
    setMaxResultsInput("1000");
  };

  const hasAnythingToReset =
    Boolean(namePattern.trim()) ||
    Boolean(contentQuery.trim()) ||
    useRegex ||
    contentRegex ||
    caseSensitive ||
    includeHidden ||
    searchInArchives ||
    activeFilterCount > 0 ||
    maxResultsInput !== "1000" ||
    Boolean(quickFilter.trim()) ||
    hits.length > 0 ||
    scannedCount > 0 ||
    mode !== "files" ||
    Boolean(error);

  const resetAllFilters = () => {
    searchGenRef.current += 1;
    if (activeSearchIdRef.current) {
      void ipc.searchCancel(activeSearchIdRef.current);
      activeSearchIdRef.current = null;
    }
    setLoading(false);
    setMode("files");
    setNamePattern("");
    setContentQuery("");
    setUseRegex(false);
    setContentRegex(false);
    setCaseSensitive(false);
    setIncludeHidden(false);
    setSearchInArchives(false);
    resetAdvancedFilters();
    setQuickFilter("");
    setHits([]);
    setScannedCount(0);
    setElapsedMs(0);
    setTruncated(false);
    setWasCancelled(false);
    setSelectedPaths(new Set());
    setError(null);
  };

  const applyHistory = (h: SearchHistoryEntry) => {
    if (h.mode === "duplicates" || h.mode === "empty" || h.mode === "files") {
      setMode(h.mode);
    }
    setNamePattern(h.name_pattern || "");
    setContentQuery(h.content_query || "");
    setUseRegex(Boolean(h.use_regex));
    setContentRegex(Boolean(h.content_regex));
    setCaseSensitive(Boolean(h.case_sensitive));
    setExtensionsInput((h.extensions ?? []).join(", "));
    setExcludeInput((h.exclude_patterns ?? []).join(", "));
    setShowSavedMenu(false);
  };

  const applyPreset = (p: SearchFilterPreset) => {
    if (p.mode === "duplicates" || p.mode === "empty" || p.mode === "files") {
      setMode(p.mode);
    }
    if (
      p.entry_type === "all" ||
      p.entry_type === "files" ||
      p.entry_type === "folders" ||
      p.entry_type === "archives" ||
      p.entry_type === "symlinks"
    ) {
      setEntryType(p.entry_type);
    }
    setExtensionsInput((p.extensions ?? []).join(", "));
    setExcludeInput((p.exclude_patterns ?? []).join(", "));
    if (p.min_size != null) {
      setMinSizeUnit("B");
      setMinSizeVal(String(p.min_size));
    } else {
      setMinSizeVal("");
    }
    if (p.max_size != null) {
      setMaxSizeUnit("B");
      setMaxSizeVal(String(p.max_size));
    } else {
      setMaxSizeVal("");
    }
    setMaxDepthInput(p.max_depth != null ? String(p.max_depth) : "");
    setIncludeHidden(Boolean(p.include_hidden));
    setSearchInArchives(Boolean(p.search_in_archives));
    setAdvancedOpen(true);
    setShowSavedMenu(false);
    pushToast("info", `Applied preset "${p.name}"`);
  };

  const handleSavePreset = () => {
    const clean = newPresetName.trim();
    if (!clean) return;
    const preset: SearchFilterPreset = {
      id: `sp-${Date.now().toString(36)}`,
      name: clean,
      mode,
      entry_type: entryType,
      extensions: parseCsvList(extensionsInput),
      exclude_patterns: parseCsvList(excludeInput),
      min_size: sizeToBytes(minSizeVal, minSizeUnit),
      max_size: sizeToBytes(maxSizeVal, maxSizeUnit),
      max_depth:
        maxDepthInput.trim() && /^\d+$/.test(maxDepthInput.trim())
          ? Number(maxDepthInput.trim())
          : null,
      include_hidden: includeHidden,
      search_in_archives: searchInArchives,
    };
    const next = upsertSearchPreset(searchPresets, preset);
    void updateSearchConfig({ search_presets: next });
    setNewPresetName("");
    pushToast("success", `Saved preset "${clean}"`);
  };

  const toggleCategoryExts = (exts: string[]) => {
    const current = new Set(parseCsvList(extensionsInput).map((e) => e.toLowerCase()));
    const allIn = exts.every((e) => current.has(e));
    if (allIn) {
      for (const e of exts) current.delete(e);
    } else {
      for (const e of exts) current.add(e);
    }
    setExtensionsInput(Array.from(current).join(", "));
  };

  const jumpToHit = async (hit: SearchHit, targetPane = activePane) => {
    const targetDir =
      hit.entry.kind === "directory" ? hit.entry.path : parentPath(hit.entry.path);
    await navigateRoot(targetPane, targetDir);
    setFocused(targetPane, hit.entry.path);
    onBackToFiles();
  };

  const toggleSelectPath = (path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleSelectAllVisible = (checked: boolean) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      for (const h of visibleHits) {
        if (checked) next.add(h.entry.path);
        else next.delete(h.entry.path);
      }
      return next;
    });
  };

  const selectedList = useMemo(() => Array.from(selectedPaths), [selectedPaths]);

  const handleDeleteSelected = async () => {
    if (selectedList.length === 0) return;
    await deleteSelected(false, selectedList);
    setHits((prev) => prev.filter((h) => !selectedPaths.has(h.entry.path)));
    setSelectedPaths(new Set());
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-900">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Search className="h-4 w-4 text-amber-400" />
            <span>Search</span>
          </div>
          <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-950 p-0.5 text-[11px]">
            {(
              [
                { id: "files", label: "Find Files" },
                { id: "duplicates", label: "Duplicates" },
                { id: "empty", label: "Empty Files" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`rounded px-2.5 py-1 font-medium transition ${
                  mode === m.id
                    ? "bg-amber-500 text-zinc-950"
                    : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* History & Presets Dropdown */}
          <div ref={savedMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setShowSavedMenu((v) => !v)}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
            >
              <Bookmark className="h-3.5 w-3.5 text-amber-400" />
              <span>History &amp; Presets</span>
            </button>
            {showSavedMenu && (
              <div className="absolute right-0 z-30 mt-1 w-80 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
                <div className="border-b border-zinc-800 bg-zinc-950/70 p-2">
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Save Current Filters as Preset
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={newPresetName}
                      onChange={(e) => setNewPresetName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleSavePreset();
                        }
                      }}
                      placeholder="Preset name (e.g. Big Videos)"
                      className="min-w-0 flex-1 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-100 outline-none focus:border-amber-500"
                    />
                    <button
                      type="button"
                      disabled={!newPresetName.trim()}
                      onClick={handleSavePreset}
                      className="rounded bg-amber-500 px-2 py-1 text-[11px] font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
                    >
                      Save
                    </button>
                  </div>
                </div>

                <div className="max-h-72 overflow-y-auto p-1.5 text-[11px]">
                  <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Saved Presets ({searchPresets.length})
                  </div>
                  {searchPresets.length === 0 ? (
                    <div className="px-2 py-1.5 text-zinc-500">No saved presets yet.</div>
                  ) : (
                    searchPresets.map((p) => (
                      <div
                        key={p.id}
                        className="flex items-center gap-1 rounded px-2 py-1 hover:bg-zinc-800"
                      >
                        {editingPresetId === p.id ? (
                          <>
                            <input
                              type="text"
                              value={editingPresetName}
                              onChange={(e) => setEditingPresetName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  const next = searchPresets.map((x) =>
                                    x.id === p.id
                                      ? { ...x, name: editingPresetName.trim() || x.name }
                                      : x,
                                  );
                                  void updateSearchConfig({ search_presets: next });
                                  setEditingPresetId(null);
                                }
                              }}
                              className="min-w-0 flex-1 rounded border border-zinc-600 bg-zinc-950 px-1.5 py-0.5 text-[11px] text-zinc-100"
                              autoFocus
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const next = searchPresets.map((x) =>
                                  x.id === p.id
                                    ? { ...x, name: editingPresetName.trim() || x.name }
                                    : x,
                                );
                                void updateSearchConfig({ search_presets: next });
                                setEditingPresetId(null);
                              }}
                              className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-medium text-zinc-950"
                            >
                              Save
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => applyPreset(p)}
                              className="min-w-0 flex-1 truncate text-left text-zinc-200 hover:text-amber-300"
                            >
                              {p.name}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPresetId(p.id);
                                setEditingPresetName(p.name);
                              }}
                              className="rounded p-0.5 text-zinc-500 hover:text-amber-300"
                              title="Rename preset"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void updateSearchConfig({
                                  search_presets: searchPresets.filter((x) => x.id !== p.id),
                                });
                              }}
                              className="rounded p-0.5 text-zinc-500 hover:text-rose-400"
                              title="Delete preset"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    ))
                  )}

                  <div className="mt-2 flex items-center justify-between px-2 py-1">
                    <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                      <History className="h-3 w-3" />
                      Recent ({searchHistory.length})
                    </span>
                    {searchHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void updateSearchConfig({ search_history: [] })}
                        className="text-[10px] text-zinc-400 hover:text-rose-400"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {searchHistory.length === 0 ? (
                    <div className="px-2 py-1.5 text-zinc-500">No recent searches yet.</div>
                  ) : (
                    searchHistory.map((h) => (
                      <div
                        key={h.id}
                        className="flex items-center gap-1 rounded px-2 py-1 hover:bg-zinc-800"
                      >
                        <button
                          type="button"
                          onClick={() => applyHistory(h)}
                          className="min-w-0 flex-1 truncate text-left font-mono text-[10px] text-zinc-300 hover:text-amber-300"
                          title={h.label}
                        >
                          {h.label}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void updateSearchConfig({
                              search_history: searchHistory.filter((x) => x.id !== h.id),
                            })
                          }
                          className="rounded p-0.5 text-zinc-500 hover:text-rose-400"
                          title="Remove from history"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Form */}
      <form onSubmit={(e) => void handleSearch(e)} className="space-y-2.5 border-b border-zinc-800 p-3.5 text-xs">
        {/* Search Scope Row */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="shrink-0 text-zinc-400">In:</span>
          <input
            type="text"
            disabled={useBothPanes}
            value={useBothPanes ? `${activeRoot}  +  ${otherRoot}` : rootInput}
            onChange={(e) => {
              setUseBothPanes(false);
              setRootInput(e.target.value);
            }}
            placeholder="/path/to/search"
            className="min-w-[180px] flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 outline-none focus:border-amber-500 disabled:opacity-70"
          />
          <select
            aria-label="Quick select search scope"
            value={useBothPanes ? BOTH_PANES_SENTINEL : scopeOptions.some((o) => o.value === rootInput) ? rootInput : ""}
            onChange={(e) => {
              if (e.target.value === BOTH_PANES_SENTINEL) {
                setUseBothPanes(true);
              } else if (e.target.value) {
                setUseBothPanes(false);
                setRootInput(e.target.value);
              }
            }}
            className="max-w-[200px] rounded border border-zinc-700 bg-zinc-950 px-2 py-1.5 text-[11px] text-zinc-200"
          >
            <option value="">Quick scope…</option>
            {scopeOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setShowPicker(true)}
            className="flex shrink-0 items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
          >
            <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
            <span>Browse</span>
          </button>
        </div>

        {/* Main Inputs */}
        <div className={`grid grid-cols-1 gap-2.5 ${mode === "files" ? "sm:grid-cols-2" : ""}`}>
          <label className="space-y-1">
            <span className="text-[11px] text-zinc-400">Filename pattern (glob or regex)</span>
            <input
              autoFocus
              type="text"
              placeholder="*.rs or report"
              value={namePattern}
              onChange={(e) => setNamePattern(e.target.value)}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
            />
          </label>
          {mode === "files" && (
            <label className="space-y-1">
              <span className="text-[11px] text-zinc-400">Containing text (optional)</span>
              <input
                type="text"
                placeholder="Search inside text files..."
                value={contentQuery}
                onChange={(e) => setContentQuery(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 outline-none focus:border-amber-500"
              />
            </label>
          )}
        </div>

        {/* Toggles + Advanced toggle + Search/Stop button */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[11px] text-zinc-300">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={useRegex}
                onChange={(e) => setUseRegex(e.target.checked)}
                className="accent-amber-500"
              />
              <span>Name Regex</span>
            </label>
            {mode === "files" && (
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={contentRegex}
                  onChange={(e) => setContentRegex(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>Content Regex</span>
              </label>
            )}
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={caseSensitive}
                onChange={(e) => setCaseSensitive(e.target.checked)}
                className="accent-amber-500"
              />
              <span>Case sensitive</span>
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={includeHidden}
                onChange={(e) => setIncludeHidden(e.target.checked)}
                className="accent-amber-500"
              />
              <span>Hidden</span>
            </label>
            {mode === "files" && (
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={searchInArchives}
                  onChange={(e) => setSearchInArchives(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>Inside archives</span>
              </label>
            )}

            <button
              type="button"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((v) => !v)}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-700 hover:text-amber-300"
            >
              {advancedOpen ? (
                <ChevronDown className="h-3 w-3" />
              ) : (
                <ChevronRight className="h-3 w-3" />
              )}
              <SlidersHorizontal className="h-3 w-3 text-amber-400" />
              <span>Advanced Filters</span>
              {activeFilterCount > 0 && (
                <span className="rounded bg-amber-500/20 px-1 font-mono text-[10px] text-amber-300">
                  {activeFilterCount}
                </span>
              )}
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!loading && hasAnythingToReset && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-700 hover:text-amber-300"
                title="Reset query, toggles, advanced filters, quick filter, and search results"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            )}
            <button
              type="submit"
              className={`flex shrink-0 items-center gap-1.5 rounded px-3.5 py-1.5 font-semibold transition ${
                loading
                  ? "bg-rose-600 text-white hover:bg-rose-500"
                  : "bg-amber-500 text-zinc-950 hover:bg-amber-400"
              }`}
            >
              {loading ? (
                <>
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Search className="h-3.5 w-3.5" />
                  <span>
                    {mode === "duplicates"
                      ? "Find Duplicates"
                      : mode === "empty"
                        ? "Find Empty"
                        : "Search"}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Collapsible Advanced Filters */}
        {advancedOpen && (
          <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-[11px]">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <label className="space-y-1">
                <span className="text-zinc-400">Entry Type</span>
                <select
                  value={entryType}
                  onChange={(e) => setEntryType(e.target.value as EntryTypeFilter)}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-100"
                >
                  <option value="all">All</option>
                  <option value="files">Files only</option>
                  <option value="folders">Folders only</option>
                  <option value="archives">Archives only</option>
                  <option value="symlinks">Symlinks only</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-zinc-400">Max Depth (blank = unlimited)</span>
                <input
                  type="number"
                  min={0}
                  placeholder="e.g. 3"
                  value={maxDepthInput}
                  onChange={(e) => setMaxDepthInput(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-zinc-100"
                />
              </label>

              <label className="space-y-1">
                <span className="text-zinc-400">Max Results</span>
                <input
                  type="number"
                  min={1}
                  max={20000}
                  value={maxResultsInput}
                  onChange={(e) => setMaxResultsInput(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-zinc-100"
                />
              </label>
            </div>

            {/* Extensions & Category Chips */}
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-zinc-400">Extensions (comma-separated)</span>
                <div className="flex flex-wrap gap-1">
                  {EXTENSION_CATEGORIES.map((cat) => {
                    const current = new Set(parseCsvList(extensionsInput).map((e) => e.toLowerCase()));
                    const active = cat.exts.every((e) => current.has(e));
                    return (
                      <button
                        key={cat.label}
                        type="button"
                        onClick={() => toggleCategoryExts(cat.exts)}
                        className={`rounded border px-1.5 py-0.5 text-[10px] transition ${
                          active
                            ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                            : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
                        }`}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <input
                type="text"
                placeholder="rs, ts, pdf, png"
                value={extensionsInput}
                onChange={(e) => setExtensionsInput(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-zinc-100"
              />
            </div>

            {/* Size & Date Ranges */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {mode !== "empty" && (
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-400">Size Range</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMinSizeVal("10");
                          setMinSizeUnit("MB");
                          setMaxSizeVal("");
                        }}
                        className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:text-amber-300"
                      >
                        &gt;10 MB
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMinSizeVal("100");
                          setMinSizeUnit("MB");
                          setMaxSizeVal("");
                        }}
                        className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:text-amber-300"
                      >
                        &gt;100 MB
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min={0}
                      placeholder="Min"
                      value={minSizeVal}
                      onChange={(e) => setMinSizeVal(e.target.value)}
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-zinc-100"
                    />
                    <select
                      value={minSizeUnit}
                      onChange={(e) => setMinSizeUnit(e.target.value as SizeUnit)}
                      className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-zinc-200"
                    >
                      <option value="B">B</option>
                      <option value="KB">KB</option>
                      <option value="MB">MB</option>
                      <option value="GB">GB</option>
                    </select>
                    <span className="text-zinc-500">–</span>
                    <input
                      type="number"
                      min={0}
                      placeholder="Max"
                      value={maxSizeVal}
                      onChange={(e) => setMaxSizeVal(e.target.value)}
                      className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-zinc-100"
                    />
                    <select
                      value={maxSizeUnit}
                      onChange={(e) => setMaxSizeUnit(e.target.value as SizeUnit)}
                      className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-zinc-200"
                    >
                      <option value="B">B</option>
                      <option value="KB">KB</option>
                      <option value="MB">MB</option>
                      <option value="GB">GB</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <span className="text-zinc-400">Modified Date</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={datePreset}
                    onChange={(e) => setDatePreset(e.target.value as DatePreset)}
                    className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-zinc-200"
                  >
                    <option value="any">Any time</option>
                    <option value="today">Today</option>
                    <option value="7d">Last 7 days</option>
                    <option value="30d">Last 30 days</option>
                    <option value="custom">Custom range</option>
                  </select>
                  {datePreset === "custom" && (
                    <>
                      <input
                        type="date"
                        value={customDateFrom}
                        onChange={(e) => setCustomDateFrom(e.target.value)}
                        className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-zinc-200"
                      />
                      <span className="text-zinc-500">to</span>
                      <input
                        type="date"
                        value={customDateTo}
                        onChange={(e) => setCustomDateTo(e.target.value)}
                        className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-1 text-zinc-200"
                      />
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Exclude Patterns */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-400">Exclude folders / globs</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setExcludeInput(DEFAULT_EXCLUDE_PRESET.join(", "))}
                    className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300 hover:text-amber-300"
                  >
                    Skip node_modules / target / .git
                  </button>
                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={resetAdvancedFilters}
                      className="text-[10px] text-zinc-400 hover:text-rose-400"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                placeholder="node_modules, target, .git, *.log"
                value={excludeInput}
                onChange={(e) => setExcludeInput(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-1 font-mono text-zinc-100"
              />
            </div>
          </div>
        )}
      </form>

      {error && (
        <div className="flex items-center justify-between bg-rose-500/15 px-4 py-2 text-xs text-rose-300">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="hover:text-zinc-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Results Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/60 px-3 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="checkbox"
            checked={allVisibleSelected}
            ref={(el) => {
              if (el) el.indeterminate = someVisibleSelected;
            }}
            disabled={visibleHits.length === 0}
            onChange={(e) => toggleSelectAllVisible(e.target.checked)}
            className="h-3.5 w-3.5 accent-amber-500"
            aria-label="Select all visible results"
          />
          <span className="flex items-center gap-1.5 text-zinc-400">
            {loading && <Loader2 className="h-3 w-3 animate-spin text-amber-400" />}
            <span>
              {visibleHits.length === hits.length
                ? `${hits.length} result${hits.length === 1 ? "" : "s"}`
                : `${visibleHits.length} of ${hits.length}`}
            </span>
            {scannedCount > 0 && (
              <span className="text-zinc-500">
                · {scannedCount.toLocaleString()} scanned · {(elapsedMs / 1000).toFixed(1)}s
              </span>
            )}
            {wasCancelled && <span className="text-amber-300">· Stopped</span>}
            {truncated && <span className="text-amber-300">· Limit reached</span>}
            {duplicateStats && duplicateStats.groupCount > 0 && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                {duplicateStats.groupCount} group{duplicateStats.groupCount === 1 ? "" : "s"} ·{" "}
                {formatBytes(duplicateStats.reclaimableBytes)} reclaimable
              </span>
            )}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="text"
            value={quickFilter}
            onChange={(e) => setQuickFilter(e.target.value)}
            placeholder="Filter results…"
            className="w-36 rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-100 outline-none focus:border-amber-500"
          />
          <select
            aria-label="Sort results by"
            value={sortField}
            onChange={(e) => setSortField(e.target.value as SearchSortField)}
            className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-[11px] text-zinc-200"
          >
            <option value="name">Name</option>
            <option value="size">Size</option>
            <option value="modified">Modified</option>
            <option value="path">Path</option>
          </select>
          <button
            type="button"
            onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            title={`Sort direction: ${sortDir}`}
          >
            <ArrowDownUp className="h-3 w-3" />
            <span className="uppercase">{sortDir}</span>
          </button>
        </div>
      </div>

      {/* Multi-Select Bulk Action Bar */}
      {selectedPaths.size > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px]">
          <span className="font-semibold text-amber-300">{selectedPaths.size} selected</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => void transferToOtherPane("copy", selectedList)}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            >
              <FolderInput className="h-3 w-3 text-sky-400" />
              <span>Copy to pane</span>
            </button>
            <button
              type="button"
              onClick={() => void transferToOtherPane("move", selectedList)}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            >
              <MoveRight className="h-3 w-3 text-amber-400" />
              <span>Move to pane</span>
            </button>
            <button
              type="button"
              onClick={() => setBatchRenamePaths(selectedList)}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            >
              <Edit3 className="h-3 w-3 text-emerald-400" />
              <span>Batch Rename</span>
            </button>
            <button
              type="button"
              onClick={() => void copyPathsText(selectedList)}
              className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            >
              <Copy className="h-3 w-3" />
              <span>Copy paths</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDeleteSelected()}
              className="flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-1 text-rose-300 hover:bg-rose-500/25"
            >
              <Trash2 className="h-3 w-3" />
              <span>Trash</span>
            </button>
            <button
              type="button"
              onClick={() => setSelectedPaths(new Set())}
              className="rounded px-1.5 py-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Results List */}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {visibleHits.length === 0 && !loading && (
          <div className="py-10 text-center text-xs text-zinc-500">
            {hits.length > 0
              ? "No results match your quick filter."
              : "Enter a query or pick a mode and click Search."}
          </div>
        )}
        {visibleHits.map((hit) => {
          const isSel = selectedPaths.has(hit.entry.path);
          const dateStr = hit.entry.modified_ms
            ? new Date(hit.entry.modified_ms).toLocaleDateString()
            : "";
          return (
            <div
              key={hit.entry.uri || hit.entry.path}
              className={`group flex flex-col gap-0.5 rounded px-2.5 py-1.5 text-xs transition ${
                isSel ? "bg-amber-500/12" : "hover:bg-zinc-800"
              }`}
            >
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={isSel}
                  onChange={() => toggleSelectPath(hit.entry.path)}
                  className="h-3.5 w-3.5 shrink-0 accent-amber-500"
                  aria-label={`Select ${hit.entry.name}`}
                />
                <button
                  type="button"
                  onClick={() => void jumpToHit(hit, activePane)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <EntryIcon
                    isDir={hit.entry.kind === "directory"}
                    isArchive={hit.entry.kind === "archive"}
                    isSymlink={hit.entry.is_symlink}
                    name={hit.entry.name}
                    extension={hit.entry.extension}
                    className="h-3.5 w-3.5 shrink-0"
                  />
                  <span className="shrink-0 font-medium text-zinc-100">{hit.entry.name}</span>
                  {hit.duplicate_group && (
                    <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] uppercase text-amber-300">
                      {hit.duplicate_group}
                    </span>
                  )}
                  <span className="min-w-0 truncate font-mono text-[11px] text-zinc-500">
                    {hit.entry.path}
                  </span>
                </button>
                <span className="hidden shrink-0 text-[10px] text-zinc-500 sm:inline">
                  {dateStr}
                </span>
                <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                  {hit.entry.kind === "directory" ? "" : formatBytes(hit.entry.size)}
                </span>
                <div className="flex shrink-0 items-center gap-0.5 opacity-80 group-hover:opacity-100">
                  {hit.entry.kind !== "directory" && !hit.entry.uri.startsWith("archive://") && (
                    <button
                      type="button"
                      onClick={() => void openItem(hit.entry)}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-amber-300"
                      title="Open / Preview"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void jumpToHit(hit, otherPane)}
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-sky-300"
                    title="Reveal in other pane"
                  >
                    <MoveRight className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyPathsText([hit.entry.path])}
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-700 hover:text-zinc-100"
                    title="Copy path"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                </div>
              </div>
              {hit.matched_line && (
                <div className="truncate pl-6 font-mono text-[11px] text-emerald-400/90">
                  {hit.matched_line_number != null && (
                    <span className="mr-1.5 text-zinc-500">L{hit.matched_line_number}:</span>
                  )}
                  {contentQuery.trim()
                    ? highlightSnippetParts(
                        hit.matched_line,
                        contentQuery,
                        contentRegex,
                        caseSensitive,
                      ).map((part, i) =>
                        part.match ? (
                          <mark
                            key={i}
                            className="rounded bg-amber-500/35 px-0.5 text-amber-200"
                          >
                            {part.text}
                          </mark>
                        ) : (
                          <span key={i}>{part.text}</span>
                        ),
                      )
                    : hit.matched_line}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {showPicker && (
        <FolderPickerDialog
          title="Select Search Root Folder"
          initialPath={rootInput || activeRoot || homeDir}
          onSelect={(path) => {
            setUseBothPanes(false);
            setRootInput(path);
            setShowPicker(false);
          }}
          onClose={() => setShowPicker(false)}
        />
      )}

      {batchRenamePaths && (
        <BatchRenameDialog
          paths={batchRenamePaths}
          onClose={() => setBatchRenamePaths(null)}
        />
      )}
    </div>
  );
};
