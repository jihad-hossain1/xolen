import type { CleanupItem } from "../types/vfs";

export type CleanupQuickFilterId =
  | "npm"
  | "bun"
  | "yarn"
  | "pnpm"
  | "node_modules"
  | "cargo"
  | "gradle"
  | "pip_uv"
  | "browser";

export interface CleanupQuickFilter {
  id: CleanupQuickFilterId;
  label: string;
}

export const CLEANUP_QUICK_FILTERS: CleanupQuickFilter[] = [
  { id: "npm", label: "npm Cache" },
  { id: "bun", label: "bun Cache" },
  { id: "yarn", label: "yarn Cache" },
  { id: "pnpm", label: "pnpm Cache" },
  { id: "node_modules", label: "node_modules" },
  { id: "cargo", label: "Cargo Cache" },
  { id: "gradle", label: "Gradle Cache" },
  { id: "pip_uv", label: "pip / uv" },
  { id: "browser", label: "Browser Cache" },
];

export function matchesQuickFilter(
  item: Pick<CleanupItem, "path" | "name" | "reason">,
  filterId: CleanupQuickFilterId,
): boolean {
  const path = item.path.toLowerCase().replace(/\\/g, "/");
  const name = item.name.toLowerCase();
  const reason = item.reason.toLowerCase();

  switch (filterId) {
    case "npm":
      return (
        path.includes("/.npm/") ||
        path.endsWith("/.npm") ||
        path.includes("/npm-cache") ||
        path.endsWith("/npm") ||
        reason.startsWith("npm ")
      );
    case "bun":
      return (
        path.includes("/.bun/") ||
        path.endsWith("/.bun") ||
        path.endsWith("/bun") ||
        reason.startsWith("bun ")
      );
    case "yarn":
      return (
        path.includes("/.yarn/") ||
        path.endsWith("/.yarn") ||
        path.endsWith("/yarn") ||
        reason.startsWith("yarn ")
      );
    case "pnpm":
      return (
        path.includes("/.pnpm-store") ||
        path.includes("/pnpm/") ||
        path.endsWith("/pnpm") ||
        reason.startsWith("pnpm ")
      );
    case "node_modules":
      return name === "node_modules" || path.endsWith("/node_modules");
    case "cargo":
      return (
        path.includes("/.cargo/") ||
        reason.startsWith("cargo ")
      );
    case "gradle":
      return (
        path.includes("/.gradle") ||
        name === ".gradle" ||
        path.includes("/.android/build-cache") ||
        reason.startsWith("gradle ") ||
        reason.startsWith("android build cache")
      );
    case "pip_uv":
      return (
        path.endsWith("/pip") ||
        path.endsWith("/uv") ||
        reason.startsWith("pip ") ||
        reason.startsWith("uv ")
      );
    case "browser":
      return (
        path.includes("/mozilla") ||
        path.includes("/google-chrome") ||
        path.includes("/chromium") ||
        path.includes("/ms-playwright") ||
        reason.includes("browser cache")
      );
  }
}
