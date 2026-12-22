import React, { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Braces,
  Check,
  ChevronDown,
  ChevronLeft,
  Clock,
  KeyRound,
  Keyboard,
  LayoutGrid,
  Minus,
  Move,
  Palette,
  Paperclip,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  ALL_TERMINAL_KEYS,
  clampTerminalFontSize,
  DEFAULT_QUICK_BAR_KEY_IDS,
  getTerminalFontOption,
  TERMINAL_FONT_FAMILIES,
  TERMINAL_KEY_MAP,
  type AndroidTerminalPrefs,
  type TerminalKeyDef,
} from "../../lib/androidTerminalKeys";
import type { SshSnippet } from "../../types/vfs";

export interface AndroidSessionPill {
  id: string;
  title: string;
  osBadge: string;
  hasPassword?: boolean;
}

type DockTab = "keys" | "snippets" | "history" | "appearance";
type StickyMode = "off" | "armed" | "locked";

interface AndroidTerminalDockProps {
  sessions: AndroidSessionPill[];
  activeSessionId: string;
  onBackToVaults: () => void;
  onSelectSession: (id: string) => void;
  onCloseSession: (id: string) => void;
  onNewSession: () => void;
  onOpenSftp: () => void;
  onOpenThemePicker: () => void;
  activeThemeName: string;
  snippets: SshSnippet[];
  hasHostPassword: boolean;
  onSendHostPassword: () => void;
  onSendData: (data: string) => void;
  onRecordCommand: (command: string) => void;
  onFocusTerminal: () => void;
  ctrlMode: StickyMode;
  altMode: StickyMode;
  onTapModifier: (mod: "ctrl" | "alt") => void;
  touchCursorMode: boolean;
  onToggleTouchCursor: () => void;
  prefs: AndroidTerminalPrefs;
  onUpdatePrefs: (next: AndroidTerminalPrefs) => void;
}

const KEY_GRID_ROWS: Array<{ left: string[]; right: string[] }> = [
  { left: ["shift_tab", "esc", "ctrl"], right: ["left", "up", "down", "right"] },
  { left: ["tmux_vsplit", "tmux_hsplit"], right: ["tmux_next", "tmux_kill"] },
  { left: ["alt", "tab", "ins", "del"], right: ["home", "pgup", "pgdn", "end"] },
  {
    left: ["sym_slash", "sym_backslash", "sym_qmark", "sym_dash"],
    right: ["sym_pipe", "sym_colon", "sym_semi", "sym_bang"],
  },
  {
    left: ["sym_tilde", "sym_at", "sym_dollar", "sym_star"],
    right: ["sym_caret", "sym_percent", "sym_eq", "sym_backtick"],
  },
  {
    left: ["sym_lt", "sym_gt", "sym_lparen", "sym_rparen"],
    right: ["sym_lbrace", "sym_rbrace", "sym_lbrack", "sym_rbrack"],
  },
  { left: ["f1", "f2", "f3", "f4"], right: ["f5", "f6", "f7", "f8"] },
  { left: ["f9", "f10", "f11", "f12"], right: ["ctrl_undo", "ctrl_w", "ctrl_r", "ctrl_xx"] },
];

