import type { LanServerProfile } from "../types/vfs";

export const DEFAULT_LAN_SERVER_ID = "default";
export const MAX_LAN_SERVERS = 8;

export function pickNextFreePort(usedPorts: number[], start = 8080): number {
  const taken = new Set(usedPorts.filter((p) => Number.isInteger(p) && p > 0 && p <= 65535));
  let candidate = start;
  while (taken.has(candidate) && candidate < 65535) {
    candidate += 1;
  }
  return candidate;
}

export function createDefaultLanProfile(defaultRoot: string): LanServerProfile {
  return {
    id: DEFAULT_LAN_SERVER_ID,
    name: "LAN Server",
    root_dir: defaultRoot,
    port: 8080,
    bind_ip: "0.0.0.0",
    exclude_hidden: true,
    allowed_ips: [],
    allow_localhost: true,
    mdns_override: null,
  };
}

export function createNextLanProfile(
  existing: LanServerProfile[],
  defaultRoot: string,
): LanServerProfile {
  const nextNum = existing.length + 1;
  const id = `srv-${Date.now().toString(36)}-${nextNum}`;
  const usedPorts = existing.map((p) => p.port);
  return {
    id,
    name: `Share ${nextNum}`,
    root_dir: defaultRoot,
    port: pickNextFreePort(usedPorts, 8080),
    bind_ip: "0.0.0.0",
    exclude_hidden: true,
    allowed_ips: [],
    allow_localhost: true,
    mdns_override: null,
  };
}

export function removeLanProfile(
  existing: LanServerProfile[],
  removeId: string,
  defaultRoot: string,
): { profiles: LanServerProfile[]; nextActiveId: string } {
  const remaining = existing.filter((p) => p.id !== removeId);
  if (remaining.length === 0) {
    const fallback = createDefaultLanProfile(defaultRoot);
    return { profiles: [fallback], nextActiveId: fallback.id };
  }
  const idx = existing.findIndex((p) => p.id === removeId);
  const nextIdx = Math.max(0, Math.min(idx, remaining.length - 1));
  return { profiles: remaining, nextActiveId: remaining[nextIdx].id };
}
