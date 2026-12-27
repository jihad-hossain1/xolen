import pkg from "../../package.json";
import { ipc, isTauriRuntime } from "./ipc";
import {
  buildInstallPingPayload,
  ensureInstallId,
  getUpdatePingUrl,
  LAST_RUN_VERSION_KEY,
} from "./updater";
import { useXolenStore } from "../store/useXolenStore";
import type { UpdateCheckResult } from "../types/vfs";

async function openExternalUrl(url: string): Promise<void> {
  if (!url) return;
  try {
    const platform = useXolenStore.getState().platform.platform;
    if (isTauriRuntime() && platform !== "android" && platform !== "ios") {
      await ipc.openSystem(url);
      return;
    }
  } catch {
    // Fallback below
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

async function maybeSendInstallPing(
  event: "check" | "updated",
  meta: { os?: string; arch?: string; packageKind?: string },
): Promise<void> {
  if (!isTauriRuntime()) return;
  const state = useXolenStore.getState();
  if (state.config.update_telemetry_enabled === false) return;
  const pingUrl = getUpdatePingUrl();
  if (!pingUrl || !pingUrl.startsWith("https://")) return;

  const { id, created } = ensureInstallId(state.config.update_install_id);
  if (created) {
    await state.updateUpdaterConfig({ update_install_id: id });
  }

  let packageKind = meta.packageKind || state.updatePackageKind;
  if (!packageKind) {
    packageKind = await ipc.updaterPackageKind().catch(() => "unknown");
    useXolenStore.getState().setUpdateState({ updatePackageKind: packageKind });
  }

  const platformName = meta.os || state.platform.platform || "linux";
  const archName = meta.arch || "unknown";
  const payload = buildInstallPingPayload({
    installId: id,
    version: pkg.version,
    os: platformName,
    arch: archName,
    packageKind,
    event,
  });

  await ipc.updaterPing(pingUrl, payload).catch(() => {});
}

export async function runUpdateCheck(options?: {
  manual?: boolean;
  allowAutoDownload?: boolean;
}): Promise<UpdateCheckResult | null> {
  if (!isTauriRuntime()) {
    if (options?.manual) {
      useXolenStore.getState().pushToast("info", "Update check requires the XOLEN app.");
    }
    return null;
  }

  const store = useXolenStore.getState();
  store.setUpdateState({ updateCheckLoading: true, updateCheckError: null });

  try {
    const result = await ipc.updaterCheck(pkg.version);
    const nowSecs = Math.floor(Date.now() / 1000);
    await store.updateUpdaterConfig({ update_last_checked_secs: nowSecs });

    store.setUpdateState({
      updateCheckResult: result,
      updatePackageKind: result.package_kind,
      updateCheckLoading: false,
      updateCheckError: null,
      updateBannerDismissed: options?.manual ? false : store.updateBannerDismissed,
    });

    void maybeSendInstallPing("check", {
      os: result.os,
      arch: result.arch,
      packageKind: result.package_kind,
    });

    if (options?.manual) {
      if (result.update_available) {
        store.pushToast("success", `XOLEN v${result.latest_version} is available!`);
      } else {
        store.pushToast("info", `You are on the latest version (v${pkg.version}).`);
      }
    }

    if (
      options?.allowAutoDownload &&
      result.update_available &&
      result.asset &&
      store.config.update_auto_download &&
      !store.updateDownloadedPath &&
      !store.updateDownloading
    ) {
      void downloadUpdateAsset(result, { silent: true });
    }

    return result;
  } catch (err) {
    const message = String(err);
    useXolenStore.getState().setUpdateState({
      updateCheckLoading: false,
      updateCheckError: message,
    });
    if (options?.manual) {
      useXolenStore.getState().pushToast("error", `Update check failed: ${message}`);
    }
    return null;
  }
}

export async function downloadUpdateAsset(
  result: UpdateCheckResult,
  options?: { silent?: boolean },
): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const asset = result.asset;
  if (!asset) {
    await openExternalUrl(result.release_url);
    return null;
  }

  const store = useXolenStore.getState();
  if (store.updateDownloading) return null;

  store.setUpdateState({
    updateDownloading: true,
    updateProgress: {
      file_name: asset.name,
      downloaded_bytes: 0,
      total_bytes: asset.size || 0,
      done: false,
    },
  });

  let unlisten: (() => void) | null = null;
  let disposed = false;
  try {
    const fn = await ipc.onUpdaterProgress((evt) => {
      if (!disposed) {
        useXolenStore.getState().setUpdateState({ updateProgress: evt });
      }
    });
    if (disposed) {
      fn();
    } else {
      unlisten = fn;
    }

    const filePath = await ipc.updaterDownload(
      asset.url,
      asset.name,
      asset.sha256 ?? null,
    );

    useXolenStore.getState().setUpdateState({
      updateDownloading: false,
      updateDownloadedPath: filePath,
    });
    if (!options?.silent) {
      useXolenStore
        .getState()
        .pushToast("success", `Downloaded ${asset.name} and verified checksum.`);
    }
    return filePath;
  } catch (err) {
    useXolenStore.getState().setUpdateState({
      updateDownloading: false,
      updateProgress: null,
    });
    useXolenStore
      .getState()
      .pushToast("error", `Update download failed: ${String(err)}`);
    return null;
  } finally {
    disposed = true;
    unlisten?.();
  }
}

export async function downloadAndInstallUpdate(
  result: UpdateCheckResult,
): Promise<void> {
  const store = useXolenStore.getState();
  if (!result.asset) {
    await openExternalUrl(result.release_url);
    return;
  }

  let filePath = store.updateDownloadedPath;
  if (!filePath) {
    filePath = await downloadUpdateAsset(result);
    if (!filePath) return;
  }

  useXolenStore.getState().setUpdateState({ updateInstalling: true });
  try {
    const outcome = await ipc.updaterInstall(filePath, result.package_kind);
    if (outcome.action === "android_bridge") {
      if (window.XolenAndroid?.installApk) {
        window.XolenAndroid.installApk(outcome.file_path);
        useXolenStore
          .getState()
          .pushToast("success", "Launching Android APK installer…");
      } else {
        useXolenStore
          .getState()
          .pushToast(
            "info",
            "APK downloaded. Open it from Downloads or Files to install.",
          );
        await openExternalUrl(result.release_url);
      }
    } else if (outcome.action === "open_browser") {
      useXolenStore.getState().pushToast("info", outcome.message);
      await openExternalUrl(result.release_url);
    } else {
      useXolenStore.getState().pushToast("success", outcome.message);
    }
  } catch (err) {
    useXolenStore
      .getState()
      .pushToast("error", `Update install failed: ${String(err)}`);
  } finally {
    useXolenStore.getState().setUpdateState({ updateInstalling: false });
  }
}

export async function detectVersionUpgradeAndPing(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const prev = window.localStorage.getItem(LAST_RUN_VERSION_KEY);
    if (prev && prev !== pkg.version) {
      await maybeSendInstallPing("updated", {});
    }
    window.localStorage.setItem(LAST_RUN_VERSION_KEY, pkg.version);
  } catch {
    // Ignore storage issues in restricted webviews
  }
}

export async function refreshDetectedPackageKind(): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const kind = await ipc.updaterPackageKind();
    useXolenStore.getState().setUpdateState({ updatePackageKind: kind });
  } catch {
    // Ignore
  }
}
