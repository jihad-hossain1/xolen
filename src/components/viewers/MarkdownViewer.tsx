import React, { useEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import {
  Check,
  Columns2,
  Copy,
  Download,
  Eye,
  ListTree,
  Pencil,
  Printer,
  Save,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import {
  computeReadingStats,
  extractMarkdownHeadings,
  isExternalUrl,
  resolveRelativePosixPath,
  slugifyHeading,
} from "../../lib/markdown";
import { useXplorarStore } from "../../store/useXplorarStore";
import type { VfsEntry } from "../../types/vfs";

interface MarkdownViewerProps {
  entry: VfsEntry;
  onSelectEntry: (entry: VfsEntry) => void;
}

type ViewMode = "preview" | "split" | "edit";

function extractNodeText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return extractNodeText(node.props.children);
  }
  return "";
}

const CodeBlock: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const [copied, setCopied] = useState(false);
  const preRef = useRef<HTMLPreElement>(null);

  const lang = useMemo(() => {
    if (React.isValidElement<{ className?: string }>(children)) {
      const cls = children.props.className ?? "";
      const m = cls.match(/language-([\w+-]+)/);
      return m ? m[1] : "";
    }
    return "";
  }, [children]);

  const handleCopy = async () => {
    const text = preRef.current?.textContent ?? "";
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="group relative my-3">
      <div className="absolute right-2 top-2 z-10 flex items-center gap-1.5 opacity-75 transition-opacity group-hover:opacity-100">
        {lang && (
          <span className="rounded bg-zinc-800/90 px-1.5 py-0.5 font-mono text-[10px] uppercase text-zinc-400">
            {lang}
          </span>
        )}
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/90 px-1.5 py-0.5 text-[10px] text-zinc-200 hover:bg-zinc-700"
          title="Copy code block"
        >
          {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? "Copied" : "Copy"}</span>
        </button>
      </div>
      <pre ref={preRef}>{children}</pre>
    </div>
  );
};

