import type { AppSource, LinuxAppInfo } from "../types/vfs";

export interface AppSourceFilterOption {
  value: string;
  label: string;
}

export function getPlatformAppFilters(platform: string): AppSourceFilterOption[] {
  if (platform === "windows") {
    return [
      { value: "all", label: "All Sources" },
      { value: "windows_exe", label: "Windows (.exe)" },
      { value: "windows_msi", label: "Windows MSI (.msi)" },
    ];
  }
  if (platform === "android") {
    return [
      { value: "all", label: "All Sources" },
      { value: "android_apk", label: "Android Apps (.apk)" },
    ];
  }
  return [
    { value: "all", label: "All Sources" },
    { value: "desktop", label: ".desktop Apps" },
    { value: "flatpak", label: "Flatpak (All)" },
    { value: "flathub", label: "Flathub" },
    { value: "deb", label: ".deb Packages" },
    { value: "rpm", label: ".rpm Packages" },
    { value: "app_image", label: "AppImage" },
  ];
}

export function getAppSourceBadgeLabel(app: LinuxAppInfo): string {
  switch (app.source) {
    case "desktop":
      return ".desktop";
    case "flatpak":
      return app.origin && app.origin.toLowerCase() === "flathub"
        ? "Flathub"
        : "Flatpak";
    case "app_image":
      return "AppImage";
    case "deb":
      return ".deb";
    case "rpm":
      return ".rpm";
    case "windows_exe":
      return ".exe";
    case "windows_msi":
      return ".msi";
    case "android_apk":
      return ".apk";
    case "system_package":
      return "Package";
  }
}

export function canLaunchApp(app: LinuxAppInfo): boolean {
  if (app.source === "deb" || app.source === "rpm" || app.source === "system_package") {
    return false;
  }
  if (app.source === "windows_exe" || app.source === "windows_msi") {
    return Boolean(app.exec || app.path);
  }
  return true;
}

export function canUninstallApp(app: LinuxAppInfo): boolean {
  switch (app.source) {
    case "flatpak":
    case "app_image":
    case "deb":
    case "rpm":
    case "android_apk":
      return true;
    case "windows_exe":
    case "windows_msi":
      return Boolean(app.uninstall_command);
    default:
      return false;
  }
}

export function getUninstallWarning(source: AppSource): string {
  switch (source) {
    case "flatpak":
      return "This will uninstall the Flatpak application from your system.";
    case "app_image":
      return "This will move the .AppImage file to your Trash (you can restore it later).";
    case "deb":
      return "This will remove the .deb package using administrator privileges (pkexec apt/dpkg).";
    case "rpm":
      return "This will remove the .rpm package using administrator privileges (pkexec dnf/rpm).";
    case "windows_exe":
    case "windows_msi":
      return "This will launch the application's Windows uninstaller.";
    case "android_apk":
      return "This will open Android's system uninstall prompt for this package.";
    default:
      return "This will remove the selected application.";
  }
}

export function filterApps(
  apps: LinuxAppInfo[],
  sourceFilter: string,
  query: string,
): LinuxAppInfo[] {
  const q = query.trim().toLowerCase();
  return apps.filter((a) => {
    if (sourceFilter === "flathub") {
      if (a.source !== "flatpak") return false;
      if ((a.origin ?? "").toLowerCase() !== "flathub") return false;
    } else if (sourceFilter !== "all" && a.source !== sourceFilter) {
      return false;
    }
    if (!q) return true;
    return (
      a.name.toLowerCase().includes(q) ||
      a.id.toLowerCase().includes(q) ||
      (a.comment ?? "").toLowerCase().includes(q) ||
      (a.origin ?? "").toLowerCase().includes(q)
    );
  });
}

export function parseAndroidAppsJson(raw: string): LinuxAppInfo[] {
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .map((item) => ({
        id: String(item.id ?? ""),
        name: String(item.name ?? item.id ?? "Unknown App"),
        comment: typeof item.comment === "string" && item.comment ? item.comment : null,
        source: "android_apk" as const,
        exec: null,
        path: typeof item.path === "string" && item.path ? item.path : null,
        version: typeof item.version === "string" && item.version ? item.version : null,
        categories: ["Android"],
        is_system: Boolean(item.is_system),
        origin: "android",
        uninstall_command: null,
      }))
      .filter((a) => a.id.length > 0)
      .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  } catch {
    return [];
  }
}
