import React, { useEffect } from "react";
import { AlertTriangle, Trash2, X } from "lucide-react";
import { formatBytes } from "../../lib/format";

export interface ConfirmDeleteItem {
  key: string;
  label: string;
  sublabel?: string;
  sizeBytes?: number;
}

interface ConfirmDeleteDialogProps {
  title: string;
  description?: string;
  confirmLabel: string;
  destructive?: boolean;
  items: ConfirmDeleteItem[];
  totalBytes?: number;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDeleteDialog: React.FC<ConfirmDeleteDialogProps> = ({
  title,
  description,
  confirmLabel,
  destructive = false,
  items,
  totalBytes,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onCancel]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/75 p-4 backdrop-blur-xs"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
          <div className="flex items-center gap-2">
            <AlertTriangle
              className={`h-4 w-4 shrink-0 ${
                destructive ? "text-rose-400" : "text-amber-400"
              }`}
            />
            <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100 disabled:opacity-50"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 text-xs">
          {description && <p className="text-zinc-300">{description}</p>}

          <div className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-950/70 px-3 py-1.5 text-[11px] text-zinc-400">
            <span>
              <strong className="font-mono text-zinc-100">{items.length}</strong>{" "}
              item(s) selected
            </span>
            {typeof totalBytes === "number" && (
              <span className="font-mono font-semibold text-amber-300">
                Total: {formatBytes(totalBytes)}
              </span>
            )}
          </div>

          <div className="max-h-56 divide-y divide-zinc-800/80 overflow-y-auto rounded border border-zinc-800 bg-zinc-950/50">
            {items.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-3 px-3 py-1.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium text-zinc-100">
                    {item.label}
                  </div>
                  {item.sublabel && (
                    <div
                      className="truncate font-mono text-[10px] text-zinc-400"
                      title={item.sublabel}
                    >
                      {item.sublabel}
                    </div>
                  )}
                </div>
                {typeof item.sizeBytes === "number" && (
                  <span className="shrink-0 font-mono text-[11px] text-zinc-300">
                    {formatBytes(item.sizeBytes)}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-950/60 px-4 py-3 text-xs">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded border border-zinc-700 bg-zinc-800 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || items.length === 0}
            onClick={onConfirm}
            className={`flex items-center gap-1.5 rounded px-3.5 py-1.5 font-semibold text-zinc-950 disabled:opacity-50 ${
              destructive
                ? "bg-rose-500 hover:bg-rose-400"
                : "bg-amber-500 hover:bg-amber-400"
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            {busy ? "Working..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
