import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { getFilenameStemRange } from "../../lib/promptSelection";

interface PromptDialogProps {
  title: string;
  label: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  selectMode?: "stem" | "all";
  checkboxLabel?: string;
  checkboxDefault?: boolean;
  onConfirm: (value: string, checked?: boolean) => void;
  onClose: () => void;
}

export const PromptDialog: React.FC<PromptDialogProps> = ({
  title,
  label,
  initialValue = "",
  placeholder,
  confirmLabel = "Confirm",
  selectMode = "all",
  checkboxLabel,
  checkboxDefault = false,
  onConfirm,
  onClose,
}) => {
  const [value, setValue] = useState(initialValue);
  const [checked, setChecked] = useState(checkboxDefault);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValue(initialValue);
  }, [initialValue]);

  useEffect(() => {
    setChecked(checkboxDefault);
  }, [checkboxDefault]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    if (initialValue) {
      if (selectMode === "stem") {
        const [start, end] = getFilenameStemRange(initialValue);
        el.setSelectionRange(start, end);
      } else {
        el.select();
      }
    }
  }, [initialValue, selectMode]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!value.trim()) return;
    onConfirm(value.trim(), checked);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5">
          <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3 p-4">
          <label className="block text-xs text-zinc-400">
            {label}
            <input
              ref={inputRef}
              autoFocus
              type="text"
              value={value}
              placeholder={placeholder}
              onChange={(e) => setValue(e.target.value)}
              className="mt-1.5 w-full rounded border border-zinc-700 bg-zinc-950 px-3 py-1.5 text-sm text-zinc-100 outline-none focus:border-amber-500"
            />
          </label>

          {checkboxLabel && (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={checked}
                onChange={(e) => setChecked(e.target.checked)}
                className="h-3.5 w-3.5 accent-amber-500"
              />
              <span>{checkboxLabel}</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
            >
              {confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
