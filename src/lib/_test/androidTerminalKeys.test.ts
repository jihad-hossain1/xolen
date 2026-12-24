import { describe, expect, it } from "vitest";
import {
  applyStickyModifiers,
  clampTerminalFontSize,
  DEFAULT_ANDROID_FONT_SIZE,
  DEFAULT_QUICK_BAR_KEY_IDS,
  getTerminalFontOption,
  pushRecentCommand,
  sanitizeAndroidTerminalPrefs,
  TERMINAL_KEY_MAP,
} from "../androidTerminalKeys";

describe("androidTerminalKeys helpers", () => {
  it("applies sticky Ctrl and Alt modifiers accurately", () => {
    expect(applyStickyModifiers("c", true, false)).toBe("\x03");
    expect(applyStickyModifiers("C", true, false)).toBe("\x03");
    expect(applyStickyModifiers("d", true, false)).toBe("\x04");
    expect(applyStickyModifiers("l", true, false)).toBe("\x0c");
    expect(applyStickyModifiers("b", false, true)).toBe("\x1bb");
    expect(applyStickyModifiers("c", true, true)).toBe("\x1b\x03");
    expect(applyStickyModifiers("abc", false, false)).toBe("abc");
  });

  it("provides expected VT100 sequences for special keys and tmux macros", () => {
    expect(TERMINAL_KEY_MAP.shift_tab.sequence).toBe("\x1b[Z");
    expect(TERMINAL_KEY_MAP.esc.sequence).toBe("\x1b");
    expect(TERMINAL_KEY_MAP.tmux_vsplit.sequence).toBe("\x02%");
    expect(TERMINAL_KEY_MAP.tmux_hsplit.sequence).toBe('\x02"');
    expect(TERMINAL_KEY_MAP.tmux_next.sequence).toBe("\x02o");
    expect(TERMINAL_KEY_MAP.tmux_kill.sequence).toBe("\x02x");
    expect(TERMINAL_KEY_MAP.f1.sequence).toBe("\x1bOP");
    expect(TERMINAL_KEY_MAP.f12.sequence).toBe("\x1b[24~");
    expect(TERMINAL_KEY_MAP.ctrl_r.sequence).toBe("\x12");
    expect(TERMINAL_KEY_MAP.ctrl_xx.sequence).toBe("\x18\x18");
  });

  it("clamps font size and sanitizes stored preferences safely", () => {
    expect(clampTerminalFontSize(4)).toBe(8);
    expect(clampTerminalFontSize(99)).toBe(28);
    expect(clampTerminalFontSize(Number.NaN)).toBe(DEFAULT_ANDROID_FONT_SIZE);

    const sanitized = sanitizeAndroidTerminalPrefs({
      fontSize: 40,
      fontFamilyId: "unknown-font",
      quickBarKeyIds: ["esc", "not_a_key", "esc", "ctrl"],
      recentCommands: ["ls -la", "   ", "htop"],
    });

    expect(sanitized.fontSize).toBe(28);
    expect(sanitized.fontFamilyId).toBe("jetbrains-mono");
    expect(sanitized.quickBarKeyIds).toEqual(["esc", "ctrl"]);
    expect(sanitized.recentCommands).toEqual(["ls -la", "htop"]);

    const fallback = sanitizeAndroidTerminalPrefs(null);
    expect(fallback.quickBarKeyIds).toEqual(DEFAULT_QUICK_BAR_KEY_IDS);
    expect(getTerminalFontOption("source-code-pro").label).toBe("Source Code Pro Medium");
  });

  it("deduplicates and orders recent commands", () => {
    const step1 = pushRecentCommand([], "ls -la");
    const step2 = pushRecentCommand(step1, "docker ps");
    const step3 = pushRecentCommand(step2, "ls -la");
    expect(step3).toEqual(["ls -la", "docker ps"]);
  });
});
