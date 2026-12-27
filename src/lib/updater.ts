import type { AppConfig, UpdateCheckResult } from "../types/vfs";

export const AUTO_CHECK_INTERVAL_SECS = 12 * 60 * 60; // 12 hours
export const SNOOZE_DURATION_SECS = 24 * 60 * 60; // 24 hours
export const LAST_RUN_VERSION_KEY = "xolen.updater.lastRunVersion.v1";

export function getUpdatePingUrl(): string {
  const raw = (import.meta.env.VITE_UPDATE_PING_URL as string | undefined) ?? "";
  return raw.trim();
}

export function shouldRunAutoCheck(
  config: Pick<AppConfig, "update_auto_check" | "update_last_checked_secs">,
  nowSecs: number,
): boolean {
  if (config.update_auto_check === false) return false;
  const last = config.update_last_checked_secs ?? 0;
  if (last <= 0) return true;
  return nowSecs - last >= AUTO_CHECK_INTERVAL_SECS;
}

export function shouldShowUpdateBanner(
  result: UpdateCheckResult | null,
  config: Pick<AppConfig, "update_skipped_version" | "update_snoozed_until_secs">,
  dismissedThisSession: boolean,
  nowSecs: number,
): boolean {
  if (!result || !result.update_available || dismissedThisSession) return false;
  if (
    config.update_skipped_version &&
    config.update_skipped_version.trim() === result.latest_version.trim()
  ) {
    return false;
  }
  const snoozedUntil = config.update_snoozed_until_secs ?? 0;
  if (snoozedUntil > nowSecs) return false;
  return true;
}

export function generateUuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function ensureInstallId(
  existing: string | undefined,
  generator: () => string = generateUuidV4,
): { id: string; created: boolean } {
  const trimmed = (existing ?? "").trim();
  if (trimmed.length >= 8) {
    return { id: trimmed, created: false };
  }
  return { id: generator(), created: true };
}

export function getPackageKindLabel(kind: string): string {
  switch (kind) {
    case "appimage":
      return "Linux AppImage";
    case "deb":
      return "Linux DEB";
    case "rpm":
      return "Linux RPM";
    case "windows-portable":
      return "Windows Portable";
    case "windows-installer":
      return "Windows Installer";
    case "android-apk":
      return "Android APK";
    case "ios":
      return "iOS";
    default:
      return kind ? kind : "Unknown";
  }
}

export function formatReleaseNotesPreview(notes: string, maxLines = 12): string {
  const cleaned = notes.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return "No release notes provided for this version.";
  const lines = cleaned.split("\n");
  if (lines.length <= maxLines) return cleaned;
  return `${lines.slice(0, maxLines).join("\n")}\n…`;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return idx === 0 ? `${Math.round(value)} ${units[idx]}` : `${value.toFixed(1)} ${units[idx]}`;
}

export function formatLastCheckedLabel(epochSecs: number | undefined): string {
  if (!epochSecs || epochSecs <= 0) return "Never";
  const dt = new Date(epochSecs * 1000);
  if (Number.isNaN(dt.getTime())) return "Never";
  return dt.toLocaleString();
}

export function buildInstallPingPayload(params: {
  installId: string;
  version: string;
  os: string;
  arch: string;
  packageKind: string;
  event: "check" | "updated";
  nowSecs?: number;
}) {
  return {
    install_id: params.installId,
    version: params.version,
    os: params.os,
    arch: params.arch,
    package_kind: params.packageKind,
    event: params.event,
    timestamp_secs: params.nowSecs ?? Math.floor(Date.now() / 1000),
  };
}
