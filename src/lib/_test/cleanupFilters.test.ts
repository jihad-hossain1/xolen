import { describe, expect, it } from "vitest";
import { matchesQuickFilter } from "../cleanupFilters";

describe("matchesQuickFilter", () => {
  it("matches npm, bun, yarn, and pnpm caches accurately without cross-matching", () => {
    const npm = { path: "/home/u/.npm/_cacache", name: "_cacache", reason: "npm download cache" };
    const npx = { path: "/home/u/.npm/_npx", name: "_npx", reason: "npm npx temporary package cache" };
    const bun = { path: "/home/u/.bun/install/cache", name: "cache", reason: "Bun package install cache" };
    const yarn = { path: "/home/u/.cache/yarn", name: "yarn", reason: "Yarn cache" };
    const pnpm = { path: "/home/u/.local/share/pnpm/store", name: "store", reason: "pnpm content-addressable store" };

    expect(matchesQuickFilter(npm, "npm")).toBe(true);
    expect(matchesQuickFilter(npx, "npm")).toBe(true);
    expect(matchesQuickFilter(pnpm, "npm")).toBe(false);

    expect(matchesQuickFilter(bun, "bun")).toBe(true);
    expect(matchesQuickFilter(npm, "bun")).toBe(false);

    expect(matchesQuickFilter(yarn, "yarn")).toBe(true);
    expect(matchesQuickFilter(bun, "yarn")).toBe(false);

    expect(matchesQuickFilter(pnpm, "pnpm")).toBe(true);
    expect(matchesQuickFilter(npm, "pnpm")).toBe(false);
  });

  it("matches cargo, gradle, pip/uv, node_modules, and browser caches", () => {
    expect(
      matchesQuickFilter({ path: "/home/u/.cargo/registry/cache", name: "cache", reason: "Cargo crate download cache" }, "cargo"),
    ).toBe(true);
    expect(
      matchesQuickFilter({ path: "/home/u/.gradle/caches", name: "caches", reason: "Gradle dependency & build cache" }, "gradle"),
    ).toBe(true);
    expect(
      matchesQuickFilter({ path: "/home/u/.cache/uv", name: "uv", reason: "uv package & wheel cache" }, "pip_uv"),
    ).toBe(true);
    expect(
      matchesQuickFilter({ path: "/home/u/app/node_modules", name: "node_modules", reason: "Reinstallable" }, "node_modules"),
    ).toBe(true);
    expect(
      matchesQuickFilter({ path: "/home/u/.cache/google-chrome", name: "google-chrome", reason: "Chrome browser cache" }, "browser"),
    ).toBe(true);
  });
});
