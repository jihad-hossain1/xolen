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
    description: "Follows your OS Light / Dark theme automatically",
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
  // --- 10 New Dark Preset Themes ---
  {
    id: "catppuccin-mocha",
    name: "Catppuccin Mocha",
    description: "Soothing pastel mocha with soft mauve highlights",
    swatches: ["#11111b", "#1e1e2e", "#cba6f7"],
  },
  {
    id: "tokyo-night",
    name: "Tokyo Night",
    description: "Deep Tokyo midnight blue with electric neon sky",
    swatches: ["#16161e", "#1a1b26", "#7aa2f7"],
  },
  {
    id: "gruvbox-dark",
    name: "Gruvbox Dark",
    description: "Warm retro dark chocolate with golden ochre",
    swatches: ["#1d2021", "#282828", "#fabd2f"],
  },
  {
    id: "one-dark",
    name: "One Dark Pro",
    description: "Iconic Atom slate with crisp sky-blue accents",
    swatches: ["#21252b", "#282c34", "#61afef"],
  },
  {
    id: "rose-pine",
    name: "Rosé Pine",
    description: "Velvet dusk indigo with warm rose-gold tones",
    swatches: ["#191724", "#1f1d2e", "#ebbcba"],
  },
  {
    id: "monokai-pro",
    name: "Monokai Pro",
    description: "Warm dark graphite paired with vibrant gold",
    swatches: ["#221f22", "#2d2a2e", "#ffd866"],
  },
  {
    id: "everforest",
    name: "Everforest Dark",
    description: "Organic deep forest charcoal with calm sage green",
    swatches: ["#232a2e", "#2d353b", "#a7c080"],
  },
  {
    id: "kanagawa",
    name: "Kanagawa Wave",
    description: "Japanese sumi-e ink with warm autumn wave gold",
    swatches: ["#16161d", "#1f1f28", "#e6c384"],
  },
  {
    id: "solarized-dark",
    name: "Solarized Dark",
    description: "Precision deep teal-slate with clean cyan accents",
    swatches: ["#00212b", "#002b36", "#2aa198"],
  },
  {
    id: "github-dark",
    name: "GitHub Dark",
    description: "Clean high-contrast obsidian navy with bright blue",
    swatches: ["#0d1117", "#161b22", "#58a6ff"],
  },
  // --- 5 New Light Preset Themes ---
  {
    id: "catppuccin-latte",
    name: "Catppuccin Latte",
    description: "Gentle daylight cream-gray with rich mauve accents",
    isLight: true,
    swatches: ["#eff1f5", "#e6e9ef", "#8839ef"],
  },
  {
    id: "gruvbox-light",
    name: "Gruvbox Light",
    description: "Warm parchment ivory with earthy amber-ochre",
    isLight: true,
    swatches: ["#fbf1c7", "#ebdbb2", "#d79921"],
  },
  {
    id: "rose-pine-dawn",
    name: "Rosé Pine Dawn",
    description: "Soft morning linen with muted rose accents",
    isLight: true,
    swatches: ["#faf4ed", "#f2e9e1", "#d7827e"],
  },
  {
    id: "github-light",
    name: "GitHub Light",
    description: "Clean crisp white surfaces with classic GitHub blue",
    isLight: true,
    swatches: ["#ffffff", "#f6f8fa", "#0969da"],
  },
  {
    id: "nord-light",
    name: "Nord Snow Storm",
    description: "Crisp arctic daylight frost with glacial blue",
    isLight: true,
    swatches: ["#eceff4", "#e5e9f0", "#5e81ac"],
  },
];

const VALID_THEMES = new Set<ThemeId>(THEME_OPTIONS.map((t) => t.id));
const LIGHT_THEMES = new Set<ResolvedThemeId>(
  THEME_OPTIONS.filter((t) => t.isLight && t.id !== "system").map((t) => t.id as ResolvedThemeId),
);

export function normalizeThemeId(raw?: string | null): ThemeId {
  if (raw === "xplore") return "xolen";
  if (raw && VALID_THEMES.has(raw as ThemeId)) {
    return raw as ThemeId;
  }
  return "system";
}

export function isLightTheme(theme: ResolvedThemeId): boolean {
  return LIGHT_THEMES.has(theme);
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
    const isLight = isLightTheme(resolved);
    document.documentElement.dataset.themeMode = isLight ? "light" : "dark";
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
