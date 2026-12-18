import React, { useEffect, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { ipc } from "../../lib/ipc";
import { useXplorarStore } from "../../store/useXplorarStore";
import type { BatchRenamePreviewItem, BatchRenameRule, CaseTransform } from "../../types/vfs";

interface BatchRenameDialogProps {
  paths: string[];
  onClose: () => void;
}

const DEFAULT_RULE: BatchRenameRule = {
  find: "",
  replace: "",
  use_regex: false,
  case_sensitive: false,
  prefix: "",
  suffix: "",
  add_counter: false,
  counter_start: 1,
  counter_step: 1,
  counter_padding: 2,
  case_transform: "none",
  new_extension: null,
};

export const BatchRenameDialog: React.FC<BatchRenameDialogProps> = ({ paths, onClose }) => {
  const [rule, setRule] = useState<BatchRenameRule>(DEFAULT_RULE);
  const [preview, setPreview] = useState<BatchRenamePreviewItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const refreshBothPanes = useXplorarStore((s) => s.refreshBothPanes);
  const pushToast = useXplorarStore((s) => s.pushToast);

  useEffect(() => {
    let active = true;
    ipc
      .batchRenamePreview(paths, rule)
      .then((res) => {
        if (active) {
          setPreview(res);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(String(err));
      });
    return () => {
      active = false;
    };
  }, [paths, rule]);

  const hasConflict = preview.some((p) => p.conflict !== null);

  const handleApply = async () => {
    try {
      const count = await ipc.batchRenameApply(paths, rule);
      pushToast("success", `Batch renamed ${count} item(s)`);
      await refreshBothPanes();
      onClose();
    } catch (err) {
      setError(String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-zinc-100">
            Batch Rename ({paths.length} items)
          </h2>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-3 border-b border-zinc-800 p-4 text-xs">
          <label className="space-y-1">
            <span className="text-zinc-400">Find</span>
            <input
              type="text"
              value={rule.find}
              onChange={(e) => setRule({ ...rule, find: e.target.value })}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400">Replace with</span>
            <input
              type="text"
              value={rule.replace}
              onChange={(e) => setRule({ ...rule, replace: e.target.value })}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400">Prefix</span>
            <input
              type="text"
              value={rule.prefix}
              onChange={(e) => setRule({ ...rule, prefix: e.target.value })}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400">Suffix</span>
            <input
              type="text"
              value={rule.suffix}
              onChange={(e) => setRule({ ...rule, suffix: e.target.value })}
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100"
            />
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400">Case transform</span>
            <select
              value={rule.case_transform}
              onChange={(e) =>
                setRule({ ...rule, case_transform: e.target.value as CaseTransform })
              }
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100"
            >
              <option value="none">Unchanged</option>
              <option value="lowercase">lowercase</option>
              <option value="uppercase">UPPERCASE</option>
              <option value="title_case">Title Case</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-zinc-400">Override extension (optional)</span>
            <input
              type="text"
              placeholder="e.g. jpg"
              value={rule.new_extension ?? ""}
              onChange={(e) =>
                setRule({ ...rule, new_extension: e.target.value.trim() || null })
              }
              className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-zinc-100"
            />
          </label>

          <div className="col-span-2 flex flex-wrap items-center gap-4 pt-1">
            <label className="flex items-center gap-1.5 text-zinc-300">
              <input
                type="checkbox"
                checked={rule.use_regex}
                onChange={(e) => setRule({ ...rule, use_regex: e.target.checked })}
                className="accent-amber-500"
              />
              Regex
            </label>
            <label className="flex items-center gap-1.5 text-zinc-300">
              <input
                type="checkbox"
                checked={rule.case_sensitive}
                onChange={(e) => setRule({ ...rule, case_sensitive: e.target.checked })}
                className="accent-amber-500"
              />
              Case sensitive
            </label>
            <label className="flex items-center gap-1.5 text-zinc-300">
              <input
                type="checkbox"
                checked={rule.add_counter}
                onChange={(e) => setRule({ ...rule, add_counter: e.target.checked })}
                className="accent-amber-500"
              />
              Add counter
            </label>
            {rule.add_counter && (
              <>
                <label className="flex items-center gap-1 text-zinc-400">
                  Start
                  <input
                    type="number"
                    value={rule.counter_start}
                    onChange={(e) => setRule({ ...rule, counter_start: Number(e.target.value) })}
                    className="w-14 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-zinc-100"
                  />
                </label>
                <label className="flex items-center gap-1 text-zinc-400">
                  Pad
                  <input
                    type="number"
                    min={1}
                    max={6}
                    value={rule.counter_padding}
                    onChange={(e) =>
                      setRule({ ...rule, counter_padding: Number(e.target.value) || 1 })
                    }
                    className="w-12 rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 text-zinc-100"
                  />
                </label>
              </>
            )}
          </div>
        </div>

        {error && (
          <div className="bg-rose-500/15 px-4 py-2 text-xs text-rose-300">{error}</div>
        )}

        <div className="flex-1 overflow-y-auto p-3">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-zinc-800 text-zinc-400">
                <th className="py-1 pr-2">Original</th>
                <th className="py-1 pr-2">New Name</th>
                <th className="py-1">Status</th>
              </tr>
            </thead>
            <tbody>
              {preview.map((item) => (
                <tr key={item.source_path} className="border-b border-zinc-800/60">
                  <td className="py-1 pr-2 font-mono text-zinc-400">{item.old_name}</td>
                  <td className="py-1 pr-2 font-mono text-zinc-100">{item.new_name}</td>
                  <td className="py-1">
                    {item.conflict ? (
                      <span className="inline-flex items-center gap-1 text-rose-400">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {item.conflict}
                      </span>
                    ) : item.unchanged ? (
                      <span className="text-zinc-500">Unchanged</span>
                    ) : (
                      <span className="text-emerald-400">Ready</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end gap-2 border-t border-zinc-800 px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={hasConflict || Boolean(error)}
            onClick={() => void handleApply()}
            className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
          >
            Apply Rename
          </button>
        </div>
      </div>
    </div>
  );
};