export const MarkdownViewer: React.FC<MarkdownViewerProps> = ({ entry, onSelectEntry }) => {
  const pushToast = useXplorarStore((s) => s.pushToast);

  const [content, setContent] = useState("");
  const [original, setOriginal] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ViewMode>("preview");
  const [showToc, setShowToc] = useState(true);
  const [copiedMd, setCopiedMd] = useState(false);

  const previewRef = useRef<HTMLDivElement>(null);

  const isInArchive = entry.uri.startsWith("archive://");
  const isReadOnly = isInArchive || entry.is_readonly || truncated;
  const isDirty = content !== original;

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    ipc
      .readText(entry.uri, 2 * 1024 * 1024)
      .then((res) => {
        if (!active) return;
        setContent(res.content);
        setOriginal(res.content);
        setTruncated(res.truncated);
      })
      .catch((err) => {
        if (active) setError(String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [entry.uri]);

  const headings = useMemo(() => extractMarkdownHeadings(content), [content]);
  const stats = useMemo(() => computeReadingStats(content), [content]);

  const handleSave = async () => {
    if (isReadOnly) return;
    try {
      await ipc.writeText(entry.path, content);
      setOriginal(content);
      pushToast("success", `Saved ${entry.name}`);
    } catch (err) {
      pushToast("error", `Save failed: ${String(err)}`);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const handleCopyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 1500);
      pushToast("success", "Copied Markdown to clipboard");
    } catch {
      pushToast("error", "Could not access clipboard");
    }
  };

  const handleExportHtml = () => {
    const renderedHtml = previewRef.current?.innerHTML ?? "";
    const title = entry.name.replace(/</g, "&lt;");
    const doc = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${title}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; max-width: 820px; margin: 40px auto; padding: 0 20px; line-height: 1.65; color: #0f172a; }
  h1, h2 { border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; }
  pre { background: #f1f5f9; padding: 12px 16px; border-radius: 6px; overflow-x: auto; }
  code { font-family: ui-monospace, Menlo, monospace; font-size: 0.9em; background: #f1f5f9; padding: 2px 5px; border-radius: 4px; }
  pre code { background: transparent; padding: 0; }
  blockquote { border-left: 3px solid #2563eb; margin: 16px 0; padding: 6px 14px; background: #f8fafc; color: #334155; }
  table { border-collapse: collapse; width: 100%; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 10px; text-align: left; }
  th { background: #f1f5f9; }
  img { max-width: 100%; }
</style>
</head>
<body>
${renderedHtml}
</body>
</html>`;
    const blob = new Blob([doc], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${entry.name.replace(/\.(md|markdown|mdx)$/i, "")}.html`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast("success", `Exported ${a.download}`);
  };

  const jumpToHeading = (id: string) => {
    const container = previewRef.current;
    if (!container) return;
    const escaped = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(id) : id;
    const el = container.querySelector(`#${escaped}`);
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleLinkClick = async (e: React.MouseEvent<HTMLAnchorElement>, href?: string) => {
    if (!href) return;
    if (href.startsWith("#")) {
      e.preventDefault();
      jumpToHeading(href.slice(1));
      return;
    }
    if (isExternalUrl(href)) {
      e.preventDefault();
      window.open(href, "_blank", "noopener,noreferrer");
      return;
    }
    if (!isInArchive) {
      e.preventDefault();
      const resolved = resolveRelativePosixPath(entry.path, href);
      try {
        const target = await ipc.stat(`file://${resolved}`);
        onSelectEntry(target);
      } catch {
        pushToast("error", `Linked file not found: ${resolved}`);
      }
    }
  };

  // Deduplicate heading IDs consistently with extractMarkdownHeadings during render
  const renderHeadingIds = new Map<string, number>();
  const nextHeadingId = (children: React.ReactNode): string => {
    const base = slugifyHeading(extractNodeText(children));
    const seen = renderHeadingIds.get(base) ?? 0;
    renderHeadingIds.set(base, seen + 1);
    return seen === 0 ? base : `${base}-${seen}`;
  };

  if (loading) {
    return <div className="p-4 text-xs text-zinc-500">Loading Markdown...</div>;
  }

  if (error) {
    return <div className="p-4 text-xs text-rose-400">{error}</div>;
  }

  const modeBtn = (target: ViewMode, label: string, icon: React.ReactNode) => (
    <button
      type="button"
      onClick={() => setMode(target)}
      className={`flex items-center gap-1 rounded px-2 py-1 text-xs ${
        mode === target
          ? "bg-amber-500 font-semibold text-zinc-950"
          : "text-zinc-300 hover:bg-zinc-800"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded border border-zinc-700 bg-zinc-950 p-0.5">
            {modeBtn("preview", "Preview", <Eye className="h-3.5 w-3.5" />)}
            {modeBtn("split", "Split", <Columns2 className="h-3.5 w-3.5" />)}
            {modeBtn("edit", "Edit", <Pencil className="h-3.5 w-3.5" />)}
          </div>

          {mode !== "edit" && (
            <button
              type="button"
              onClick={() => setShowToc((v) => !v)}
              className={`flex items-center gap-1 rounded border px-2 py-1 ${
                showToc
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                  : "border-zinc-700 bg-zinc-800 text-zinc-300 hover:bg-zinc-700"
              }`}
              title="Toggle Table of Contents"
            >
              <ListTree className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Outline</span>
            </button>
          )}

          {mode !== "preview" && (
            <button
              type="button"
              disabled={isReadOnly || !isDirty}
              onClick={() => void handleSave()}
              className="flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
              title="Save (Ctrl+S)"
            >
              <Save className="h-3.5 w-3.5" />
              Save
            </button>
          )}

          {isDirty && <span className="text-amber-400">● Unsaved</span>}
          {isReadOnly && (
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
              Read-only
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <span className="hidden font-mono text-[11px] text-zinc-500 md:inline">
            {stats.words.toLocaleString()} words · {stats.minutes} min read
          </span>

          <button
            type="button"
            onClick={() => void handleCopyMarkdown()}
            className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
            title="Copy raw Markdown"
          >
            {copiedMd ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span className="hidden lg:inline">Copy MD</span>
          </button>

          {mode !== "edit" && (
            <>
              <button
                type="button"
                onClick={handleExportHtml}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
                title="Export standalone HTML"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">HTML</span>
              </button>

              <button
                type="button"
                onClick={() => window.print()}
                className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-zinc-200 hover:bg-zinc-700"
                title="Print preview"
              >
                <Printer className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Table of Contents Sidebar */}
        {mode !== "edit" && showToc && (
          <aside className="hidden w-56 shrink-0 overflow-y-auto border-r border-zinc-800 bg-zinc-900/40 p-2.5 md:block">
            <div className="mb-2 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
              Table of Contents
            </div>
            {headings.length === 0 ? (
              <div className="px-1.5 text-[11px] text-zinc-500">No headings found</div>
            ) : (
              <nav className="space-y-0.5">
                {headings.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => jumpToHeading(h.id)}
                    style={{ paddingLeft: `${(h.level - 1) * 10 + 6}px` }}
                    className="block w-full truncate rounded py-1 pr-2 text-left text-xs text-zinc-300 hover:bg-zinc-800 hover:text-amber-300"
                    title={h.text}
                  >
                    {h.text}
                  </button>
                ))}
              </nav>
            )}
          </aside>
        )}

        {/* Editor Pane */}
        {(mode === "edit" || mode === "split") && (
          <textarea
            value={content}
            readOnly={isReadOnly}
            onChange={(e) => setContent(e.target.value)}
            spellCheck={false}
            className={`min-w-0 flex-1 resize-none bg-zinc-950 p-4 font-mono text-xs leading-6 text-zinc-200 outline-none ${
              mode === "split" ? "border-r border-zinc-800" : ""
            }`}
          />
        )}

        {/* Rendered Preview Pane */}
        {(mode === "preview" || mode === "split") && (
          <div className="min-w-0 flex-1 overflow-y-auto bg-zinc-950">
            <div
              ref={previewRef}
              className="md-prose md-print-target mx-auto max-w-3xl px-6 py-6"
            >
              <ReactMarkdown
                remarkPlugins={[remarkGfm]}
                rehypePlugins={[rehypeHighlight]}
                components={{
                  h1: ({ children }) => <h1 id={nextHeadingId(children)}>{children}</h1>,
                  h2: ({ children }) => <h2 id={nextHeadingId(children)}>{children}</h2>,
                  h3: ({ children }) => <h3 id={nextHeadingId(children)}>{children}</h3>,
                  h4: ({ children }) => <h4 id={nextHeadingId(children)}>{children}</h4>,
                  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
                  a: ({ href, children }) => (
                    <a
                      href={href}
                      onClick={(e) => void handleLinkClick(e, href)}
                    >
                      {children}
                    </a>
                  ),
                  img: ({ src, alt }) => {
                    const resolvedSrc =
                      src && !isExternalUrl(src) && !isInArchive
                        ? ipc.assetUrl(resolveRelativePosixPath(entry.path, src))
                        : src;
                    return <img src={resolvedSrc} alt={alt ?? ""} loading="lazy" />;
                  },
                }}
              >
                {content}
              </ReactMarkdown>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
