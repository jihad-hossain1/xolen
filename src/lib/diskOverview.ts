import type { DiskUsageItem, DriveInfo } from "../types/vfs";

export interface DriveUsageSummary {
  used: number;
  free: number;
  total: number;
  percent: number;
  hasUsageData: boolean;
}

export function computeDriveUsage(drive: DriveInfo): DriveUsageSummary {
  const total = Math.max(0, drive.total_bytes || 0);
  const rawUsed = Math.max(0, drive.used_bytes ?? 0);
  const rawFree = Math.max(0, drive.free_bytes ?? 0);
  const hasUsageData = total > 0 && (rawUsed > 0 || rawFree > 0);
  const used = hasUsageData
    ? rawUsed > 0
      ? Math.min(total, rawUsed)
      : Math.max(0, total - rawFree)
    : 0;
  const free = hasUsageData
    ? rawFree > 0
      ? Math.min(total, rawFree)
      : Math.max(0, total - used)
    : 0;
  const percent = total > 0 && hasUsageData ? Math.min(100, (used / total) * 100) : 0;
  return { used, free, total, percent, hasUsageData };
}

export interface StackedBarSegment {
  key: string;
  label: string;
  path: string | null;
  size: number;
  percent: number;
  colorClass: string;
  isOther?: boolean;
}

export const OVERVIEW_BAR_COLORS = [
  "bg-amber-500",
  "bg-sky-500",
  "bg-emerald-500",
  "bg-violet-500",
  "bg-rose-500",
  "bg-cyan-500",
  "bg-orange-500",
  "bg-teal-500",
];

/**
 * Builds proportional segments for the horizontal stacked bar from scanned directory items.
 * Keeps top `maxSegments` items and rolls the remainder into an "Other" segment.
 */
export function buildStackedSegments(
  items: DiskUsageItem[],
  maxSegments = 7,
): { segments: StackedBarSegment[]; totalSize: number } {
  const positive = items
    .filter((item) => !item.is_restricted && item.size > 0)
    .slice()
    .sort((a, b) => b.size - a.size);

  const totalSize = positive.reduce((sum, item) => sum + item.size, 0);
  if (totalSize <= 0) {
    return { segments: [], totalSize: 0 };
  }

  const head = positive.slice(0, maxSegments);
  const tail = positive.slice(maxSegments);

  const segments: StackedBarSegment[] = head.map((item, idx) => ({
    key: item.path,
    label: item.name,
    path: item.path,
    size: item.size,
    percent: (item.size / totalSize) * 100,
    colorClass: OVERVIEW_BAR_COLORS[idx % OVERVIEW_BAR_COLORS.length],
  }));

  const otherSize = tail.reduce((sum, item) => sum + item.size, 0);
  if (otherSize > 0) {
    segments.push({
      key: "__other__",
      label: `Other (${tail.length})`,
      path: null,
      size: otherSize,
      percent: (otherSize / totalSize) * 100,
      colorClass: "bg-zinc-600",
      isOther: true,
    });
  }

  return { segments, totalSize };
}

export function sortOverviewItems(items: DiskUsageItem[]): DiskUsageItem[] {
  return items.slice().sort((a, b) => {
    if (a.is_restricted !== b.is_restricted) return a.is_restricted ? 1 : -1;
    if (b.size !== a.size) return b.size - a.size;
    return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
  });
}

export function getUsageBarTone(percent: number): string {
  if (percent >= 90) return "bg-rose-500";
  if (percent >= 75) return "bg-amber-500";
  return "bg-emerald-500";
}
