import React, { useMemo, useState } from "react";
import { Check, Palette, X } from "lucide-react";
import {
  DEFAULT_TERMINAL_THEME_ID,
  getTerminalTheme,
  TERMINAL_THEMES,
} from "../../lib/terminalThemes";

interface TerminalThemePickerModalProps {
  title: string;
  initialThemeId?: string | null;
  onPreview?: (themeId: string) => void;
  onApply: (themeId: string) => void;
  onClose: () => void;
}

export const TerminalThemePickerModal: React.FC<TerminalThemePickerModalProps> = ({
  title,
  initialThemeId,
  onPreview,
  onApply,
  onClose,
}) => {
  const startingId = getTerminalTheme(initialThemeId || DEFAULT_TERMINAL_THEME_ID).id;
  const [selectedId, setSelectedId] = useState(startingId);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "dark" | "light">("all");

  const activeId = hoveredId ?? selectedId;
  const activeDef = useMemo(() => getTerminalTheme(activeId), [activeId]);
  const t = activeDef.theme;

  const visibleThemes = useMemo(() => {
    if (filter === "dark") return TERMINAL_THEMES.filter((x) => !x.isLight);
    if (filter === "light") return TERMINAL_THEMES.filter((x) => x.isLight);
    return TERMINAL_THEMES;
  }, [filter]);

  const handleSelect = (id: string) => {
    setSelectedId(id);
    onPreview?.(id);
  };

  const handleHover = (id: string | null) => {
    setHoveredId(id);
    onPreview?.(id ?? selectedId);
  };

  const handleCancel = () => {
    onPreview?.(startingId);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-3 sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleCancel();
      }}
    >
      <div className="flex h-[82vh] max-h-[680px] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900 text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 bg-zinc-950/70 px-4 py-3">
          <div className="flex items-center gap-2">
            <Palette className="h-4 w-4 text-amber-400" />
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">Select Color Theme</h3>
              <p className="text-[11px] text-zinc-400">{title}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-md border border-zinc-700 bg-zinc-950 p-0.5 text-[11px]">
              {(["all", "dark", "light"] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`rounded px-2.5 py-0.5 capitalize ${
                    filter === f
                      ? "bg-zinc-800 font-semibold text-amber-300"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleCancel}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Split Body: Left Theme List | Right Live Preview */}
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          {/* Theme List */}
          <div className="flex max-h-56 w-full shrink-0 flex-col gap-1 overflow-y-auto border-b border-zinc-800 bg-zinc-950/40 p-2.5 md:max-h-none md:w-72 md:border-r md:border-b-0">
            {visibleThemes.map((item) => {
              const isSelected = selectedId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => handleHover(item.id)}
                  onMouseLeave={() => handleHover(null)}
                  onClick={() => handleSelect(item.id)}
                  className={`flex w-full items-center gap-3 rounded-lg border px-2.5 py-2 text-left text-xs transition ${
                    isSelected
                      ? "border-amber-500/60 bg-amber-500/15 text-amber-200"
                      : "border-transparent text-zinc-200 hover:border-zinc-700 hover:bg-zinc-800/70"
                  }`}
                >
                  <div
                    style={{
                      backgroundColor: item.preview.bg,
                      borderColor: item.preview.border,
                    }}
                    className="flex h-9 w-14 shrink-0 flex-col justify-center gap-1 rounded border px-1.5"
                  >
                    <div
                      style={{ backgroundColor: item.preview.line1 }}
                      className="h-1 w-full rounded-full"
                    />
                    <div className="flex items-center gap-1">
                      <div
                        style={{ backgroundColor: item.preview.accent }}
                        className="h-1 w-3 rounded-full"
                      />
                      <div
                        style={{ backgroundColor: item.preview.line2 }}
                        className="h-1 flex-1 rounded-full"
                      />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{item.name}</div>
                    <div className="text-[10px] text-zinc-400">
                      {item.isLight ? "Light theme" : "Dark theme"}
                    </div>
                  </div>
                  {isSelected && <Check className="h-4 w-4 shrink-0 text-amber-400" />}
                </button>
              );
            })}
          </div>

          {/* Live Sample Terminal Preview */}
          <div className="flex min-h-0 flex-1 flex-col bg-zinc-950/60 p-4">
            <div className="mb-2 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-zinc-100">{activeDef.name}</span>
                <span className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                  {activeDef.isLight ? "Light" : "Dark"}
                </span>
              </div>
              <span className="text-[11px] text-zinc-400">
                Hover or click a theme to preview live
              </span>
            </div>

            <div
              style={{
                backgroundColor: t.background,
                color: t.foreground,
                borderColor: activeDef.preview.border,
              }}
              className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border font-mono text-xs shadow-inner"
            >
              {/* Mock terminal header */}
              <div
                style={{ borderColor: activeDef.preview.border }}
                className="flex items-center justify-between border-b px-3 py-1.5 text-[11px] opacity-80"
              >
                <div className="flex items-center gap-1.5">
                  <span style={{ backgroundColor: t.red }} className="h-2.5 w-2.5 rounded-full" />
                  <span style={{ backgroundColor: t.yellow }} className="h-2.5 w-2.5 rounded-full" />
                  <span style={{ backgroundColor: t.green }} className="h-2.5 w-2.5 rounded-full" />
                  <span className="ml-2">root@unity: ~</span>
                </div>
                <span className="text-[10px]">xterm-256color</span>
              </div>

              {/* Sample Ubuntu / SSH session output */}
              <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3.5 leading-relaxed">
                <div>Welcome to Ubuntu 24.04.4 LTS (GNU/Linux 6.8.0 x86_64)</div>
                <div style={{ color: t.brightBlack }}>
                  Last login: Sun Dec 20 22:58:39 2026 from 157.15.60.245
                </div>
                <div className="pt-1">
                  <span style={{ color: t.green }}>root@unity</span>
                  <span>:</span>
                  <span style={{ color: t.blue }}>~</span>
                  <span># ls -la</span>
                </div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-0.5 sm:grid-cols-3">
                  <span style={{ color: t.blue }}>drwxr-xr-x apps/</span>
                  <span style={{ color: t.cyan }}>lrwxrwxrwx current</span>
                  <span style={{ color: t.green }}>-rwxr-xr-x deploy.sh</span>
                  <span>-rw-r--r-- .env</span>
                  <span style={{ color: t.magenta }}>-rw-r--r-- backup.tar.gz</span>
                  <span style={{ color: t.yellow }}>-rw-r--r-- nginx.conf</span>
                </div>
                <div className="pt-1">
                  <span style={{ color: t.green }}>root@unity</span>
                  <span>:</span>
                  <span style={{ color: t.blue }}>~</span>
                  <span># systemctl status nginx</span>
                </div>
                <div>
                  <span style={{ color: t.green }}>●</span> nginx.service —{" "}
                  <span style={{ color: t.green }}>active (running)</span>
                </div>
                <div style={{ color: t.red }}>
                  WARN: 1 pending security update — run apt list --upgradable
                </div>
                <div className="flex items-center pt-1">
                  <span style={{ color: t.green }}>root@unity</span>
                  <span>:</span>
                  <span style={{ color: t.blue }}>~</span>
                  <span># </span>
                  <span
                    style={{ backgroundColor: t.cursor }}
                    className="ml-0.5 inline-block h-4 w-2 align-middle"
                  />
                </div>
              </div>
            </div>

            {/* Palette Swatches */}
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {[
                { label: "bg", color: t.background },
                { label: "fg", color: t.foreground },
                { label: "red", color: t.red },
                { label: "green", color: t.green },
                { label: "yellow", color: t.yellow },
                { label: "blue", color: t.blue },
                { label: "magenta", color: t.magenta },
                { label: "cyan", color: t.cyan },
                { label: "cursor", color: t.cursor },
              ].map((sw) => (
                <div
                  key={sw.label}
                  className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 text-[10px] text-zinc-400"
                  title={sw.color}
                >
                  <span
                    style={{ backgroundColor: sw.color }}
                    className="h-2.5 w-2.5 rounded-sm border border-zinc-600"
                  />
                  {sw.label}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-zinc-800 bg-zinc-950/70 px-4 py-2.5 text-xs">
          <span className="text-[11px] text-zinc-400">
            Selected: <strong className="text-zinc-100">{getTerminalTheme(selectedId).name}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-700"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onApply(selectedId)}
              className="rounded-md bg-amber-500 px-4 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
            >
              Apply Theme
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
