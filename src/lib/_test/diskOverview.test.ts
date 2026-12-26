import { describe, expect, it } from "vitest";
import {
  buildStackedSegments,
  computeDriveUsage,
  getUsageBarTone,
  sortOverviewItems,
} from "../diskOverview";
import type { DiskUsageItem, DriveInfo } from "../../types/vfs";

describe("diskOverview helpers", () => {
  it("computes drive usage and clamps values cleanly", () => {
    const drive: DriveInfo = {
      name: "nvme0n1p2",
      label: "Root Filesystem",
      device_path: "/dev/nvme0n1p2",
      mount_point: "/",
      fs_type: "ext4",
      total_bytes: 1000,
      used_bytes: 750,
      free_bytes: 250,
      is_removable: false,
    };
    const summary = computeDriveUsage(drive);
    expect(summary.hasUsageData).toBe(true);
    expect(summary.used).toBe(750);
    expect(summary.free).toBe(250);
    expect(summary.percent).toBeCloseTo(75);
    expect(getUsageBarTone(summary.percent)).toBe("bg-amber-500");
    expect(getUsageBarTone(92)).toBe("bg-rose-500");
    expect(getUsageBarTone(40)).toBe("bg-emerald-500");
  });

  it("handles drives without usage stats", () => {
    const drive: DriveInfo = {
      name: "internal",
      label: "Internal Storage",
      device_path: "/storage/emulated/0",
      mount_point: "/storage/emulated/0",
      fs_type: "fuse",
      total_bytes: 0,
      is_removable: false,
    };
    const summary = computeDriveUsage(drive);
    expect(summary.hasUsageData).toBe(false);
    expect(summary.percent).toBe(0);
  });

  it("builds stacked segments and groups overflow into Other", () => {
    const items: DiskUsageItem[] = [
      { name: "Downloads", path: "/h/Downloads", group: "home", size: 500, file_count: 5, is_restricted: false },
      { name: "Videos", path: "/h/Videos", group: "home", size: 300, file_count: 3, is_restricted: false },
      { name: "Documents", path: "/h/Documents", group: "home", size: 150, file_count: 2, is_restricted: false },
      { name: "Music", path: "/h/Music", group: "home", size: 50, file_count: 1, is_restricted: false },
      { name: "Restricted", path: "/root", group: "system", size: 999, file_count: 0, is_restricted: true },
    ];
    const { segments, totalSize } = buildStackedSegments(items, 2);
    expect(totalSize).toBe(1000);
    expect(segments).toHaveLength(3);
    expect(segments[0].label).toBe("Downloads");
    expect(segments[1].label).toBe("Videos");
    expect(segments[2].isOther).toBe(true);
    expect(segments[2].size).toBe(200);
    expect(segments[2].label).toBe("Other (2)");
  });

  it("sorts restricted items last and largest items first", () => {
    const items: DiskUsageItem[] = [
      { name: "Root", path: "/root", group: "system", size: 0, file_count: 0, is_restricted: true },
      { name: "Small", path: "/s", group: "home", size: 10, file_count: 1, is_restricted: false },
      { name: "Big", path: "/b", group: "home", size: 100, file_count: 2, is_restricted: false },
    ];
    const sorted = sortOverviewItems(items);
    expect(sorted.map((i) => i.name)).toEqual(["Big", "Small", "Root"]);
  });
});
