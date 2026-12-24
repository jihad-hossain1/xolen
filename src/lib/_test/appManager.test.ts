import { describe, expect, it } from "vitest";
import {
  canLaunchApp,
  canUninstallApp,
  filterApps,
  getAppSourceBadgeLabel,
  getPlatformAppFilters,
  parseAndroidAppsJson,
} from "../appManager";
import type { LinuxAppInfo } from "../../types/vfs";

const SAMPLE_APPS: LinuxAppInfo[] = [
  {
    id: "org.mozilla.firefox",
    name: "Firefox",
    comment: "Web Browser",
    source: "flatpak",
    exec: "flatpak run org.mozilla.firefox",
    path: null,
    version: "130.0",
    categories: ["Flatpak"],
    is_system: false,
    origin: "flathub",
  },
  {
    id: "com.example.local",
    name: "Local Flatpak",
    comment: "Custom remote",
    source: "flatpak",
    exec: "flatpak run com.example.local",
    path: null,
    version: "1.0",
    categories: ["Flatpak"],
    is_system: false,
    origin: "fedora",
  },
  {
    id: "htop",
    name: "htop",
    comment: "Interactive process viewer",
    source: "deb",
    exec: null,
    path: null,
    version: "3.3.0",
    categories: ["utils"],
    is_system: false,
    origin: "dpkg",
  },
  {
    id: "vscode",
    name: "Visual Studio Code",
    comment: "Microsoft",
    source: "windows_exe",
    exec: "C:\\Program Files\\VSCode\\Code.exe",
    path: "C:\\Program Files\\VSCode",
    version: "1.95",
    categories: ["EXE"],
    is_system: false,
    uninstall_command: "\"C:\\Program Files\\VSCode\\unins000.exe\"",
  },
];

describe("appManager helpers", () => {
  it("returns platform-specific source filter options", () => {
    expect(getPlatformAppFilters("linux").map((o) => o.value)).toEqual([
      "all",
      "desktop",
      "flatpak",
      "flathub",
      "deb",
      "rpm",
      "app_image",
    ]);
    expect(getPlatformAppFilters("windows").map((o) => o.value)).toEqual([
      "all",
      "windows_exe",
      "windows_msi",
    ]);
    expect(getPlatformAppFilters("android").map((o) => o.value)).toEqual([
      "all",
      "android_apk",
    ]);
  });

  it("filters by Flathub origin, source, and text query", () => {
    expect(filterApps(SAMPLE_APPS, "flathub", "").map((a) => a.id)).toEqual([
      "org.mozilla.firefox",
    ]);
    expect(filterApps(SAMPLE_APPS, "flatpak", "").length).toBe(2);
    expect(filterApps(SAMPLE_APPS, "deb", "process").map((a) => a.id)).toEqual([
      "htop",
    ]);
  });

  it("computes badges, launchability, and uninstallability cleanly", () => {
    expect(getAppSourceBadgeLabel(SAMPLE_APPS[0])).toBe("Flathub");
    expect(getAppSourceBadgeLabel(SAMPLE_APPS[1])).toBe("Flatpak");
    expect(getAppSourceBadgeLabel(SAMPLE_APPS[2])).toBe(".deb");
    expect(canLaunchApp(SAMPLE_APPS[2])).toBe(false);
    expect(canUninstallApp(SAMPLE_APPS[2])).toBe(true);
    expect(canUninstallApp(SAMPLE_APPS[3])).toBe(true);
    expect(
      canUninstallApp({ ...SAMPLE_APPS[3], uninstall_command: null }),
    ).toBe(false);
  });

  it("parses Android PackageManager JSON safely and sorts by name", () => {
    const raw = JSON.stringify([
      { id: "org.termux", name: "Termux", version: "0.118", path: "/data/app/termux/base.apk", is_system: false },
      { id: "com.android.chrome", name: "Chrome", version: "129", path: "/data/app/chrome/base.apk", is_system: false },
    ]);
    const list = parseAndroidAppsJson(raw);
    expect(list.map((a) => a.name)).toEqual(["Chrome", "Termux"]);
    expect(list[0].source).toBe("android_apk");
    expect(parseAndroidAppsJson("invalid")).toEqual([]);
  });
});
