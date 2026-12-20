import type { SshGroup, SshHost, SshIdentity } from "../types/vfs";

export interface EffectiveHostConfig {
  username: string | null;
  password: string | null;
  port: number;
  keyPath: string | null;
  agentForwarding: boolean;
  jumpHost: string | null;
}

export function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function resolveEffectiveHostConfig(
  host: SshHost,
  groups: SshGroup[],
  identities: SshIdentity[],
): EffectiveHostConfig {
  const group = host.group_id
    ? groups.find((g) => g.id === host.group_id)
    : undefined;
  const effectiveIdentityId = host.identity_id || group?.default_identity_id || null;
  const identity = effectiveIdentityId
    ? identities.find((id) => id.id === effectiveIdentityId)
    : undefined;

  const username =
    host.username?.trim() ||
    identity?.username?.trim() ||
    group?.default_username?.trim() ||
    null;

  const password = host.password || identity?.password || null;
  const port = host.port || group?.default_port || 22;
  const keyPath = host.key_path?.trim() || identity?.key_path?.trim() || null;
  const agentForwarding = Boolean(host.agent_forwarding || identity?.agent_forwarding);
  const jumpHost = host.jump_host?.trim() || null;

  return { username, password, port, keyPath, agentForwarding, jumpHost };
}

export function buildSshCommandString(
  host: SshHost,
  effective: EffectiveHostConfig,
): string {
  const parts: string[] = ["ssh"];
  if (effective.port && effective.port !== 22) {
    parts.push("-p", String(effective.port));
  }
  if (effective.keyPath) {
    parts.push("-i", effective.keyPath);
  }
  if (effective.agentForwarding) {
    parts.push("-A");
  }
  if (effective.jumpHost) {
    parts.push("-J", effective.jumpHost);
  }
  const target = effective.username
    ? `${effective.username}@${host.address}`
    : host.address;
  parts.push(target);
  return parts.join(" ");
}

export function collectAllTags(hosts: SshHost[]): string[] {
  const set = new Set<string>();
  for (const h of hosts) {
    for (const t of h.tags ?? []) {
      const clean = t.trim();
      if (clean) set.add(clean);
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

export function filterSshHosts(
  hosts: SshHost[],
  query: string,
  groupId: string | null,
  tag: string | null,
): SshHost[] {
  const q = query.trim().toLowerCase();
  return hosts.filter((h) => {
    if (groupId && h.group_id !== groupId) return false;
    if (tag && !(h.tags ?? []).some((t) => t.toLowerCase() === tag.toLowerCase())) {
      return false;
    }
    if (!q) return true;
    return (
      h.label.toLowerCase().includes(q) ||
      h.address.toLowerCase().includes(q) ||
      (h.username ?? "").toLowerCase().includes(q) ||
      (h.tags ?? []).some((t) => t.toLowerCase().includes(q))
    );
  });
}

export function duplicateSshHost(host: SshHost): SshHost {
  return {
    ...host,
    id: makeId("host"),
    label: `${host.label} (Copy)`,
    tags: [...(host.tags ?? [])],
  };
}

export function detectOsBadge(host: SshHost): { label: string; colorClass: string } {
  const key = (host.os_icon || host.label || "").toLowerCase();
  if (key.includes("ubuntu")) {
    return { label: "UB", colorClass: "bg-orange-500/20 text-orange-300 border-orange-500/40" };
  }
  if (key.includes("debian")) {
    return { label: "DB", colorClass: "bg-rose-500/20 text-rose-300 border-rose-500/40" };
  }
  if (key.includes("fedora") || key.includes("centos") || key.includes("rhel")) {
    return { label: "FE", colorClass: "bg-sky-500/20 text-sky-300 border-sky-500/40" };
  }
  if (key.includes("arch")) {
    return { label: "AR", colorClass: "bg-cyan-500/20 text-cyan-300 border-cyan-500/40" };
  }
  if (key.includes("win")) {
    return { label: "WI", colorClass: "bg-blue-500/20 text-blue-300 border-blue-500/40" };
  }
  if (key.includes("alpine")) {
    return { label: "AL", colorClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40" };
  }
  return { label: "SH", colorClass: "bg-amber-500/15 text-amber-300 border-amber-500/40" };
}
