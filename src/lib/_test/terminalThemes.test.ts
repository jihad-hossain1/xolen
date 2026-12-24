import { describe, expect, it } from "vitest";
import { getTerminalTheme, TERMINAL_THEMES } from "../terminalThemes";

describe("terminalThemes", () => {
  it("contains all 15 expected themes with unique ids", () => {
    const ids = new Set(TERMINAL_THEMES.map((t) => t.id));
    expect(ids.size).toBe(15);
    expect(ids.has("emerald-dark")).toBe(true);
    expect(ids.has("slate-light")).toBe(true);
    expect(ids.has("kanagawa-wave")).toBe(true);
    expect(ids.has("hacker-red")).toBe(true);
    expect(ids.has("everforest-light")).toBe(true);
  });

  it("falls back to obsidian for unknown or empty ids", () => {
    expect(getTerminalTheme(null).id).toBe("obsidian");
    expect(getTerminalTheme("missing-theme").id).toBe("obsidian");
    expect(getTerminalTheme("hacker-green").name).toBe("Hacker Green");
  });
});
