import type {
  SshGroup,
  SshHost,
  SshIdentity,
  SshSnippet,
  SshWorkspaceData,
} from "../types/vfs";

export type DuplicateIpPolicy = "merge" | "skip" | "overwrite";

export interface SshExportBundle {
  schemaVersion: 1;
  exportedAt: string;
  appVersion: string;
  includePasswords: boolean;
  workspace: SshWorkspaceData;
}

export interface MergeWorkspaceStats {
  hostsAdded: number;
  hostsUpdated: number;
  hostsSkipped: number;
  groupsAdded: number;
  identitiesAdded: number;
  snippetsAdded: number;
  duplicateIps: string[];
}

export interface MergeWorkspaceResult {
  merged: SshWorkspaceData;
  stats: MergeWorkspaceStats;
}

export function normalizeHostIp(address: string): string {
  return address.trim().toLowerCase();
}

export function sanitizeWorkspaceData(raw: unknown): SshWorkspaceData {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid SSH configuration JSON: expected an object.");
  }
  const obj = raw as Record<string, unknown>;
  const hostsRaw = Array.isArray(obj.hosts) ? obj.hosts : [];
  const groupsRaw = Array.isArray(obj.groups) ? obj.groups : [];
  const identitiesRaw = Array.isArray(obj.identities) ? obj.identities : [];
  const snippetsRaw = Array.isArray(obj.snippets) ? obj.snippets : [];

  const groups: SshGroup[] = groupsRaw
    .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === "object"))
    .map((g, idx) => ({
      id: typeof g.id === "string" && g.id.trim() ? g.id : `grp-imp-${idx}`,
      name: typeof g.name === "string" ? g.name.trim() : `Group ${idx + 1}`,
      default_username: typeof g.default_username === "string" ? g.default_username : null,
      default_port: typeof g.default_port === "number" ? g.default_port : null,
      default_identity_id: typeof g.default_identity_id === "string" ? g.default_identity_id : null,
    }))
    .filter((g) => g.name.length > 0);

  const identities: SshIdentity[] = identitiesRaw
    .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === "object"))
    .map((i, idx) => ({
      id: typeof i.id === "string" && i.id.trim() ? i.id : `id-imp-${idx}`,
      label: typeof i.label === "string" ? i.label.trim() : `Identity ${idx + 1}`,
      username: typeof i.username === "string" ? i.username.trim() : "",
      password: typeof i.password === "string" ? i.password : null,
      key_path: typeof i.key_path === "string" ? i.key_path : null,
      agent_forwarding: Boolean(i.agent_forwarding),
      kind: (
        i.kind === "certificate" || i.kind === "fido2" || i.kind === "password"
          ? i.kind
          : "key"
      ) as SshIdentity["kind"],
      key_type: typeof i.key_type === "string" ? i.key_type : null,
      fingerprint: typeof i.fingerprint === "string" ? i.fingerprint : null,
      public_key: typeof i.public_key === "string" ? i.public_key : null,
      certificate_path: typeof i.certificate_path === "string" ? i.certificate_path : null,
      passphrase: typeof i.passphrase === "string" ? i.passphrase : null,
      is_encrypted: Boolean(i.is_encrypted),
      is_managed: Boolean(i.is_managed),
    }))
    .filter((i) => i.label.length > 0);

  const snippets: SshSnippet[] = snippetsRaw
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === "object"))
    .map((s, idx) => ({
      id: typeof s.id === "string" && s.id.trim() ? s.id : `snip-imp-${idx}`,
      label: typeof s.label === "string" ? s.label.trim() : `Snippet ${idx + 1}`,
      command: typeof s.command === "string" ? s.command : "",
      description: typeof s.description === "string" ? s.description : null,
    }))
    .filter((s) => s.label.length > 0 && s.command.trim().length > 0);

  const hosts: SshHost[] = hostsRaw
    .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === "object"))
    .map((h, idx) => {
      const address = typeof h.address === "string" ? h.address.trim() : "";
      return {
        id: typeof h.id === "string" && h.id.trim() ? h.id : `host-imp-${idx}`,
        label:
          typeof h.label === "string" && h.label.trim()
            ? h.label.trim()
            : address || `Host ${idx + 1}`,
        address,
        port:
          typeof h.port === "number" && h.port > 0 && h.port <= 65535
            ? Math.floor(h.port)
            : 22,
        group_id: typeof h.group_id === "string" ? h.group_id : null,
        tags: Array.isArray(h.tags)
          ? h.tags.filter((t): t is string => typeof t === "string" && t.trim().length > 0)
          : [],
        os_icon: typeof h.os_icon === "string" ? h.os_icon : null,
        username: typeof h.username === "string" ? h.username : null,
        password: typeof h.password === "string" ? h.password : null,
        identity_id: typeof h.identity_id === "string" ? h.identity_id : null,
        key_path: typeof h.key_path === "string" ? h.key_path : null,
        agent_forwarding: Boolean(h.agent_forwarding),
        startup_snippet_id:
          typeof h.startup_snippet_id === "string" ? h.startup_snippet_id : null,
        jump_host: typeof h.jump_host === "string" ? h.jump_host : null,
        notes: typeof h.notes === "string" ? h.notes : null,
        color_theme: typeof h.color_theme === "string" ? h.color_theme : null,
      };
    })
    .filter((h) => h.address.length > 0);

  return {
    groups,
    identities,
    snippets,
    hosts,
    default_terminal_theme:
      typeof obj.default_terminal_theme === "string"
        ? obj.default_terminal_theme
        : null,
  };
}

