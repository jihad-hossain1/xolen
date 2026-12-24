import { describe, expect, it } from "vitest";
import { getInstallerLabel, isAndroidApk, isInstallerFile } from "../installers";

describe("installer helpers", () => {
  it("detects platform-specific installer packages", () => {
    expect(isInstallerFile("/storage/emulated/0/Download/app.apk", "android")).toBe(true);
    expect(isInstallerFile("/storage/emulated/0/Download/app.zip", "android")).toBe(false);
    expect(isAndroidApk("/storage/emulated/0/Download/app.APK")).toBe(true);

    expect(isInstallerFile("/home/u/Downloads/app.deb", "linux")).toBe(true);
    expect(isInstallerFile("/home/u/Downloads/app.rpm", "linux")).toBe(true);
    expect(isInstallerFile("/home/u/Downloads/app.apk", "linux")).toBe(false);

    expect(isInstallerFile("C:\\Users\\u\\Downloads\\setup.msi", "windows")).toBe(true);
    expect(isInstallerFile("C:\\Users\\u\\Downloads\\setup.exe", "windows")).toBe(true);
    expect(isInstallerFile("C:\\Users\\u\\Downloads\\archive.zip", "windows")).toBe(false);
  });

  it("returns appropriate action labels", () => {
    expect(getInstallerLabel("app.apk", "android")).toBe("Install APK");
    expect(getInstallerLabel("app.deb", "linux")).toBe("Install Package");
    expect(getInstallerLabel("setup.msi", "windows")).toBe("Run Installer");
  });
});
