import React, { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Folder, Pencil, X } from "lucide-react";
import { splitPathBreadcrumbs } from "../../lib/format";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { normalizeEnteredPath, splitForPathAutocomplete } from "../../lib/pathBar";
import { useXolenStore } from "../../store/useXolenStore";

interface EditablePathBarProps {
  path: string;
  onNavigate: (nextPath: string) => void;
  /** Enable Ctrl+L shortcut to enter edit mode (default true) */
  listenCtrlL?: boolean;
  /** Set true when rendered inside a modal so it owns Ctrl+L over background panes */
  insideModal?: boolean;
  showCopyButton?: boolean;
  showHiddenInSuggestions?: boolean;
  placeholder?: string;
  className?: string;
}

export const EditablePathBar: React.FC<EditablePathBarProps> = ({
  path,
  onNavigate,
  listenCtrlL = true,
  insideModal = false,
  showCopyButton = true,
  showHiddenInSuggestions = false,
  placeholder = "/path/to/directory",
  className = "",
}) => {
  const homeDir = useXolenStore((s) => s.homeDir);
  const pushToast = useXolenStore((s) => s.pushToast);

  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(path);
  const [copied, setCopied] = useState(false);
  const [suggestions, setSuggestions] = useState<Array<{ name: string; path: string }>>([]);
  const [highlightIdx, setHighlightIdx] = useState(-1);

  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const enterEditMode = useCallback(() => {
    setDraft(path);
    setHighlightIdx(-1);
    setEditing(true);
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
  }, [path]);

  const cancelEditMode = useCallback(() => {
    setEditing(false);
    setSuggestions([]);
    setHighlightIdx(-1);
  }, []);

  const commitPath = useCallback(
    (rawTarget: string) => {
      const normalized = normalizeEnteredPath(rawTarget, homeDir);
      cancelEditMode();
      if (!normalized || normalized === path) return;
      onNavigate(normalized);
    },
    [homeDir, path, onNavigate, cancelEditMode],
  );

  // Ctrl+L focuses & enters edit mode (like browsers / Nautilus / Explorer)
  useEffect(() => {
    if (!listenCtrlL) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "l") {
        if (
          !insideModal &&
          document.querySelector('[role="dialog"], [aria-modal="true"], [data-modal-dialog="true"]')
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        enterEditMode();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [listenCtrlL, insideModal, enterEditMode]);

  // Close suggestions when clicking outside edit bar
  useEffect(() => {
    if (!editing) return;
    const onDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        cancelEditMode();
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [editing, cancelEditMode]);

  // Debounced live subfolder autocomplete
  useEffect(() => {
    if (!editing || !isTauriRuntime()) {
      setSuggestions([]);
      return;
    }
    const split = splitForPathAutocomplete(draft, homeDir);
    if (!split) {
      setSuggestions([]);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      ipc
        .listDir(`file://${split.parentDir}`, {
          show_hidden: showHiddenInSuggestions || split.prefix.startsWith("."),
          hidden_paths: [],
          sort_field: "name",
          sort_order: "asc",
          folders_first: true,
        })
        .then((entries) => {
          if (cancelled) return;
          const dirs = entries
            .filter(
              (e) =>
                e.kind === "directory" &&
                (!split.prefix || e.name.toLowerCase().startsWith(split.prefix)),
            )
            .slice(0, 8)
            .map((e) => ({ name: e.name, path: e.path }));
          setSuggestions(dirs);
          setHighlightIdx(-1);
        })
        .catch(() => {
          if (!cancelled) {
            setSuggestions([]);
            setHighlightIdx(-1);
          }
        });
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [editing, draft, homeDir, showHiddenInSuggestions]);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!path) return;
    try {
      await navigator.clipboard.writeText(path);
      setCopied(true);
      pushToast("success", "Copied path to clipboard");
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      pushToast("error", "Could not access system clipboard");
    }
  };

  if (editing) {
    return (
      <div ref={containerRef} className={`relative flex min-w-0 flex-1 items-center ${className}`}>
        <div className="flex min-w-0 flex-1 items-center gap-1 rounded border border-amber-500/70 bg-zinc-950 px-2 py-0.5">
          <input
            ref={inputRef}
            type="text"
            value={draft}
            placeholder={placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                cancelEditMode();
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (highlightIdx >= 0 && suggestions[highlightIdx]) {
                  commitPath(suggestions[highlightIdx].path);
                } else {
                  commitPath(draft);
                }
              } else if (e.key === "ArrowDown" && suggestions.length > 0) {
                e.preventDefault();
                setHighlightIdx((i) => Math.min(suggestions.length - 1, i + 1));
              } else if (e.key === "ArrowUp" && suggestions.length > 0) {
                e.preventDefault();
                setHighlightIdx((i) => Math.max(-1, i - 1));
              } else if (e.key === "Tab" && suggestions.length > 0) {
                e.preventDefault();
                const chosen = suggestions[highlightIdx >= 0 ? highlightIdx : 0];
                const sep = chosen.path.includes("\\") ? "\\" : "/";
                setDraft(`${chosen.path}${chosen.path.endsWith(sep) ? "" : sep}`);
                setHighlightIdx(-1);
              }
            }}
            className="min-w-0 flex-1 bg-transparent font-mono text-[11px] text-zinc-100 outline-none"
          />
          <button
            type="button"
            onClick={() => commitPath(draft)}
            className="shrink-0 rounded p-0.5 text-emerald-400 hover:bg-zinc-800"
            title="Go to path (Enter)"
          >
            <Check className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={cancelEditMode}
            className="shrink-0 rounded p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            title="Cancel (Esc)"
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        {suggestions.length > 0 && (
          <div
            role="listbox"
            className="absolute left-0 right-0 top-full z-[75] mt-1 max-h-52 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-2xl"
          >
            {suggestions.map((dir, idx) => (
              <button
                key={dir.path}
                type="button"
                role="option"
                aria-selected={idx === highlightIdx}
                onMouseDown={(e) => {
                  e.preventDefault();
                  commitPath(dir.path);
                }}
                className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left font-mono text-[11px] ${
                  idx === highlightIdx
                    ? "bg-amber-500/20 text-amber-200"
                    : "text-zinc-200 hover:bg-zinc-800"
                }`}
              >
                <Folder className="h-3 w-3 shrink-0 text-amber-400" />
                <span className="truncate font-medium">{dir.name}</span>
                <span className="ml-auto hidden truncate text-[10px] text-zinc-500 sm:inline">
                  {dir.path}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`group flex min-w-0 flex-1 items-center gap-1 rounded border border-zinc-800/90 bg-zinc-950/60 px-1.5 py-0.5 hover:border-zinc-700 ${className}`}
      title={`${path} — click empty space or press Ctrl+L to edit`}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button")) return;
        enterEditMode();
      }}
    >
      <div className="flex min-w-0 flex-1 items-center overflow-x-auto font-mono text-[11px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {splitPathBreadcrumbs(path).map((crumb, idx, arr) => {
          const isLast = idx === arr.length - 1;
          return (
            <React.Fragment key={crumb.path}>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onNavigate(crumb.path);
                }}
                className={`shrink-0 rounded px-1 py-0.5 hover:bg-zinc-800 hover:text-amber-300 ${
                  isLast ? "font-semibold text-zinc-100" : "text-zinc-400"
                }`}
              >
                {crumb.label}
              </button>
              {idx > 0 && !isLast && (
                <span className="shrink-0 text-zinc-600">/</span>
              )}
            </React.Fragment>
          );
        })}
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          enterEditMode();
        }}
        className="shrink-0 rounded p-0.5 text-zinc-500 transition hover:bg-zinc-800 hover:text-amber-300"
        title="Edit or paste path (Ctrl+L)"
        aria-label="Edit path"
      >
        <Pencil className="h-3 w-3" />
      </button>

      {showCopyButton && (
        <button
          type="button"
          onClick={(e) => void handleCopy(e)}
          className="shrink-0 rounded p-0.5 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-100"
          title="Copy path"
          aria-label="Copy path"
        >
          {copied ? (
            <Check className="h-3 w-3 text-emerald-400" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
        </button>
      )}
    </div>
  );
};
