import { describe, expect, it } from "vitest";
import { normalizeThemeId, resolveTheme, THEME_OPTIONS } from "../themes";

describe("theme utilities", () => {
  it("defaults invalid or missing theme IDs to system", () => {
    expect(normalizeThemeId(undefined)).toBe("system");
    expect(normalizeThemeId(null)).toBe("system");
    expect(normalizeThemeId("unknown-theme")).toBe("system");
    expect(normalizeThemeId("dracula")).toBe("dracula");
    expect(normalizeThemeId("xplore")).toBe("xolen");
  });

  it("resolves system theme based on OS dark preference", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("nord", false)).toBe("nord");
    expect(resolveTheme("solarized-light", true)).toBe("solarized-light");
  });

  it("exposes all 7 curated theme options", () => {
    expect(THEME_OPTIONS.map((t) => t.id)).toEqual([
      "system",
      "dark",
      "light",
      "xolen",
      "nord",
      "dracula",
      "solarized-light",
    ]);
  });
});
