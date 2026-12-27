import { describe, expect, it } from "vitest";
import {
  AUTO_CHECK_INTERVAL_SECS,
  ensureInstallId,
  formatBytesCompact,
  formatReleaseNotesPreview,
  getPackageKindLabel,
  shouldRunAutoCheck,
  shouldShowUpdateBanner,
} from "../updater";
import type { UpdateCheckResult } from "../../types/vfs";

const sampleUpdate: UpdateCheckResult = {
  current_version: "1.0.0",
  latest_version: "1.1.0",
  update_available: true,
  package_kind: "appimage",
  os: "linux",
  arch: "x86_64",
  notes: "Line 1\nLine 2",
  release_url: "https://github.com/jihad-hossain1/linux_xplorar/releases/latest",
  source: "manifest",
};

describe("updater helpers", () => {
  it("respects 12h auto-check interval and disabled toggle", () => {
    const now = 100_000;
    expect(shouldRunAutoCheck({ update_auto_check: false, update_last_checked_secs: 0 }, now)).toBe(false);
    expect(shouldRunAutoCheck({ update_auto_check: true, update_last_checked_secs: 0 }, now)).toBe(true);
    expect(
      shouldRunAutoCheck(
        { update_auto_check: true, update_last_checked_secs: now - 3600 },
        now,
      ),
    ).toBe(false);
    expect(
      shouldRunAutoCheck(
        { update_auto_check: true, update_last_checked_secs: now - AUTO_CHECK_INTERVAL_SECS },
        now,
      ),
    ).toBe(true);
  });

  it("hides banner when skipped, snoozed, dismissed, or up to date", () => {
    const now = 200_000;
    expect(shouldShowUpdateBanner(sampleUpdate, {}, false, now)).toBe(true);
    expect(shouldShowUpdateBanner({ ...sampleUpdate, update_available: false }, {}, false, now)).toBe(false);
    expect(shouldShowUpdateBanner(sampleUpdate, {}, true, now)).toBe(false);
    expect(
      shouldShowUpdateBanner(sampleUpdate, { update_skipped_version: "1.1.0" }, false, now),
    ).toBe(false);
    expect(
      shouldShowUpdateBanner(
        sampleUpdate,
        { update_snoozed_until_secs: now + 60 },
        false,
        now,
      ),
    ).toBe(false);
    expect(
      shouldShowUpdateBanner(
        sampleUpdate,
        { update_snoozed_until_secs: now - 1 },
        false,
        now,
      ),
    ).toBe(true);
  });

  it("generates an install ID once and reuses existing ones", () => {
    expect(ensureInstallId(undefined, () => "12345678-uuid")).toEqual({
      id: "12345678-uuid",
      created: true,
    });
    expect(ensureInstallId("existing-id-value", () => "new-id")).toEqual({
      id: "existing-id-value",
      created: false,
    });
  });

  it("formats package kind labels, sizes, and release notes preview", () => {
    expect(getPackageKindLabel("appimage")).toBe("Linux AppImage");
    expect(getPackageKindLabel("windows-portable")).toBe("Windows Portable");
    expect(getPackageKindLabel("android-apk")).toBe("Android APK");
    expect(formatBytesCompact(512)).toBe("512 B");
    expect(formatBytesCompact(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(formatReleaseNotesPreview("")).toBe("No release notes provided for this version.");
    expect(formatReleaseNotesPreview("a\nb\nc\nd", 2)).toBe("a\nb\n…");
  });
});
