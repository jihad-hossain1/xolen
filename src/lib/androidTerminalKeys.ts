export interface TerminalKeyDef {
  id: string;
  label: string;
  /** Raw VT100/ANSI sequence to write to PTY. Undefined for sticky modifiers. */
  sequence?: string;
  modifier?: "ctrl" | "alt";
  description?: string;
}

export interface TerminalFontOption {
  id: string;
  label: string;
  cssFamily: string;
}

export const MIN_TERMINAL_FONT_SIZE = 8;
export const MAX_TERMINAL_FONT_SIZE = 28;
export const DEFAULT_ANDROID_FONT_SIZE = 12;

export const TERMINAL_FONT_FAMILIES: TerminalFontOption[] = [
  {
    id: "source-code-pro",
    label: "Source Code Pro Medium",
    cssFamily: '"Source Code Pro", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  {
    id: "dejavu-sans-mono",
    label: "DejaVu Sans Mono",
    cssFamily: '"DejaVu Sans Mono", "Droid Sans Mono", ui-monospace, monospace',
  },
  {
    id: "ubuntu-mono",
    label: "Ubuntu Mono",
    cssFamily: '"Ubuntu Mono", ui-monospace, SFMono-Regular, monospace',
  },
  {
    id: "pt-mono",
    label: "PT Mono",
    cssFamily: '"PT Mono", ui-monospace, SFMono-Regular, monospace',
  },
  {
    id: "cascadia-code",
    label: "Cascadia Code",
    cssFamily: '"Cascadia Code", "Cascadia Mono", ui-monospace, Consolas, monospace',
  },
  {
    id: "fira-code",
    label: "FiraCode",
    cssFamily: '"Fira Code", "FiraCode", ui-monospace, monospace',
  },
  {
    id: "jetbrains-mono",
    label: "JetBrains Mono",
    cssFamily: '"JetBrains Mono", "Fira Code", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  },
  {
    id: "meslo",
    label: "Meslo",
    cssFamily: '"MesloLGS NF", "Meslo LG S", Menlo, ui-monospace, monospace',
  },
];

export const DEFAULT_FONT_FAMILY_ID = "jetbrains-mono";

export const ALL_TERMINAL_KEYS: TerminalKeyDef[] = [
  // Primary controls & sticky modifiers
  { id: "shift_tab", label: "shift+tab", sequence: "\x1b[Z", description: "Reverse tab" },
  { id: "esc", label: "esc", sequence: "\x1b", description: "Escape" },
  { id: "ctrl", label: "ctrl", modifier: "ctrl", description: "Sticky Ctrl (double-tap to lock)" },
  { id: "alt", label: "alt", modifier: "alt", description: "Sticky Alt (double-tap to lock)" },
  { id: "tab", label: "tab", sequence: "\t", description: "Tab" },

  // Arrows
  { id: "left", label: "←", sequence: "\x1b[D", description: "Arrow Left" },
  { id: "up", label: "↑", sequence: "\x1b[A", description: "Arrow Up" },
  { id: "down", label: "↓", sequence: "\x1b[B", description: "Arrow Down" },
  { id: "right", label: "→", sequence: "\x1b[C", description: "Arrow Right" },

  // tmux macros
  { id: "tmux_vsplit", label: "ctrl+B, %", sequence: "\x02%", description: "tmux split vertically" },
  { id: "tmux_hsplit", label: 'ctrl+B, "', sequence: '\x02"', description: "tmux split horizontally" },
  { id: "tmux_next", label: "ctrl+B, O", sequence: "\x02o", description: "tmux next pane" },
  { id: "tmux_kill", label: "ctrl+B, X", sequence: "\x02x", description: "tmux kill pane" },

  // Navigation
  { id: "ins", label: "ins", sequence: "\x1b[2~", description: "Insert" },
  { id: "del", label: "del", sequence: "\x1b[3~", description: "Delete" },
  { id: "home", label: "home", sequence: "\x1b[H", description: "Home" },
  { id: "pgup", label: "pgUp", sequence: "\x1b[5~", description: "Page Up" },
  { id: "pgdn", label: "pgDn", sequence: "\x1b[6~", description: "Page Down" },
  { id: "end", label: "end", sequence: "\x1b[F", description: "End" },

  // Symbols row 1
  { id: "sym_slash", label: "/", sequence: "/" },
  { id: "sym_backslash", label: "\\", sequence: "\\" },
  { id: "sym_qmark", label: "?", sequence: "?" },
  { id: "sym_dash", label: "-", sequence: "-" },
  { id: "sym_pipe", label: "|", sequence: "|" },
  { id: "sym_colon", label: ":", sequence: ":" },
  { id: "sym_semi", label: ";", sequence: ";" },
  { id: "sym_bang", label: "!", sequence: "!" },

  // Symbols row 2
  { id: "sym_tilde", label: "~", sequence: "~" },
  { id: "sym_at", label: "@", sequence: "@" },
  { id: "sym_dollar", label: "$", sequence: "$" },
  { id: "sym_star", label: "*", sequence: "*" },
  { id: "sym_caret", label: "^", sequence: "^" },
  { id: "sym_percent", label: "%", sequence: "%" },
  { id: "sym_eq", label: "=", sequence: "=" },
  { id: "sym_backtick", label: "`", sequence: "`" },

  // Brackets row
  { id: "sym_lt", label: "<", sequence: "<" },
  { id: "sym_gt", label: ">", sequence: ">" },
  { id: "sym_lparen", label: "(", sequence: "(" },
  { id: "sym_rparen", label: ")", sequence: ")" },
  { id: "sym_lbrace", label: "{", sequence: "{" },
  { id: "sym_rbrace", label: "}", sequence: "}" },
  { id: "sym_lbrack", label: "[", sequence: "[" },
  { id: "sym_rbrack", label: "]", sequence: "]" },

  // Function keys F1-F12
  { id: "f1", label: "F1", sequence: "\x1bOP" },
  { id: "f2", label: "F2", sequence: "\x1bOQ" },
  { id: "f3", label: "F3", sequence: "\x1bOR" },
  { id: "f4", label: "F4", sequence: "\x1bOS" },
  { id: "f5", label: "F5", sequence: "\x1b[15~" },
  { id: "f6", label: "F6", sequence: "\x1b[17~" },
  { id: "f7", label: "F7", sequence: "\x1b[18~" },
  { id: "f8", label: "F8", sequence: "\x1b[19~" },
  { id: "f9", label: "F9", sequence: "\x1b[20~" },
  { id: "f10", label: "F10", sequence: "\x1b[21~" },
  { id: "f11", label: "F11", sequence: "\x1b[23~" },
  { id: "f12", label: "F12", sequence: "\x1b[24~" },

  // Readline / Ctrl shortcuts
  { id: "ctrl_undo", label: "^_", sequence: "\x1f", description: "Undo (Ctrl+_)" },
  { id: "ctrl_w", label: "^W", sequence: "\x17", description: "Delete previous word (Ctrl+W)" },
  { id: "ctrl_r", label: "^R", sequence: "\x12", description: "Reverse search (Ctrl+R)" },
  { id: "ctrl_xx", label: "^XX", sequence: "\x18\x18", description: "Toggle cursor position (Ctrl+X Ctrl+X)" },
];

export const TERMINAL_KEY_MAP: Record<string, TerminalKeyDef> = Object.fromEntries(
  ALL_TERMINAL_KEYS.map((k) => [k.id, k]),
);

export const DEFAULT_QUICK_BAR_KEY_IDS: string[] = [
  "shift_tab",
  "esc",
  "ctrl",
  "left",
  "up",
  "down",
  "right",
  "tmux_vsplit",
  "tmux_hsplit",
  "tmux_next",
  "tmux_kill",
  "alt",
  "tab",
  "home",
  "end",
  "pgup",
  "pgdn",
];

/**
 * Applies sticky Ctrl and/or Alt modifiers to a single character or input string
 * coming from a soft keyboard or extended key pad.
 */
export function applyStickyModifiers(
  input: string,
  ctrlActive: boolean,
  altActive: boolean,
): string {
  if (!input || (!ctrlActive && !altActive)) return input;

  let result = input;

  if (ctrlActive && input.length === 1) {
    const code = input.charCodeAt(0);
    if (code >= 0x61 && code <= 0x7a) {
      // a-z -> 0x01..0x1a
      result = String.fromCharCode(code - 0x60);
    } else if (code >= 0x41 && code <= 0x5a) {
      // A-Z -> 0x01..0x1a
      result = String.fromCharCode(code - 0x40);
    } else if (input === "[" || input === "3") {
      result = "\x1b";
    } else if (input === "\\" || input === "4") {
      result = "\x1c";
    } else if (input === "]" || input === "5") {
      result = "\x1d";
    } else if (input === "^" || input === "6") {
      result = "\x1e";
    } else if (input === "_" || input === "7" || input === "/") {
      result = "\x1f";
    } else if (input === " " || input === "@" || input === "2") {
      result = "\x00";
    }
  }

  if (altActive) {
    result = `\x1b${result}`;
  }

  return result;
}

export function clampTerminalFontSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_ANDROID_FONT_SIZE;
  return Math.max(
    MIN_TERMINAL_FONT_SIZE,
    Math.min(MAX_TERMINAL_FONT_SIZE, Math.round(size)),
  );
}

