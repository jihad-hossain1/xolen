import type { SshGroup, SshHost, SshIdentity, SshKeyKind } from "../types/vfs";

export type ImportedKeyFileRole = "private" | "public" | "certificate";

export function formatKeyTypeSubtitle(identity: Pick<SshIdentity, "kind" | "key_type">): string {
  const ktype = identity.key_type?.trim();
  if (ktype) return `Type ${ktype}`;
  const kind: SshKeyKind = identity.kind ?? "key";
  if (kind === "certificate") return "Type Certificate";
  if (kind === "fido2") return "Type FIDO2";
  if (kind === "password") return "Type Password";
  return "Type unknown";
}

export function countHostsUsingIdentity(
  identityId: string,
  hosts: SshHost[],
  groups: SshGroup[],
): number {
  const groupDefaults = new Set(
    groups.filter((g) => g.default_identity_id === identityId).map((g) => g.id),
  );
  let count = 0;
  for (const h of hosts) {
    if (h.identity_id === identityId) {
      count += 1;
    } else if (!h.identity_id && h.group_id && groupDefaults.has(h.group_id)) {
      count += 1;
    }
  }
  return count;
}

export function filterKeychainIdentities(
  identities: SshIdentity[],
  query: string,
): SshIdentity[] {
  const q = query.trim().toLowerCase();
  if (!q) return identities;
  return identities.filter((id) => {
    return (
      id.label.toLowerCase().includes(q) ||
      (id.username ?? "").toLowerCase().includes(q) ||
      (id.key_type ?? "").toLowerCase().includes(q) ||
      (id.kind ?? "").toLowerCase().includes(q) ||
      (id.fingerprint ?? "").toLowerCase().includes(q) ||
      (id.key_path ?? "").toLowerCase().includes(q)
    );
  });
}

export function classifyImportedKeyFile(fileName: string): ImportedKeyFileRole {
  const lower = fileName.trim().toLowerCase();
  if (lower.endsWith("-cert.pub") || lower.endsWith(".cert")) {
    return "certificate";
  }
  if (lower.endsWith(".pub")) {
    return "public";
  }
  return "private";
}

export function suggestKeyLabel(fileNameOrPath: string): string {
  const base = fileNameOrPath.split(/[\\/]/).filter(Boolean).pop() ?? "";
  const stripped = base
    .replace(/-cert\.pub$/i, "")
    .replace(/\.(pem|key|pub|ppk|cert)$/i, "")
    .trim();
  return stripped || "Imported Key";
}

export function buildSshCopyIdCommand(
  host: string,
  port: number | null | undefined,
  username: string | null | undefined,
  keyPath: string | null | undefined,
): string {
  const parts = ["ssh-copy-id"];
  if (port && port !== 22) {
    parts.push("-p", String(port));
  }
  if (keyPath?.trim()) {
    const clean = keyPath.trim();
    const pubPath = clean.endsWith(".pub") ? clean : `${clean}.pub`;
    parts.push("-i", pubPath);
  }
  const target = username?.trim() ? `${username.trim()}@${host.trim()}` : host.trim();
  parts.push(target);
  return parts.join(" ");
}

export function formatCertValidityTimestamp(unixSecs: number): string {
  if (!unixSecs || unixSecs === 0) return "Beginning of time";
  // OpenSSH uses u64::MAX (or JS max safe) for "forever"
  if (unixSecs >= 18446744073709550000 || unixSecs > 253402300799) return "No expiration";
  const d = new Date(unixSecs * 1000);
  if (Number.isNaN(d.getTime())) return String(unixSecs);
  return d.toISOString().slice(0, 10);
}

export function buildAuthorizedKeysAppendCommand(publicKey: string): string {
  const clean = publicKey.trim().replace(/'/g, "'\\''");
  return `mkdir -p ~/.ssh && chmod 700 ~/.ssh && touch ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys && (grep -qxF '${clean}' ~/.ssh/authorized_keys || printf '%s\\n' '${clean}' >> ~/.ssh/authorized_keys)`;
}
