import type { ThemeId } from "../types/vfs";

export type ResolvedThemeId = Exclude<ThemeId, "system">;

export interface ThemeMeta {
  id: ThemeId;
  name: string;
  description: string;
  isLight?: boolean;
  swatches: [string, string, string]; // [background, surface, accent]
}

export const THEME_OPTIONS: ThemeMeta[] = [
  {
    id: "system",
    name: "System (Auto)",
    description: "Follows your Linux OS Light / Dark theme automatically",
    swatches: ["#18181b", "#f4f4f5", "#f59e0b"],
  },
  {
    id: "dark",
    name: "Obsidian Dark",
    description: "Deep charcoal with warm amber highlights",
    swatches: ["#09090b", "#18181b", "#f59e0b"],
  },
  {
    id: "light",
    name: "Paper Light",
    description: "Crisp daylight surfaces with royal blue accents",
    isLight: true,
    swatches: ["#ffffff", "#f1f5f9", "#2563eb"],
  },
  {
    id: "xolen",
    name: "XOLEN Classic",
    description: "Classic slate-teal dual-pane workspace",
    swatches: ["#0b161c", "#12242d", "#14b8a6"],
  },
  {
    id: "nord",
    name: "Nord",
    description: "Arctic Polar Night with Frost cyan accents",
    swatches: ["#2e3440", "#3b4252", "#88c0d0"],
  },
  {
    id: "dracula",
    name: "Dracula",
    description: "Midnight purple-charcoal with vibrant violet",
    swatches: ["#1e1f29", "#282a36", "#bd93f9"],
  },
  {
    id: "solarized-light",
    name: "Solarized Light",
    description: "Warm cream surfaces engineered for low eye strain",
    isLight: true,
    swatches: ["#fdf6e3", "#eee8d5", "#268bd2"],
  },
];

const VALID_THEMES = new Set<ThemeId>(THEME_OPTIONS.map((t) => t.id));

export function normalizeThemeId(raw?: string | null): ThemeId {
  if (raw === "xplore") return "xolen";
  if (raw && VALID_THEMES.has(raw as ThemeId)) {
    return raw as ThemeId;
  }
  return "system";
}

export function getSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return true;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function resolveTheme(theme: ThemeId, prefersDark = getSystemPrefersDark()): ResolvedThemeId {
  if (theme === "system") {
    return prefersDark ? "dark" : "light";
  }
  return theme;
}

export function applyThemeToDocument(theme: ThemeId): ResolvedThemeId {
  const resolved = resolveTheme(theme);
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = resolved;
    const isLight = resolved === "light" || resolved === "solarized-light";
    document.documentElement.classList.toggle("dark", !isLight);
    document.documentElement.style.colorScheme = isLight ? "light" : "dark";
  }
  try {
    localStorage.setItem("xolen-theme", theme);
  } catch {
    // ignore storage errors in restricted environments
  }
  return resolved;
}

export function readCachedTheme(): ThemeId {
  try {
    const raw =
      localStorage.getItem("xolen-theme") ??
      localStorage.getItem("xplorar-theme");
    return normalizeThemeId(raw);
  } catch {
    return "system";
  }
}

export function subscribeSystemTheme(onChange: (prefersDark: boolean) => void): () => void {
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const handler = (e: MediaQueryListEvent) => onChange(e.matches);
  mq.addEventListener("change", handler);
  return () => mq.removeEventListener("change", handler);
}
