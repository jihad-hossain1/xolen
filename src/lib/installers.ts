export interface XolenAndroidBridge {
  installApk: (path: string) => string;
  listInstalledApps?: (includeSystem: boolean) => string;
  launchApp?: (packageName: string) => string;
  uninstallApp?: (packageName: string) => string;
}

declare global {
  interface Window {
    XolenAndroid?: XolenAndroidBridge;
  }
}

function getExtensionLower(path: string): string {
  const name = path.split(/[\\/]/).pop() ?? path;
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return "";
  return name.slice(dot + 1).toLowerCase();
}

export function isAndroidApk(path: string): boolean {
  return getExtensionLower(path) === "apk";
}

export function isInstallerFile(path: string, platform: string): boolean {
  const ext = getExtensionLower(path);
  if (platform === "android") return ext === "apk";
  if (platform === "windows") return ext === "msi" || ext === "exe";
  return ext === "deb" || ext === "rpm";
}

export function getInstallerLabel(path: string, platform: string): string {
  const ext = getExtensionLower(path);
  if (platform === "android" || ext === "apk") return "Install APK";
  if (platform === "windows" || ext === "msi" || ext === "exe") return "Run Installer";
  return "Install Package";
}
