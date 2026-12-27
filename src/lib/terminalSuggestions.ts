import type { SshSnippet } from "../types/vfs";

export interface CommandUsageEntry {
  count: number;
  lastUsed: number;
}

export type CommandUsageMap = Record<string, CommandUsageEntry>;

export interface TerminalSuggestion {
  text: string;
  /** Suffix to append to the active PTY to complete the current input buffer. */
  remainder: string;
  source: "frequent" | "snippet" | "builtin";
  count?: number;
  label?: string;
}

export const BUILTIN_SSH_COMMANDS: string[] = [
  "ls -lh",
  "ls -a",
  "ls -la",
  "cd ..",
  "pwd",
  "clear",
  "exit",
  "htop",
  "top",
  "df -h",
  "du -sh *",
  "free -h",
  "uptime",
  "uname -a",
  "whoami",
  "ps aux",
  "ss -tulpn",
  "ip addr",
  "tail -f ",
  "grep -rn ",
  "find . -name ",
  "chmod +x ",
  "chown -R ",
  "tar -xzvf ",
  "tar -czvf ",
  "unzip ",
  "systemctl status ",
  "systemctl restart ",
  "systemctl reload ",
  "journalctl -u ",
  "journalctl -xe",
  "docker ps",
  "docker ps -a",
  "docker images",
  "docker logs -f ",
  "docker exec -it ",
  "docker compose up -d",
  "docker compose down",
  "docker compose logs -f",
  "podman ps",
  "podman images",
  "git status",
  "git pull",
  "git push",
  "git log --oneline -n 20",
  "git diff",
  "git branch -a",
  "tmux attach",
  "tmux ls",
  "tmux new -s ",
  "nginx -t",
  "sudo apt update && sudo apt upgrade -y",
  "sudo dnf upgrade -y",
  "sudo reboot",
  "curl -I ",
  "ping -c 4 ",
  "nano ",
  "vim ",
];

const USAGE_STORAGE_KEY = "xolen.ssh.commandUsage.v1";
const LEGACY_USAGE_STORAGE_KEY = "xplorar.ssh.commandUsage.v1";
const SUGGESTIONS_ENABLED_KEY = "xolen.ssh.suggestionsEnabled.v1";
const MAX_TRACKED_COMMANDS = 150;

export function loadSuggestionsEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(SUGGESTIONS_ENABLED_KEY);
    if (raw === null) return true;
    return raw !== "false" && raw !== "0";
  } catch {
    return true;
  }
}