export function buildSshExportBundle(
  workspace: SshWorkspaceData,
  appVersion: string,
  includePasswords: boolean,
): SshExportBundle {
  const sanitizedWorkspace: SshWorkspaceData = {
    ...workspace,
    hosts: workspace.hosts.map((h) => ({
      ...h,
      password: includePasswords ? (h.password ?? null) : null,
    })),
    identities: workspace.identities.map((i) => ({
      ...i,
      password: includePasswords ? (i.password ?? null) : null,
      passphrase: includePasswords ? (i.passphrase ?? null) : null,
    })),
  };

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    appVersion,
    includePasswords,
    workspace: sanitizedWorkspace,
  };
}

export function parseSshImportJson(rawText: string): SshWorkspaceData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error("Invalid JSON file. Please check the file syntax.");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("Invalid SSH configuration JSON: root must be an object.");
  }
  const rec = parsed as Record<string, unknown>;
  const target =
    rec.workspace && typeof rec.workspace === "object" ? rec.workspace : rec;
  return sanitizeWorkspaceData(target);
}

/**
 * Merges an incoming SSH workspace (from JSON import or Cloud Sync) into the local workspace.
 * Identifies duplicate hosts strictly by normalized host IP/address (`host.address`),
 * deduplicates groups/identities/snippets, and remaps foreign-key IDs cleanly.
 */
