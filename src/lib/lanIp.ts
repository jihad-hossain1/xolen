import type { LanIpHistoryEntry, LanPeerInfo, NetworkInterfaceInfo } from "../types/vfs";

export const MAX_LAN_IP_HISTORY = 20;

export interface ParsedIpValidation {
  valid: boolean;
  normalized: string;
  isCidr: boolean;
  isIpv6: boolean;
  isPrivate: boolean;
  error: string | null;
}

export interface IpSuggestionOption {
  value: string;
  title: string;
  subtitle: string;
  badge: string;
  source: "history" | "interface" | "peer" | "preset";
  isPrivate: boolean;
  isHistory: boolean;
  label?: string | null;
}

function parseIpv4(raw: string): number[] | null {
  const parts = raw.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const p of parts) {
    if (!/^\d+$/.test(p)) return null;
    if (p.length > 1 && p.startsWith("0")) return null;
    const n = Number(p);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    octets.push(n);
  }
  return octets;
}

function parseIpv6ToHextets(raw: string): number[] | null {
  let input = raw.toLowerCase();
  if (input.includes("%")) return null;
  const doubleColonIdx = input.indexOf("::");
  if (doubleColonIdx !== -1 && input.indexOf("::", doubleColonIdx + 2) !== -1) {
    return null;
  }

  // Handle embedded IPv4 tail (e.g. ::ffff:192.168.1.5)
  const lastColon = input.lastIndexOf(":");
  if (lastColon !== -1 && input.slice(lastColon + 1).includes(".")) {
    const v4 = parseIpv4(input.slice(lastColon + 1));
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    input = `${input.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const parsePart = (part: string): number[] | null => {
    if (part === "") return [];
    const tokens = part.split(":");
    const nums: number[] = [];
    for (const t of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(t)) return null;
      nums.push(parseInt(t, 16));
    }
    return nums;
  };

  if (doubleColonIdx === -1) {
    const full = parsePart(input);
    return full && full.length === 8 ? full : null;
  }

  const left = parsePart(input.slice(0, doubleColonIdx));
  const right = parsePart(input.slice(doubleColonIdx + 2));
  if (!left || !right) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function isIpv4Mapped(hextets: number[]): number[] | null {
  const isMapped =
    hextets[0] === 0 &&
    hextets[1] === 0 &&
    hextets[2] === 0 &&
    hextets[3] === 0 &&
    hextets[4] === 0 &&
    hextets[5] === 0xffff;
  if (!isMapped) return null;
  return [
    (hextets[6] >> 8) & 0xff,
    hextets[6] & 0xff,
    (hextets[7] >> 8) & 0xff,
    hextets[7] & 0xff,
  ];
}

export function isPrivateIpv4Octets(o: number[]): boolean {
  const [a, b] = o;
  if (a === 0 && o[1] === 0 && o[2] === 0 && o[3] === 0) return true; // 0.0.0.0
  if (a === 10) return true; // RFC1918
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT / Tailscale
  return false;
}

export function isPrivateIpv6Hextets(h: number[]): boolean {
  const allZero = h.every((x) => x === 0);
  if (allZero) return true; // ::
  const isLoopback = h.slice(0, 7).every((x) => x === 0) && h[7] === 1;
  if (isLoopback) return true; // ::1
  if ((h[0] & 0xfe00) === 0xfc00) return true; // ULA fc00::/7
  if ((h[0] & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  return false;
}

function ipv4ToU32(o: number[]): number {
  return (((o[0] << 24) >>> 0) + (o[1] << 16) + (o[2] << 8) + o[3]) >>> 0;
}

function u32ToIpv4(n: number): number[] {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function ipv6ToBigInt(h: number[]): bigint {
  let acc = 0n;
  for (const part of h) {
    acc = (acc << 16n) | BigInt(part);
  }
  return acc;
}

function bigIntToIpv6(v: bigint): number[] {
  const out: number[] = [];
  let cur = v;
  for (let i = 0; i < 8; i++) {
    out.unshift(Number(cur & 0xffffn));
    cur >>= 16n;
  }
  return out;
}

export function validateIpOrCidr(raw: string, allowCidr = true): ParsedIpValidation {
  const trimmed = raw.trim();
  if (!trimmed) {
    return {
      valid: false,
      normalized: "",
      isCidr: false,
      isIpv6: false,
      isPrivate: false,
      error: "IP address cannot be empty",
    };
  }

  const slashIdx = trimmed.indexOf("/");
  const isCidr = slashIdx !== -1;
  if (isCidr && !allowCidr) {
    return {
      valid: false,
      normalized: trimmed,
      isCidr: true,
      isIpv6: false,
      isPrivate: false,
      error: "Enter a single IP address (no /CIDR prefix for bind IP)",
    };
  }

  const ipRaw = (isCidr ? trimmed.slice(0, slashIdx) : trimmed)
    .trim()
    .replace(/^\[/, "")
    .replace(/\]$/, "");
  const prefixRaw = isCidr ? trimmed.slice(slashIdx + 1).trim() : null;

  const v4 = parseIpv4(ipRaw);
  if (v4) {
    let prefixLen = 32;
    if (prefixRaw !== null) {
      if (!/^\d+$/.test(prefixRaw)) {
        return {
          valid: false,
          normalized: trimmed,
          isCidr: true,
          isIpv6: false,
          isPrivate: false,
          error: "Invalid CIDR prefix length",
        };
      }
      prefixLen = Number(prefixRaw);
      if (prefixLen < 0 || prefixLen > 32) {
        return {
          valid: false,
          normalized: trimmed,
          isCidr: true,
          isIpv6: false,
          isPrivate: false,
          error: "IPv4 CIDR prefix must be between 0 and 32",
        };
      }
    }

    if (prefixLen === 32) {
      return {
        valid: true,
        normalized: v4.join("."),
        isCidr: false,
        isIpv6: false,
        isPrivate: isPrivateIpv4Octets(v4),
        error: null,
      };
    }

    const mask = prefixLen === 0 ? 0 : (0xffffffff << (32 - prefixLen)) >>> 0;
    const net = (ipv4ToU32(v4) & mask) >>> 0;
    const end = (net | (~mask >>> 0)) >>> 0;
    const isPrivate =
      prefixLen > 0 &&
      isPrivateIpv4Octets(u32ToIpv4(net)) &&
      isPrivateIpv4Octets(u32ToIpv4(end));
    return {
      valid: true,
      normalized: `${u32ToIpv4(net).join(".")}/${prefixLen}`,
      isCidr: true,
      isIpv6: false,
      isPrivate,
      error: null,
    };
  }

  const v6 = parseIpv6ToHextets(ipRaw);
  if (v6) {
    const mapped = isIpv4Mapped(v6);
    if (mapped) {
      const converted =
        prefixRaw !== null ? `${mapped.join(".")}/${prefixRaw}` : mapped.join(".");
      return validateIpOrCidr(converted, allowCidr);
    }

    let prefixLen = 128;
    if (prefixRaw !== null) {
      if (!/^\d+$/.test(prefixRaw)) {
        return {
          valid: false,
          normalized: trimmed,
          isCidr: true,
          isIpv6: true,
          isPrivate: false,
          error: "Invalid IPv6 CIDR prefix length",
        };
      }
      prefixLen = Number(prefixRaw);
      if (prefixLen < 0 || prefixLen > 128) {
        return {
          valid: false,
          normalized: trimmed,
          isCidr: true,
          isIpv6: true,
          isPrivate: false,
          error: "IPv6 CIDR prefix must be between 0 and 128",
        };
      }
    }

    const allOnes = (1n << 128n) - 1n;
    const mask = prefixLen === 0 ? 0n : (allOnes << BigInt(128 - prefixLen)) & allOnes;
    const net = ipv6ToBigInt(v6) & mask;
    const end = net | (~mask & allOnes);
    const isPrivate =
      prefixLen > 0 &&
      isPrivateIpv6Hextets(bigIntToIpv6(net)) &&
      isPrivateIpv6Hextets(bigIntToIpv6(end));

    return {
      valid: true,
      normalized: isCidr && prefixLen < 128 ? `${ipRaw.toLowerCase()}/${prefixLen}` : ipRaw.toLowerCase(),
      isCidr: isCidr && prefixLen < 128,
      isIpv6: true,
      isPrivate,
      error: null,
    };
  }

  return {
    valid: false,
    normalized: trimmed,
    isCidr,
    isIpv6: false,
    isPrivate: false,
    error: `Invalid IP address${allowCidr ? " or CIDR" : ""}: "${trimmed}"`,
  };
}

export function upsertIpHistory(
  history: LanIpHistoryEntry[],
  value: string,
  label?: string | null,
  nowSecs = Math.floor(Date.now() / 1000),
  cap = MAX_LAN_IP_HISTORY,
): LanIpHistoryEntry[] {
  const cleanVal = value.trim();
  if (!cleanVal) return history.slice(0, cap);
  const existing = history.find((e) => e.value.toLowerCase() === cleanVal.toLowerCase());
  const cleanLabel =
    label !== undefined
      ? label?.trim() || null
      : existing?.label?.trim() || null;

  const rest = history.filter((e) => e.value.toLowerCase() !== cleanVal.toLowerCase());
  return [
    {
      value: cleanVal,
      label: cleanLabel,
      last_used_secs: nowSecs,
    },
    ...rest,
  ].slice(0, cap);
}

export function updateIpHistoryLabel(
  history: LanIpHistoryEntry[],
  value: string,
  label: string,
): LanIpHistoryEntry[] {
  const target = value.trim().toLowerCase();
  const cleanLabel = label.trim() || null;
  return history.map((entry) =>
    entry.value.toLowerCase() === target ? { ...entry, label: cleanLabel } : entry,
  );
}

export function removeIpHistoryEntry(
  history: LanIpHistoryEntry[],
  value: string,
): LanIpHistoryEntry[] {
  const target = value.trim().toLowerCase();
  return history.filter((entry) => entry.value.toLowerCase() !== target);
}

export function buildIpSuggestions(params: {
  mode: "bind" | "client";
  history: LanIpHistoryEntry[];
  interfaces: NetworkInterfaceInfo[];
  peers: LanPeerInfo[];
  query: string;
}): IpSuggestionOption[] {
  const { mode, history, interfaces, peers, query } = params;
  const q = query.trim().toLowerCase();
  const options: IpSuggestionOption[] = [];
  const seen = new Set<string>();

  const pushUnique = (opt: IpSuggestionOption) => {
    const key = opt.value.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    options.push(opt);
  };

  if (mode === "bind") {
    pushUnique({
      value: "0.0.0.0",
      title: "All Interfaces (0.0.0.0)",
      subtitle: "Listen on Wi-Fi, Ethernet, VPN, and localhost",
      badge: "default",
      source: "preset",
      isPrivate: true,
      isHistory: false,
    });
  }

  for (const h of history) {
    const check = validateIpOrCidr(h.value, mode === "client");
    pushUnique({
      value: h.value,
      title: h.label ? `${h.label}` : h.value,
      subtitle: h.label ? h.value : "Previously used",
      badge: "saved",
      source: "history",
      isPrivate: check.valid ? check.isPrivate : false,
      isHistory: true,
      label: h.label ?? null,
    });
  }

  if (mode === "bind") {
    for (const iface of interfaces) {
      pushUnique({
        value: iface.ip,
        title: `${iface.ip}`,
        subtitle: `${iface.name}${iface.is_ipv6 ? " · IPv6" : " · IPv4"}`,
        badge: iface.kind_hint,
        source: "interface",
        isPrivate: iface.is_private,
        isHistory: false,
      });
    }
  } else {
    for (const peer of peers) {
      const check = validateIpOrCidr(peer.ip, true);
      const parts = peer.hostname
        ? [peer.ip, peer.vendor, peer.mac, peer.interface].filter(Boolean)
        : [peer.vendor, peer.mac, peer.interface, peer.source].filter(Boolean);
      pushUnique({
        value: peer.ip,
        title: peer.hostname ? peer.hostname : peer.ip,
        subtitle: parts.length > 0 ? parts.join(" · ") : peer.source,
        badge: peer.source === "scan" ? "online" : peer.source,
        source: "peer",
        isPrivate: check.valid ? check.isPrivate : true,
        isHistory: false,
        label: peer.hostname ?? peer.vendor ?? null,
      });
    }
    for (const iface of interfaces) {
      pushUnique({
        value: iface.ip,
        title: `${iface.ip}`,
        subtitle: `This device · ${iface.name}`,
        badge: iface.kind_hint,
        source: "interface",
        isPrivate: iface.is_private,
        isHistory: false,
      });
    }
  }

  if (!q) return options;
  return options.filter((opt) => {
    const haystack = `${opt.value} ${opt.title} ${opt.subtitle} ${opt.badge}`.toLowerCase();
    return haystack.includes(q);
  });
}

export function deriveSubnetCidr(ip: string): string | null {
  const v4 = parseIpv4(ip.trim());
  if (!v4) return null;
  if (v4[0] === 0 || v4[0] === 127) return null;
  return `${v4[0]}.${v4[1]}.${v4[2]}.0/24`;
}