export function saveSuggestionsEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(SUGGESTIONS_ENABLED_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCommandUsage(): CommandUsageMap {
  try {
    const raw =
      window.localStorage.getItem(USAGE_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_USAGE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const out: CommandUsageMap = {};
    for (const [cmd, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        typeof cmd === "string" &&
        cmd.trim().length > 0 &&
        entry &&
        typeof entry === "object"
      ) {
        const rec = entry as Record<string, unknown>;
        const count = typeof rec.count === "number" && rec.count > 0 ? Math.floor(rec.count) : 1;
        const lastUsed = typeof rec.lastUsed === "number" ? rec.lastUsed : 0;
        out[cmd] = { count, lastUsed };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveCommandUsage(usage: CommandUsageMap): void {
  try {
    window.localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(usage));
  } catch {
    // Ignore storage quota errors
  }
}

export function recordCommandUsage(
  usage: CommandUsageMap,
  command: string,
  now = Date.now(),
): CommandUsageMap {
  const clean = command.trim();
  if (clean.length < 2 || clean.length > 200) return usage;

  const prev = usage[clean];
  const next: CommandUsageMap = {
    ...usage,
    [clean]: {
      count: (prev?.count ?? 0) + 1,
      lastUsed: now,
    },
  };

  const keys = Object.keys(next);
  if (keys.length <= MAX_TRACKED_COMMANDS) return next;

  // Prune least-used / oldest commands
  keys.sort((a, b) => {
    const ea = next[a];
    const eb = next[b];
    if (eb.count !== ea.count) return eb.count - ea.count;
    return eb.lastUsed - ea.lastUsed;
  });

  const pruned: CommandUsageMap = {};
  for (const k of keys.slice(0, MAX_TRACKED_COMMANDS)) {
    pruned[k] = next[k];
  }
  return pruned;
}

/**
 * Tracks the user's current command line buffer from raw PTY input chunks.
 * Resets on Enter, Ctrl+C/D/U, or Escape sequences (arrows/TUI navigation).
 */
export function updateInputBuffer(
  buffer: string,
  chunk: string,
): { nextBuffer: string; submittedCommand: string | null } {
  if (!chunk) return { nextBuffer: buffer, submittedCommand: null };

  // Escape sequences (arrow keys, F-keys, tmux, vim navigation) reset line tracking
  if (chunk.startsWith("\x1b") || chunk.includes("\x03") || chunk.includes("\x04") || chunk.includes("\x15") || chunk.includes("\x0c")) {
    return { nextBuffer: "", submittedCommand: null };
  }

  let next = buffer;
  let submittedCommand: string | null = null;

  for (let i = 0; i < chunk.length; i++) {
    const ch = chunk[i];
    const code = chunk.charCodeAt(i);

    if (ch === "\r" || ch === "\n") {
      const trimmed = next.trim();
      if (trimmed.length > 0) {
        submittedCommand = trimmed;
      }
      next = "";
    } else if (ch === "\x7f" || ch === "\b") {
      next = next.slice(0, -1);
    } else if (ch === "\x17") {
      // Ctrl+W deletes previous word
      next = next.replace(/\S+\s*$/, "");
    } else if (code >= 0x20 && code !== 0x7f) {
      next += ch;
    }
  }

  return { nextBuffer: next, submittedCommand };
}

/**
 * Returns true if the current trailing token looks like a filesystem path
 * (so Tab should pass through to remote bash/zsh file completion).
 */
export function isPathLikeInput(buffer: string): boolean {
  const lastToken = buffer.split(/\s+/).pop() ?? "";
  return (
    lastToken.includes("/") ||
    lastToken.includes("\\") ||
    lastToken.startsWith("./") ||
    lastToken.startsWith("../") ||
    lastToken.startsWith("~/")
  );
}

/**
 * Returns ranked command/keyword suggestions from:
 * 1) Most-used command history (frequency + recency)
 * 2) Saved SSH Snippets
 * 3) Built-in Linux/Docker/Git/Systemd catalog
 */
export function getTerminalSuggestions(
  buffer: string,
  usage: CommandUsageMap,
  snippets: SshSnippet[],
  limit = 8,
): TerminalSuggestion[] {
  const results: TerminalSuggestion[] = [];
  const seen = new Set<string>();

  const trimmedStart = buffer.trimStart();
  const hasInput = trimmedStart.length > 0;
  const lowerBuf = trimmedStart.toLowerCase();

  const tryAdd = (
    text: string,
    source: TerminalSuggestion["source"],
    count?: number,
    label?: string,
  ) => {
    if (results.length >= limit) return;
    const key = text.trim();
    if (!key || seen.has(key)) return;

    if (!hasInput) {
      seen.add(key);
      results.push({ text, remainder: text, source, count, label });
      return;
    }

    if (text.toLowerCase().startsWith(lowerBuf) && text.length > trimmedStart.length) {
      seen.add(key);
      results.push({
        text,
        remainder: text.slice(trimmedStart.length),
        source,
        count,
        label,
      });
    }
  };

  // 1. Most-used commands sorted by count desc, then recency desc
  const frequentEntries = Object.entries(usage).sort((a, b) => {
    if (b[1].count !== a[1].count) return b[1].count - a[1].count;
    return b[1].lastUsed - a[1].lastUsed;
  });
  for (const [cmd, info] of frequentEntries) {
    tryAdd(cmd, "frequent", info.count);
  }

  // 2. Saved SSH snippets
  for (const sn of snippets) {
    tryAdd(sn.command.trim(), "snippet", undefined, sn.label);
  }

  // 3. Built-in common SSH / Linux / DevOps commands
  for (const cmd of BUILTIN_SSH_COMMANDS) {
    tryAdd(cmd, "builtin");
  }

  return results;
}

/**
 * Smart Tab rule: accept the top suggestion when user has typed a non-path prefix
 * that has a non-empty remainder; otherwise let Tab pass through to remote shell.
 */
export function shouldTabAcceptSuggestion(
  buffer: string,
  topSuggestion: TerminalSuggestion | undefined,
): boolean {
  if (!topSuggestion) return false;
  if (!buffer.trim()) return false;
  if (!topSuggestion.remainder) return false;
  if (isPathLikeInput(buffer)) return false;
  return true;
}

export interface TerminalCursorMetrics {
  cursorX: number;
  cursorY: number;
  cellWidth: number;
  cellHeight: number;
  offsetLeft: number;
  offsetTop: number;
  containerWidth: number;
  containerHeight: number;
}

export interface CursorPopoverPlacement {
  left: number;
  top: number;
  placement: "below" | "above";
}

/**
 * Compute pixel coordinates for a cursor-anchored vertical suggestion card inside a terminal pane.
 * Aligns horizontally with the start of the typed command and flips above the cursor near the bottom.
 */
export function computeCursorPopoverPosition(
  metrics: TerminalCursorMetrics,
  typedLength: number,
  popoverWidth: number,
  popoverHeight: number,
  gap = 6,
): CursorPopoverPlacement {
  const startCol = Math.max(0, metrics.cursorX - Math.max(0, typedLength));
  const rawLeft = metrics.offsetLeft + startCol * metrics.cellWidth;
  const maxLeft = Math.max(8, metrics.containerWidth - popoverWidth - 8);
  const left = Math.max(8, Math.min(rawLeft, maxLeft));

  const belowTop =
    metrics.offsetTop + (metrics.cursorY + 1) * metrics.cellHeight + gap;
  const aboveTop =
    metrics.offsetTop + metrics.cursorY * metrics.cellHeight - popoverHeight - gap;

  if (belowTop + popoverHeight <= metrics.containerHeight - 8 || aboveTop < 8) {
    return {
      left: Math.round(left),
      top: Math.round(
        Math.max(
          8,
          Math.min(belowTop, Math.max(8, metrics.containerHeight - popoverHeight - 8)),
        ),
      ),
      placement: "below",
    };
  }

  return {
    left: Math.round(left),
    top: Math.round(Math.max(8, aboveTop)),
    placement: "above",
  };
}