export function getTerminalFontOption(fontId?: string | null): TerminalFontOption {
  return (
    TERMINAL_FONT_FAMILIES.find((f) => f.id === fontId) ??
    TERMINAL_FONT_FAMILIES.find((f) => f.id === DEFAULT_FONT_FAMILY_ID) ??
    TERMINAL_FONT_FAMILIES[0]
  );
}

export interface AndroidTerminalPrefs {
  fontSize: number;
  fontFamilyId: string;
  quickBarKeyIds: string[];
  recentCommands: string[];
}

const PREFS_STORAGE_KEY = "xolen.android.terminal.prefs.v1";
const LEGACY_PREFS_STORAGE_KEY = "xplorar.android.terminal.prefs.v1";
const MAX_RECENT_COMMANDS = 40;

export function defaultAndroidTerminalPrefs(): AndroidTerminalPrefs {
  return {
    fontSize: DEFAULT_ANDROID_FONT_SIZE,
    fontFamilyId: DEFAULT_FONT_FAMILY_ID,
    quickBarKeyIds: [...DEFAULT_QUICK_BAR_KEY_IDS],
    recentCommands: [],
  };
}

export function sanitizeAndroidTerminalPrefs(raw: unknown): AndroidTerminalPrefs {
  const def = defaultAndroidTerminalPrefs();
  if (!raw || typeof raw !== "object") return def;
  const obj = raw as Record<string, unknown>;

  const fontSize =
    typeof obj.fontSize === "number"
      ? clampTerminalFontSize(obj.fontSize)
      : def.fontSize;

  const fontFamilyId =
    typeof obj.fontFamilyId === "string" &&
    TERMINAL_FONT_FAMILIES.some((f) => f.id === obj.fontFamilyId)
      ? obj.fontFamilyId
      : def.fontFamilyId;

  const quickBarKeyIds = Array.isArray(obj.quickBarKeyIds)
    ? Array.from(
        new Set(
          obj.quickBarKeyIds.filter(
            (id): id is string =>
              typeof id === "string" && Boolean(TERMINAL_KEY_MAP[id]),
          ),
        ),
      )
    : def.quickBarKeyIds;

  const recentCommands = Array.isArray(obj.recentCommands)
    ? obj.recentCommands
        .filter((c): c is string => typeof c === "string" && c.trim().length > 0)
        .slice(0, MAX_RECENT_COMMANDS)
    : [];

  return {
    fontSize,
    fontFamilyId,
    quickBarKeyIds:
      quickBarKeyIds.length > 0 ? quickBarKeyIds : def.quickBarKeyIds,
    recentCommands,
  };
}

export function loadAndroidTerminalPrefs(): AndroidTerminalPrefs {
  try {
    const raw =
      window.localStorage.getItem(PREFS_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_PREFS_STORAGE_KEY);
    if (!raw) return defaultAndroidTerminalPrefs();
    return sanitizeAndroidTerminalPrefs(JSON.parse(raw));
  } catch {
    return defaultAndroidTerminalPrefs();
  }
}

export function saveAndroidTerminalPrefs(prefs: AndroidTerminalPrefs): void {
  try {
    window.localStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify(sanitizeAndroidTerminalPrefs(prefs)),
    );
  } catch {
    // Ignore storage quota / private-mode errors
  }
}

export function pushRecentCommand(
  list: string[],
  command: string,
): string[] {
  const trimmed = command.trim();
  if (!trimmed) return list;
  const next = [trimmed, ...list.filter((c) => c !== trimmed)];
  return next.slice(0, MAX_RECENT_COMMANDS);
}