export const AndroidTerminalDock: React.FC<AndroidTerminalDockProps> = ({
  sessions,
  activeSessionId,
  onBackToVaults,
  onSelectSession,
  onCloseSession,
  onNewSession,
  onOpenSftp,
  onOpenThemePicker,
  activeThemeName,
  snippets,
  hasHostPassword,
  onSendHostPassword,
  onSendData,
  onRecordCommand,
  onFocusTerminal,
  ctrlMode,
  altMode,
  onTapModifier,
  touchCursorMode,
  onToggleTouchCursor,
  prefs,
  onUpdatePrefs,
}) => {
  const [expanded, setExpanded] = useState(false);
  const [dockTab, setDockTab] = useState<DockTab>("keys");
  const [customizing, setCustomizing] = useState(false);
  const [showQuickActions, setShowQuickActions] = useState(false);
  const [showFontMenu, setShowFontMenu] = useState(false);
  const [snippetAutoRun, setSnippetAutoRun] = useState(true);

  const currentFont = getTerminalFontOption(prefs.fontFamilyId);

  const triggerKey = (key: TerminalKeyDef) => {
    if (key.modifier) {
      onTapModifier(key.modifier);
      return;
    }
    if (key.sequence !== undefined) {
      onSendData(key.sequence);
    }
  };

  const modifierClass = (mod?: "ctrl" | "alt"): string => {
    if (!mod) return "";
    const mode = mod === "ctrl" ? ctrlMode : altMode;
    if (mode === "locked") {
      return "border-amber-400 bg-amber-500 text-zinc-950 font-bold";
    }
    if (mode === "armed") {
      return "border-amber-400/80 bg-amber-500/25 text-amber-300 font-semibold";
    }
    return "";
  };

  const handlePasteClipboard = async () => {
    setShowQuickActions(false);
    try {
      const text = await navigator.clipboard.readText();
      if (text) onSendData(text);
    } catch {
      // Clipboard API may require user gesture/permission on Android WebView
    }
  };

  const handleKeyButton = () => {
    if (hasHostPassword) {
      onSendHostPassword();
    } else {
      setExpanded(true);
      setDockTab("snippets");
    }
  };

  const toggleQuickBarKey = (keyId: string) => {
    const exists = prefs.quickBarKeyIds.includes(keyId);
    const nextIds = exists
      ? prefs.quickBarKeyIds.filter((id) => id !== keyId)
      : [...prefs.quickBarKeyIds, keyId];
    onUpdatePrefs({
      ...prefs,
      quickBarKeyIds: nextIds.length > 0 ? nextIds : [...DEFAULT_QUICK_BAR_KEY_IDS],
    });
  };

  const moveQuickBarKey = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= prefs.quickBarKeyIds.length) return;
    const next = [...prefs.quickBarKeyIds];
    [next[index], next[target]] = [next[target], next[index]];
    onUpdatePrefs({ ...prefs, quickBarKeyIds: next });
  };

  const setFontSize = (nextSize: number) => {
    onUpdatePrefs({
      ...prefs,
      fontSize: clampTerminalFontSize(nextSize),
    });
  };

  return (
    <div className="relative flex shrink-0 flex-col border-t border-zinc-800 bg-zinc-950 text-zinc-100 select-none">
      {/* Quick Actions Popover (✨) */}
      {showQuickActions && (
        <div className="absolute bottom-full left-2 z-30 mb-1.5 w-48 rounded-lg border border-zinc-700 bg-zinc-900 p-1 text-xs shadow-2xl">
          <button
            type="button"
            onClick={() => void handlePasteClipboard()}
            className="flex w-full items-center justify-between rounded px-2.5 py-2 text-left text-zinc-200 hover:bg-zinc-800"
          >
            <span>Paste Clipboard</span>
            <span className="font-mono text-[10px] text-zinc-500">paste</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowQuickActions(false);
              onSendData("\x03");
            }}
            className="flex w-full items-center justify-between rounded px-2.5 py-2 text-left text-zinc-200 hover:bg-zinc-800"
          >
            <span>Interrupt</span>
            <span className="font-mono text-[10px] text-amber-400">Ctrl+C</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowQuickActions(false);
              onSendData("clear\n");
              onRecordCommand("clear");
            }}
            className="flex w-full items-center justify-between rounded px-2.5 py-2 text-left text-zinc-200 hover:bg-zinc-800"
          >
            <span>Clear Screen</span>
            <span className="font-mono text-[10px] text-zinc-500">clear</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowQuickActions(false);
              onSendData("\x04");
            }}
            className="flex w-full items-center justify-between rounded px-2.5 py-2 text-left text-zinc-200 hover:bg-zinc-800"
          >
            <span>Send EOF / Exit</span>
            <span className="font-mono text-[10px] text-zinc-500">Ctrl+D</span>
          </button>
        </div>
      )}

      {/* Row 1: Compact Mobile Session Pill Bar (Screenshots 1 & 2) */}
      <div className="flex items-center gap-1.5 px-2 py-1.5">
        <button
          type="button"
          onClick={onBackToVaults}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-900 text-amber-400 active:bg-zinc-800"
          title="Back to Hosts"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {sessions.map((s) => {
            const isAct = s.id === activeSessionId;
            return (
              <div
                key={s.id}
                onClick={() => onSelectSession(s.id)}
                className={`flex h-8 min-w-[140px] max-w-[240px] shrink-0 cursor-pointer items-center justify-between gap-2 rounded-full border px-3 text-xs transition ${
                  isAct
                    ? "border-amber-500/50 bg-amber-500/15 font-semibold text-amber-300"
                    : "border-zinc-800 bg-zinc-900 text-zinc-400"
                }`}
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="rounded bg-zinc-800/90 px-1 py-0.5 font-mono text-[9px] font-bold text-amber-300">
                    {s.osBadge}
                  </span>
                  <span className="truncate">{s.title}</span>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseSession(s.id);
                  }}
                  className="rounded-full p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                  title="Close session"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onNewSession}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-700/80 bg-zinc-900 text-amber-400 active:bg-zinc-800"
          title="New SSH session"
        >
          <Plus className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => {
            setShowQuickActions(false);
            setShowFontMenu(false);
            setExpanded((v) => !v);
          }}
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border transition ${
            expanded
              ? "border-amber-500 bg-amber-500/20 text-amber-300"
              : "border-zinc-700/80 bg-zinc-900 text-amber-400 active:bg-zinc-800"
          }`}
          title={expanded ? "Collapse extended keyboard" : "Open extended keyboard & tools"}
        >
          <Keyboard className="h-4 w-4" />
        </button>
      </div>

      {/* Row 2 (Compact mode): Horizontally Scrollable Quick-Key Strip */}
      {!expanded && (
        <div className="flex items-center gap-1 overflow-x-auto border-t border-zinc-800/80 bg-zinc-900/80 px-2 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            type="button"
            onClick={() => setShowQuickActions((v) => !v)}
            className={`flex h-8 w-9 shrink-0 items-center justify-center rounded-md border text-amber-400 ${
              showQuickActions
                ? "border-amber-500 bg-amber-500/20"
                : "border-zinc-800 bg-zinc-950/70 active:bg-zinc-800"
            }`}
            title="Quick actions (Paste, Ctrl+C, Clear)"
          >
            <Sparkles className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={handleKeyButton}
            className="flex h-8 w-9 shrink-0 items-center justify-center rounded-md border border-zinc-800 bg-zinc-950/70 text-amber-400 active:bg-zinc-800"
            title={hasHostPassword ? "Send saved host password" : "Open Snippets"}
          >
            <KeyRound className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleTouchCursor}
            className={`flex h-8 w-9 shrink-0 items-center justify-center rounded-md border ${
              touchCursorMode
                ? "border-amber-500 bg-amber-500/25 text-amber-300"
                : "border-zinc-800 bg-zinc-950/70 text-amber-400 active:bg-zinc-800"
            }`}
            title="Toggle touch-drag arrow cursor mode"
          >
            <Move className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onOpenSftp}
            className="flex h-8 w-9 shrink-0 items-center justify-center rounded-md border border-zinc-800 bg-zinc-950/70 text-amber-400 active:bg-zinc-800"
            title="Open SFTP file transfer for this host"
          >
            <Paperclip className="h-4 w-4" />
          </button>

          <div className="mx-0.5 h-5 w-px shrink-0 bg-zinc-800" />

          {prefs.quickBarKeyIds.map((keyId) => {
            const key = TERMINAL_KEY_MAP[keyId];
            if (!key) return null;
            return (
              <button
                key={key.id}
                type="button"
                onClick={() => triggerKey(key)}
                className={`h-8 shrink-0 rounded-md border border-zinc-800 bg-zinc-950/70 px-2.5 font-mono text-xs text-amber-300 active:bg-zinc-800 ${modifierClass(
                  key.modifier,
                )}`}
                title={key.description ?? key.label}
              >
                {key.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Expanded Mobile Dock (Screenshots 3 & 4) */}
      {expanded && (
        <div className="flex flex-col border-t border-zinc-800 bg-zinc-900/95">
          {/* Tab Content Area */}
          <div className="max-h-[46vh] overflow-y-auto p-2">
            {/* TAB 1: Extended Key Grid / Customize */}
            {dockTab === "keys" && !customizing && (
              <div className="space-y-1.5">
                {/* Top Row: Customize (left) + 4 Quick Icons (right) */}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCustomizing(true)}
                    className="flex h-9 items-center justify-center gap-1.5 rounded-md border border-zinc-700/80 bg-zinc-800/80 text-xs font-medium text-zinc-200 active:bg-zinc-700"
                  >
                    <Settings className="h-3.5 w-3.5 text-zinc-400" />
                    Customize
                  </button>
                  <div className="grid grid-cols-4 gap-1">
                    <button
                      type="button"
                      onClick={() => setShowQuickActions((v) => !v)}
                      className={`flex h-9 items-center justify-center rounded-md border ${
                        showQuickActions
                          ? "border-amber-500 bg-amber-500/20 text-amber-300"
                          : "border-zinc-700/80 bg-zinc-800/80 text-zinc-200 active:bg-zinc-700"
                      }`}
                      title="Quick actions"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleKeyButton}
                      className="flex h-9 items-center justify-center rounded-md border border-zinc-700/80 bg-zinc-800/80 text-zinc-200 active:bg-zinc-700"
                      title={hasHostPassword ? "Send saved password" : "Snippets"}
                    >
                      <KeyRound className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={onToggleTouchCursor}
                      className={`flex h-9 items-center justify-center rounded-md border ${
                        touchCursorMode
                          ? "border-amber-500 bg-amber-500/25 text-amber-300"
                          : "border-zinc-700/80 bg-zinc-800/80 text-zinc-200 active:bg-zinc-700"
                      }`}
                      title="Touch cursor pad"
                    >
                      <Move className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={onOpenSftp}
                      className="flex h-9 items-center justify-center rounded-md border border-zinc-700/80 bg-zinc-800/80 text-zinc-200 active:bg-zinc-700"
                      title="SFTP transfer"
                    >
                      <Paperclip className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* 2-Column Extended Key Rows */}
                {KEY_GRID_ROWS.map((row, idx) => (
                  <div key={idx} className="grid grid-cols-2 gap-2">
                    <div
                      className="grid gap-1"
                      style={{
                        gridTemplateColumns: `repeat(${row.left.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {row.left.map((id) => {
                        const k = TERMINAL_KEY_MAP[id];
                        if (!k) return null;
                        return (
                          <button
                            key={k.id}
                            type="button"
                            onClick={() => triggerKey(k)}
                            className={`h-9 truncate rounded-md border border-zinc-700/70 bg-zinc-800/80 px-1 font-mono text-[11px] text-zinc-200 active:bg-zinc-700 ${modifierClass(
                              k.modifier,
                            )}`}
                          >
                            {k.label}
                          </button>
                        );
                      })}
                    </div>
                    <div
                      className="grid gap-1"
                      style={{
                        gridTemplateColumns: `repeat(${row.right.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {row.right.map((id) => {
                        const k = TERMINAL_KEY_MAP[id];
                        if (!k) return null;
                        return (
                          <button
                            key={k.id}
                            type="button"
                            onClick={() => triggerKey(k)}
                            className={`h-9 truncate rounded-md border border-zinc-700/70 bg-zinc-800/80 px-1 font-mono text-[11px] text-zinc-200 active:bg-zinc-700 ${modifierClass(
                              k.modifier,
                            )}`}
                          >
                            {k.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Customize Quick-Key Bar View */}
            {dockTab === "keys" && customizing && (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                  <span className="font-semibold text-zinc-100">
                    Customize Quick-Key Bar
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePrefs({
                          ...prefs,
                          quickBarKeyIds: [...DEFAULT_QUICK_BAR_KEY_IDS],
                        })
                      }
                      className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-300"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomizing(false)}
                      className="rounded bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950"
                    >
                      Done
                    </button>
                  </div>
                </div>

                {/* Active order */}
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    Active Quick Bar Order ({prefs.quickBarKeyIds.length})
                  </div>
                  <div className="max-h-32 space-y-1 overflow-y-auto rounded border border-zinc-800 bg-zinc-950/60 p-1.5">
                    {prefs.quickBarKeyIds.map((id, i) => {
                      const k = TERMINAL_KEY_MAP[id];
                      if (!k) return null;
                      return (
                        <div
                          key={id}
                          className="flex items-center justify-between rounded bg-zinc-900 px-2 py-1"
                        >
                          <span className="font-mono text-zinc-200">{k.label}</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={i === 0}
                              onClick={() => moveQuickBarKey(i, -1)}
                              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 disabled:opacity-30"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={i === prefs.quickBarKeyIds.length - 1}
                              onClick={() => moveQuickBarKey(i, 1)}
                              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 disabled:opacity-30"
                            >
                              <ArrowDown className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleQuickBarKey(id)}
                              className="rounded p-1 text-rose-400 hover:bg-zinc-800"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* All keys toggle chips */}
                <div className="space-y-1">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                    Add / Remove Keys
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {ALL_TERMINAL_KEYS.map((k) => {
                      const active = prefs.quickBarKeyIds.includes(k.id);
                      return (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => toggleQuickBarKey(k.id)}
                          className={`rounded border px-2 py-1 font-mono text-[11px] ${
                            active
                              ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                              : "border-zinc-700 bg-zinc-800 text-zinc-400"
                          }`}
                        >
                          {k.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: Snippets ({}) */}
            {dockTab === "snippets" && (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-200">
                    Saved Snippets ({snippets.length})
                  </span>
                  <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                    <input
                      type="checkbox"
                      checked={snippetAutoRun}
                      onChange={(e) => setSnippetAutoRun(e.target.checked)}
                      className="accent-amber-500"
                    />
                    Run immediately
                  </label>
                </div>
                {snippets.length === 0 ? (
                  <div className="rounded border border-zinc-800 bg-zinc-950/60 p-4 text-center text-zinc-400">
                    No snippets saved yet. Add snippets under Vaults → Snippets.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {snippets.map((sn) => (
                      <button
                        key={sn.id}
                        type="button"
                        onClick={() => {
                          onSendData(snippetAutoRun ? `${sn.command}\n` : sn.command);
                          onRecordCommand(sn.command);
                        }}
                        className="flex w-full flex-col rounded-md border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-left active:bg-zinc-800"
                      >
                        <span className="font-medium text-zinc-100">{sn.label}</span>
                        <span className="truncate font-mono text-[11px] text-amber-300/90">
                          {sn.command}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 3: History (🕒) */}
            {dockTab === "history" && (
              <div className="space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-zinc-200">
                    Recent Commands ({prefs.recentCommands.length})
                  </span>
                  {prefs.recentCommands.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePrefs({ ...prefs, recentCommands: [] })
                      }
                      className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300"
                    >
                      <Trash2 className="h-3 w-3" />
                      Clear
                    </button>
                  )}
                </div>
                {prefs.recentCommands.length === 0 ? (
                  <div className="rounded border border-zinc-800 bg-zinc-950/60 p-4 text-center text-zinc-400">
                    Commands sent from snippets or quick actions will appear here.
                  </div>
                ) : (
                  <div className="space-y-1">
                    {prefs.recentCommands.map((cmd, idx) => (
                      <div
                        key={`${cmd}-${idx}`}
                        className="flex items-center justify-between gap-2 rounded-md border border-zinc-800 bg-zinc-950/70 px-2.5 py-1.5"
                      >
                        <button
                          type="button"
                          onClick={() => onSendData(`${cmd}\n`)}
                          className="min-w-0 flex-1 truncate text-left font-mono text-[11px] text-zinc-200 active:text-amber-300"
                          title="Tap to run"
                        >
                          {cmd}
                        </button>
                        <button
                          type="button"
                          onClick={() => onSendData(cmd)}
                          className="shrink-0 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300"
                        >
                          Insert
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TAB 4: Appearance (🎨 — Screenshot 4: Font Size, Font Family, Theme) */}
            {dockTab === "appearance" && (
              <div className="relative space-y-3 py-1 text-xs">
                {/* Font family popup selector (matching Screenshot 4) */}
                {showFontMenu && (
                  <div className="rounded-xl border border-zinc-700 bg-zinc-900 p-1 shadow-2xl">
                    {TERMINAL_FONT_FAMILIES.map((f) => {
                      const active = f.id === currentFont.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            onUpdatePrefs({ ...prefs, fontFamilyId: f.id });
                            setShowFontMenu(false);
                          }}
                          style={{ fontFamily: f.cssFamily }}
                          className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm ${
                            active
                              ? "bg-amber-500/20 text-amber-300"
                              : "text-zinc-200 hover:bg-zinc-800"
                          }`}
                        >
                          <span>{f.label}</span>
                          {active && <Check className="h-4 w-4 text-amber-400" />}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Font size stepper + Font family dropdown row */}
                <div className="flex items-center gap-2">
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setFontSize(prefs.fontSize - 1)}
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-200 active:bg-zinc-700"
                      title="Decrease font size"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <div className="flex h-10 w-11 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-950 font-mono text-sm font-semibold text-zinc-100">
                      {prefs.fontSize}
                    </div>
                    <button
                      type="button"
                      onClick={() => setFontSize(prefs.fontSize + 1)}
                      className="flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-200 active:bg-zinc-700"
                      title="Increase font size"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowFontMenu((v) => !v)}
                    style={{ fontFamily: currentFont.cssFamily }}
                    className="flex h-10 min-w-0 flex-1 items-center justify-between gap-2 rounded-lg border border-zinc-700 bg-zinc-800 px-3 text-left text-xs text-zinc-100 active:bg-zinc-700"
                  >
                    <span className="truncate">{currentFont.label}</span>
                    <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" />
                  </button>
                </div>

                {/* Color Theme picker shortcut */}
                <button
                  type="button"
                  onClick={onOpenThemePicker}
                  className="flex w-full items-center justify-between rounded-lg border border-zinc-700 bg-zinc-800/80 px-3 py-2.5 text-zinc-200 active:bg-zinc-700"
                >
                  <span className="flex items-center gap-2 font-medium">
                    <Palette className="h-4 w-4 text-amber-400" />
                    Color Theme
                  </span>
                  <span className="font-mono text-[11px] text-amber-300">
                    {activeThemeName}
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* Bottom 5-Tab Navigation Bar (Screenshot 3) */}
          <div className="grid grid-cols-5 border-t border-zinc-800 bg-zinc-950 px-2 py-1.5">
            <button
              type="button"
              onClick={() => {
                setDockTab("keys");
                setShowFontMenu(false);
              }}
              className={`flex h-9 items-center justify-center rounded-lg ${
                dockTab === "keys"
                  ? "bg-amber-500/20 text-amber-300"
                  : "text-zinc-400 active:bg-zinc-800"
              }`}
              title="Extended Keyboard"
            >
              <LayoutGrid className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setDockTab("snippets");
                setCustomizing(false);
                setShowFontMenu(false);
              }}
              className={`flex h-9 items-center justify-center rounded-lg ${
                dockTab === "snippets"
                  ? "bg-amber-500/20 text-amber-300"
                  : "text-zinc-400 active:bg-zinc-800"
              }`}
              title="Snippets"
            >
              <Braces className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setDockTab("history");
                setCustomizing(false);
                setShowFontMenu(false);
              }}
              className={`flex h-9 items-center justify-center rounded-lg ${
                dockTab === "history"
                  ? "bg-amber-500/20 text-amber-300"
                  : "text-zinc-400 active:bg-zinc-800"
              }`}
              title="Command History"
            >
              <Clock className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setDockTab("appearance");
                setCustomizing(false);
              }}
              className={`flex h-9 items-center justify-center rounded-lg ${
                dockTab === "appearance"
                  ? "bg-amber-500/20 text-amber-300"
                  : "text-zinc-400 active:bg-zinc-800"
              }`}
              title="Font & Theme"
            >
              <Palette className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                setCustomizing(false);
                setShowFontMenu(false);
                onFocusTerminal();
              }}
              className="flex h-9 items-center justify-center rounded-lg text-zinc-400 active:bg-zinc-800"
              title="Switch to Android Keyboard"
            >
              <Keyboard className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