export function mergeSshWorkspaces(
  local: SshWorkspaceData,
  incoming: SshWorkspaceData,
  policy: DuplicateIpPolicy = "merge",
): MergeWorkspaceResult {
  const stats: MergeWorkspaceStats = {
    hostsAdded: 0,
    hostsUpdated: 0,
    hostsSkipped: 0,
    groupsAdded: 0,
    identitiesAdded: 0,
    snippetsAdded: 0,
    duplicateIps: [],
  };

  // 1. Merge identities (dedupe by label + username) and build oldId -> targetId map
  const identities: SshIdentity[] = [...local.identities];
  const identityIdMap = new Map<string, string>();
  const identityKeyToId = new Map<string, string>();
  for (const id of identities) {
    identityKeyToId.set(
      `${id.label.trim().toLowerCase()}|${id.username.trim().toLowerCase()}`,
      id.id,
    );
  }
  for (const inc of incoming.identities) {
    const key = `${inc.label.trim().toLowerCase()}|${inc.username.trim().toLowerCase()}`;
    const existingId = identityKeyToId.get(key);
    if (existingId) {
      identityIdMap.set(inc.id, existingId);
    } else {
      const targetId = identities.some((x) => x.id === inc.id)
        ? `${inc.id}-${identities.length}`
        : inc.id;
      identities.push({ ...inc, id: targetId });
      identityKeyToId.set(key, targetId);
      identityIdMap.set(inc.id, targetId);
      stats.identitiesAdded += 1;
    }
  }

  // 2. Merge groups (dedupe by normalized name) and build oldId -> targetId map
  const groups: SshGroup[] = [...local.groups];
  const groupIdMap = new Map<string, string>();
  const groupNameToId = new Map<string, string>();
  for (const g of groups) {
    groupNameToId.set(g.name.trim().toLowerCase(), g.id);
  }
  for (const inc of incoming.groups) {
    const key = inc.name.trim().toLowerCase();
    const existingId = groupNameToId.get(key);
    if (existingId) {
      groupIdMap.set(inc.id, existingId);
    } else {
      const targetId = groups.some((x) => x.id === inc.id)
        ? `${inc.id}-${groups.length}`
        : inc.id;
      groups.push({
        ...inc,
        id: targetId,
        default_identity_id: inc.default_identity_id
          ? (identityIdMap.get(inc.default_identity_id) ?? inc.default_identity_id)
          : null,
      });
      groupNameToId.set(key, targetId);
      groupIdMap.set(inc.id, targetId);
      stats.groupsAdded += 1;
    }
  }

  // 3. Merge snippets (dedupe by label + command) and build oldId -> targetId map
  const snippets: SshSnippet[] = [...local.snippets];
  const snippetIdMap = new Map<string, string>();
  const snippetKeyToId = new Map<string, string>();
  for (const sn of snippets) {
    snippetKeyToId.set(
      `${sn.label.trim().toLowerCase()}|${sn.command.trim()}`,
      sn.id,
    );
  }
  for (const inc of incoming.snippets) {
    const key = `${inc.label.trim().toLowerCase()}|${inc.command.trim()}`;
    const existingId = snippetKeyToId.get(key);
    if (existingId) {
      snippetIdMap.set(inc.id, existingId);
    } else {
      const targetId = snippets.some((x) => x.id === inc.id)
        ? `${inc.id}-${snippets.length}`
        : inc.id;
      snippets.push({ ...inc, id: targetId });
      snippetKeyToId.set(key, targetId);
      snippetIdMap.set(inc.id, targetId);
      stats.snippetsAdded += 1;
    }
  }

  // 4. Merge hosts — duplicate identification by normalized host IP / address
  const hosts: SshHost[] = [...local.hosts];
  const ipToIndex = new Map<string, number>();
  hosts.forEach((h, idx) => {
    const norm = normalizeHostIp(h.address);
    if (norm && !ipToIndex.has(norm)) {
      ipToIndex.set(norm, idx);
    }
  });

  for (const incRaw of incoming.hosts) {
    const normIp = normalizeHostIp(incRaw.address);
    if (!normIp) continue;

    const remapped: SshHost = {
      ...incRaw,
      group_id: incRaw.group_id
        ? (groupIdMap.get(incRaw.group_id) ?? incRaw.group_id)
        : null,
      identity_id: incRaw.identity_id
        ? (identityIdMap.get(incRaw.identity_id) ?? incRaw.identity_id)
        : null,
      startup_snippet_id: incRaw.startup_snippet_id
        ? (snippetIdMap.get(incRaw.startup_snippet_id) ?? incRaw.startup_snippet_id)
        : null,
    };

    const existingIdx = ipToIndex.get(normIp);
    if (existingIdx !== undefined) {
      stats.duplicateIps.push(incRaw.address.trim());
      if (policy === "skip") {
        stats.hostsSkipped += 1;
        continue;
      }
      const existing = hosts[existingIdx];
      if (policy === "overwrite") {
        hosts[existingIdx] = {
          ...remapped,
          id: existing.id,
        };
        stats.hostsUpdated += 1;
      } else {
        // "merge": preserve local non-empty values, fill missing fields from incoming, union tags
        const mergedTags = Array.from(
          new Set([...(existing.tags ?? []), ...(remapped.tags ?? [])]),
        );
        hosts[existingIdx] = {
          ...existing,
          label: existing.label?.trim() ? existing.label : remapped.label,
          port: existing.port || remapped.port || 22,
          group_id: existing.group_id ?? remapped.group_id,
          tags: mergedTags,
          os_icon: existing.os_icon || remapped.os_icon,
          username: existing.username || remapped.username,
          password: existing.password || remapped.password,
          identity_id: existing.identity_id ?? remapped.identity_id,
          key_path: existing.key_path || remapped.key_path,
          agent_forwarding: existing.agent_forwarding || remapped.agent_forwarding,
          startup_snippet_id: existing.startup_snippet_id ?? remapped.startup_snippet_id,
          jump_host: existing.jump_host || remapped.jump_host,
          notes: existing.notes || remapped.notes,
          color_theme: existing.color_theme || remapped.color_theme,
        };
        stats.hostsUpdated += 1;
      }
    } else {
      const targetId = hosts.some((x) => x.id === remapped.id)
        ? `${remapped.id}-${hosts.length}`
        : remapped.id;
      const newHost = { ...remapped, id: targetId };
      ipToIndex.set(normIp, hosts.length);
      hosts.push(newHost);
      stats.hostsAdded += 1;
    }
  }

  return {
    merged: {
      groups,
      identities,
      snippets,
      hosts,
      default_terminal_theme:
        local.default_terminal_theme ?? incoming.default_terminal_theme ?? null,
    },
    stats,
  };
}
