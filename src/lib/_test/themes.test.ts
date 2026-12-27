import { describe, expect, it } from "vitest";
import { isLightTheme, normalizeThemeId, resolveTheme, THEME_OPTIONS } from "../themes";

describe("theme utilities", () => {
  it("defaults invalid or missing theme IDs to system", () => {
    expect(normalizeThemeId(undefined)).toBe("system");
    expect(normalizeThemeId(null)).toBe("system");
    expect(normalizeThemeId("unknown-theme")).toBe("system");
    expect(normalizeThemeId("dracula")).toBe("dracula");
    expect(normalizeThemeId("catppuccin-mocha")).toBe("catppuccin-mocha");
    expect(normalizeThemeId("nord-light")).toBe("nord-light");
    expect(normalizeThemeId("xplore")).toBe("xolen");
  });

  it("resolves system theme based on OS dark preference", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("nord", false)).toBe("nord");
    expect(resolveTheme("solarized-light", true)).toBe("solarized-light");
    expect(resolveTheme("tokyo-night", false)).toBe("tokyo-night");
    expect(resolveTheme("catppuccin-latte", true)).toBe("catppuccin-latte");
  });

  it("classifies light and dark themes accurately", () => {
    expect(isLightTheme("light")).toBe(true);
    expect(isLightTheme("solarized-light")).toBe(true);
    expect(isLightTheme("catppuccin-latte")).toBe(true);
    expect(isLightTheme("gruvbox-light")).toBe(true);
    expect(isLightTheme("rose-pine-dawn")).toBe(true);
    expect(isLightTheme("github-light")).toBe(true);
    expect(isLightTheme("nord-light")).toBe(true);
    expect(isLightTheme("dark")).toBe(false);
    expect(isLightTheme("catppuccin-mocha")).toBe(false);
    expect(isLightTheme("tokyo-night")).toBe(false);
  });

  it("exposes all 22 curated theme options", () => {
    expect(THEME_OPTIONS).toHaveLength(22);
    expect(THEME_OPTIONS.map((t) => t.id)).toEqual([
      "system",
      "dark",
      "light",
      "xolen",
      "nord",
      "dracula",
      "solarized-light",
      "catppuccin-mocha",
      "tokyo-night",
      "gruvbox-dark",
      "one-dark",
      "rose-pine",
      "monokai-pro",
      "everforest",
      "kanagawa",
      "solarized-dark",
      "github-dark",
      "catppuccin-latte",
      "gruvbox-light",
      "rose-pine-dawn",
      "github-light",
      "nord-light",
    ]);
  });
});
