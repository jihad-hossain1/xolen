import React, { useEffect, useState } from "react";
import { Save, WrapText } from "lucide-react";
import { ipc } from "../../lib/ipc";
import { useXplorarStore } from "../../store/useXplorarStore";
import type { VfsEntry } from "../../types/vfs";

interface TextEditorProps {
  entry: VfsEntry;
}

export const TextEditor: React.FC<TextEditorProps> = ({ entry }) => {
  const pushToast = useXplorarStore((s) => s.pushToast);
  const [content, setContent] = useState("");
  const [original, setOriginal] = useState("");
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [wrap, setWrap] = useState(false);
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const isReadOnly = entry.uri.startsWith("archive://") || entry.is_readonly || truncated;
  const isDirty = content !== original;

  useEffect(() => {
    setLoading(true);
    setError(null);
    ipc
      .readText(entry.uri, 2 * 1024 * 1024)
      .then((res) => {
        setContent(res.content);
        setOriginal(res.content);
        setTruncated(res.truncated);
      })
      .catch((err) => setError(String(err)))
      .finally(() => setLoading(false));
  }, [entry.uri]);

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

  const handleReplaceAll = () => {
    if (!findText || isReadOnly) return;
    setContent((prev) => prev.split(findText).join(replaceText));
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

  if (loading) {
    return <div className="p-4 text-xs text-zinc-500">Loading text file...</div>;
  }

  if (error) {
    return <div className="p-4 text-xs text-rose-400">{error}</div>;
  }

  const lineCount = content.split("\n").length;

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/70 px-3 py-1.5 text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={isReadOnly || !isDirty}
            onClick={() => void handleSave()}
            className="flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
          >
            <Save className="h-3.5 w-3.5" />
            Save
          </button>
          <button
            type="button"
            onClick={() => setWrap((w) => !w)}
            className={`flex items-center gap-1 rounded border px-2 py-1 ${
              wrap
                ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                : "border-zinc-700 bg-zinc-800 text-zinc-300"
            }`}
          >
            <WrapText className="h-3.5 w-3.5" />
            Wrap
          </button>
          {isReadOnly && (
            <span className="rounded bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-400">
              Read-only {truncated ? "(truncated > 2MB)" : ""}
            </span>
          )}
          {isDirty && <span className="text-amber-400">● Unsaved changes</span>}
        </div>

        <div className="flex items-center gap-1.5">
          <input
            type="text"
            placeholder="Find..."
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            className="w-32 rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-xs text-zinc-100"
          />
          {!isReadOnly && (
            <>
              <input
                type="text"
                placeholder="Replace..."
                value={replaceText}
                onChange={(e) => setReplaceText(e.target.value)}
                className="w-32 rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-xs text-zinc-100"
              />
              <button
                type="button"
                onClick={handleReplaceAll}
                className="rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 hover:bg-zinc-700"
              >
                Replace All
              </button>
            </>
          )}
          <span className="text-zinc-500">{lineCount} lines</span>
        </div>
      </div>

      <textarea
        value={content}
        readOnly={isReadOnly}
        onChange={(e) => setContent(e.target.value)}
        spellCheck={false}
        className={`flex-1 resize-none bg-zinc-950 p-3 font-mono text-xs leading-5 text-zinc-200 outline-none ${
          wrap ? "whitespace-pre-wrap" : "whitespace-pre overflow-x-auto"
        }`}
      />
    </div>
  );
};
