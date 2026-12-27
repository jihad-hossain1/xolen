import type { SshGroup, SshHost, SshIdentity } from "../types/vfs";

export interface EffectiveHostConfig {
  username: string | null;
  password: string | null;
  port: number;
  keyPath: string | null;
  keyPassphrase: string | null;
  certificatePath: string | null;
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
  const keyPassphrase = identity?.passphrase || null;
  const certificatePath = identity?.certificate_path?.trim() || null;
  const agentForwarding = Boolean(host.agent_forwarding || identity?.agent_forwarding);
  const jumpHost = host.jump_host?.trim() || null;

  return {
    username,
    password,
    port,
    keyPath,
    keyPassphrase,
    certificatePath,
    agentForwarding,
    jumpHost,
  };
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
  if (effective.certificatePath) {
    parts.push("-o", `CertificateFile=${effective.certificatePath}`);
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

export interface QuickConnectTarget {
  host: string;
  port: number;
  username: string | null;
  label: string;
}

/**
 * Parses a single-line SSH quick-connect string such as:
 * - "ubuntu@192.168.1.10"
 * - "ubuntu@192.168.1.10:2222"
 * - "myserver.local"
 * - "myserver.local:2200"
 * - "[2001:db8::1]:2222"
 * - "ssh -p 2222 user@example.com"
 */
export function parseQuickConnectTarget(raw: string): QuickConnectTarget | null {
  let text = raw.trim();
  if (!text) return null;

  // Strip optional leading "ssh " command prefix
  if (/^ssh\s+/i.test(text)) {
    text = text.replace(/^ssh\s+/i, "").trim();
  }

  let port = 22;
  let portExplicit = false;

  // Extract optional "-p <port>" or "-p<port>"
  const tokens = text.split(/\s+/).filter(Boolean);
  const remaining: string[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    if (tok === "-p" && i + 1 < tokens.length) {
      const parsed = Number(tokens[i + 1]);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return null;
      port = parsed;
      portExplicit = true;
      i += 1;
      continue;
    }
    if (/^-p\d+$/.test(tok)) {
      const parsed = Number(tok.slice(2));
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return null;
      port = parsed;
      portExplicit = true;
      continue;
    }
    remaining.push(tok);
  }

  if (remaining.length !== 1) return null;
  const target = remaining[0];

  let username: string | null = null;
  let hostPart = target;
  const atIdx = target.lastIndexOf("@");
  if (atIdx !== -1) {
    const u = target.slice(0, atIdx).trim();
    if (!u) return null;
    username = u;
    hostPart = target.slice(atIdx + 1);
  }

  if (!hostPart) return null;

  let host = hostPart;
  if (hostPart.startsWith("[")) {
    const closeIdx = hostPart.indexOf("]");
    if (closeIdx === -1) return null;
    host = hostPart.slice(1, closeIdx);
    const rest = hostPart.slice(closeIdx + 1);
    if (rest) {
      if (!rest.startsWith(":")) return null;
      const parsed = Number(rest.slice(1));
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) return null;
      if (!portExplicit) port = parsed;
    }
  } else {
    const firstColon = hostPart.indexOf(":");
    const lastColon = hostPart.lastIndexOf(":");
    // Single colon means host:port (multiple colons = bare IPv6 address)
    if (firstColon !== -1 && firstColon === lastColon) {
      host = hostPart.slice(0, firstColon);
      const portStr = hostPart.slice(firstColon + 1);
      const parsed = Number(portStr);
      if (!portStr || !Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
        return null;
      }
      if (!portExplicit) port = parsed;
    }
  }

  host = host.trim();
  if (!host) return null;

  const base = username ? `${username}@${host}` : host;
  const label = port !== 22 ? `${base}:${port}` : base;

  return { host, port, username, label };
}

