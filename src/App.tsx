import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { ipc } from "./lib/ipc";
import { TopBar } from "./components/layout/TopBar";
import { UpdateBanner } from "./components/layout/UpdateBanner";
import { WorkspaceTabBar } from "./components/layout/WorkspaceTabBar";
import { AppSplashScreen } from "./components/layout/AppSplashScreen";
import { CenterToolbar } from "./components/layout/CenterToolbar";
import { JobDrawer } from "./components/layout/JobDrawer";
import { TreePane } from "./components/pane/TreePane";
import { PromptDialog } from "./components/dialogs/PromptDialog";
import { BatchRenameDialog } from "./components/dialogs/BatchRenameDialog";
import { SearchDialog } from "./components/dialogs/SearchDialog";
import { PropertiesDialog } from "./components/dialogs/PropertiesDialog";
import { FeedbackDialog } from "./components/dialogs/FeedbackDialog";
import { SettingsDialog } from "./components/dialogs/SettingsDialog";
import { RootPasswordDialog } from "./components/dialogs/RootPasswordDialog";
import { ArchiveCompressDialog } from "./components/dialogs/ArchiveCompressDialog";
import { ArchivePasswordChangeDialog } from "./components/dialogs/ArchivePasswordChangeDialog";
import { ArchiveExtractorModal } from "./components/tools/ArchiveExtractorModal";
import { FolderPickerDialog } from "./components/dialogs/FolderPickerDialog";
import { ViewerModal } from "./components/viewers/ViewerModal";
import { AudioMiniPlayer } from "./components/viewers/AudioMiniPlayer";
import { DiskMapView } from "./components/tools/DiskMapView";
import { VaultView } from "./components/tools/VaultView";
import { AppManagerView } from "./components/tools/AppManagerView";
import { GitExplorerView } from "./components/tools/GitExplorerView";
import { SshTerminalView } from "./components/tools/SshTerminalView";
import { SshQuickLaunchDialog } from "./components/dialogs/SshQuickLaunchDialog";
import { WebServerPanel } from "./components/tools/WebServerPanel";
import { applyThemeToDocument, normalizeThemeId, subscribeSystemTheme } from "./lib/themes";
import {
  classifyZoomKeyEvent,
  clampUiZoom,
  createWheelStepAccumulator,
  formatUiZoom,
  isDesktopZoomSupported,
  isInsideLocalZoomScope,
} from "./lib/uiZoom";
import { parentPath } from "./lib/format";
import { shouldRunAutoCheck } from "./lib/updater";
import {
  detectVersionUpgradeAndPing,
  refreshDetectedPackageKind,
  runUpdateCheck,
} from "./lib/updaterActions";
import { useXolenStore } from "./store/useXolenStore";
import type { VfsEntry } from "./types/vfs";

type PromptState =
  | { kind: "new_folder"; parentDir?: string; defaultName?: string }
  | { kind: "new_file"; parentDir?: string; defaultName?: string }
  | { kind: "create_zip"; sources?: string[]; outputDir?: string }
  | { kind: "rename"; path: string; currentName: string }
  | null;

export const App: React.FC = () => {
  const init = useXolenStore((s) => s.init);
  const initialized = useXolenStore((s) => s.initialized);
  const platformName = useXolenStore((s) => s.platform.platform);
  const currentTheme = useXolenStore((s) => normalizeThemeId(s.config.theme));
  const uiZoom = useXolenStore((s) => clampUiZoom(s.config.ui_zoom));
  const uiZoomHudSeq = useXolenStore((s) => s.uiZoomHudSeq);
  const stepUiZoom = useXolenStore((s) => s.stepUiZoom);
  const resetUiZoom = useXolenStore((s) => s.resetUiZoom);
  const dualPane = useXolenStore((s) => s.config.dual_pane ?? false);
  const activePane = useXolenStore((s) => s.activePane);
  const panes = useXolenStore((s) => s.panes);
  const toasts = useXolenStore((s) => s.toasts);
  const dismissToast = useXolenStore((s) => s.dismissToast);
  const setActivePane = useXolenStore((s) => s.setActivePane);
  const toggleDualPane = useXolenStore((s) => s.toggleDualPane);
  const createNewFolder = useXolenStore((s) => s.createNewFolder);
  const createNewFile = useXolenStore((s) => s.createNewFile);
  const renamePath = useXolenStore((s) => s.renamePath);
  const packSelectedToZip = useXolenStore((s) => s.packSelectedToZip);
  const transferToOtherPane = useXolenStore((s) => s.transferToOtherPane);
  const deleteSelected = useXolenStore((s) => s.deleteSelected);
  const toggleShowHidden = useXolenStore((s) => s.toggleShowHidden);
  const copyToClipboard = useXolenStore((s) => s.copyToClipboard);
  const pasteFromClipboard = useXolenStore((s) => s.pasteFromClipboard);
  const pushToast = useXolenStore((s) => s.pushToast);
  const refreshBothPanes = useXolenStore((s) => s.refreshBothPanes);
  const openToolPages = useXolenStore((s) => s.openToolPages);
  const activeWorkspacePage = useXolenStore((s) => s.activeWorkspacePage);
  const lanDefaultRoot = useXolenStore((s) => s.lanDefaultRoot);
  const openToolPage = useXolenStore((s) => s.openToolPage);
  const toggleToolPage = useXolenStore((s) => s.toggleToolPage);
  const selectWorkspacePage = useXolenStore((s) => s.selectWorkspacePage);
  const closeToolPage = useXolenStore((s) => s.closeToolPage);
  const openLanShare = useXolenStore((s) => s.openLanShare);
  const diskMapTabs = useXolenStore((s) => s.diskMapTabs);
  const openDiskMap = useXolenStore((s) => s.openDiskMap);
  const gitTabs = useXolenStore((s) => s.gitTabs);
  const openNewGitTab = useXolenStore((s) => s.openNewGitTab);
  const archivePasswordPrompt = useXolenStore((s) => s.archivePasswordPrompt);
  const extractArchiveToDir = useXolenStore((s) => s.extractArchiveToDir);
  const closeArchivePasswordPrompt = useXolenStore((s) => s.closeArchivePasswordPrompt);
  const archiveExtractPicker = useXolenStore((s) => s.archiveExtractPicker);
  const closeArchiveExtractPicker = useXolenStore((s) => s.closeArchiveExtractPicker);
  const sshWorkspaces = useXolenStore((s) => s.sshWorkspaces);
  const activeSshWorkspaceId = useXolenStore((s) => s.activeSshWorkspaceId);
  const launchInSshWorkspace = useXolenStore((s) => s.launchInSshWorkspace);
  const consumeSshWorkspaceRequest = useXolenStore((s) => s.consumeSshWorkspaceRequest);
  const closeSshWorkspace = useXolenStore((s) => s.closeSshWorkspace);

  const [prompt, setPrompt] = useState<PromptState>(null);
  const [extractPwInput, setExtractPwInput] = useState("");
  const [showSshQuickLaunch, setShowSshQuickLaunch] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [batchRenamePaths, setBatchRenamePaths] = useState<string[] | null>(null);
  const [propertiesEntry, setPropertiesEntry] = useState<VfsEntry | null>(null);
  const [showZoomHud, setShowZoomHud] = useState(false);

  useEffect(() => {
    void init();
  }, [init]);

  // Throttled 12h auto-update check + post-upgrade anonymous ping
  useEffect(() => {
    if (!initialized) return;
    let disposed = false;
    const timer = window.setTimeout(() => {
      if (disposed) return;
      void refreshDetectedPackageKind();
      void detectVersionUpgradeAndPing();
      const cfg = useXolenStore.getState().config;
      const nowSecs = Math.floor(Date.now() / 1000);
      if (shouldRunAutoCheck(cfg, nowSecs)) {
        void runUpdateCheck({ manual: false, allowAutoDownload: true });
      }
    }, 2500);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
    };
  }, [initialized]);

  // Global listener for LAN Web Server uploads: notify who shared + which files, and refresh panes
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    ipc
      .onLanUpload((evt) => {
        const who = evt.sender_name
          ? `${evt.sender_name} (${evt.device_label} · ${evt.client_ip})`
          : `${evt.device_label} · ${evt.client_ip}`;
        const names = evt.files.map((f) => f.name);
        const summary =
          names.length === 1
            ? names[0]
            : names.length <= 3
              ? names.join(", ")
              : `${names.slice(0, 2).join(", ")} +${names.length - 2} more`;
        pushToast("success", `LAN Upload from ${who}: ${summary}`);
        void refreshBothPanes();
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});
    return () => {
      unlisten?.();
    };
  }, [pushToast, refreshBothPanes]);

  useEffect(() => {
    applyThemeToDocument(currentTheme);
    if (currentTheme !== "system") return;
    return subscribeSystemTheme(() => {
      applyThemeToDocument("system");
    });
  }, [currentTheme]);

  useEffect(() => {
    if (uiZoomHudSeq === 0) return;
    setShowZoomHud(true);
    const timer = window.setTimeout(() => {
      setShowZoomHud(false);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [uiZoomHudSeq]);

  useEffect(() => {
    if (!isDesktopZoomSupported(platformName)) return;
    const consumeWheel = createWheelStepAccumulator();
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.defaultPrevented || isInsideLocalZoomScope(e.target)) return;
      e.preventDefault();
      const dir = consumeWheel(e);
      if (dir !== 0) {
        stepUiZoom(dir);
      }
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => window.removeEventListener("wheel", onWheel);
  }, [platformName, stepUiZoom]);

  const openRenameForActive = () => {
    const pane = panes[activePane];
    const target = pane.focusedPath ?? pane.selectedPaths[0];
    if (!target || target === pane.rootPath) {
      pushToast("info", "Focus or select an item to rename.");
      return;
    }
    const name = target.split("/").filter(Boolean).pop() ?? target;
    setPrompt({ kind: "rename", path: target, currentName: name });
  };

  const openBatchRenameForActive = () => {
    const pane = panes[activePane];
    const targets =
      pane.selectedPaths.length > 0
        ? pane.selectedPaths
        : pane.focusedPath && pane.focusedPath !== pane.rootPath
          ? [pane.focusedPath]
          : [];
    if (targets.length === 0) {
      pushToast("info", "Select one or more items for Batch Rename.");
      return;
    }
    setBatchRenamePaths(targets);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.defaultPrevented && isDesktopZoomSupported(platformName)) {
        const zoomAction = classifyZoomKeyEvent(e);
        if (zoomAction) {
          e.preventDefault();
          if (zoomAction === "in") stepUiZoom(1);
          else if (zoomAction === "out") stepUiZoom(-1);
          else resetUiZoom();
          return;
        }
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        openToolPage("search");
        return;
      }

      if (activeWorkspacePage !== "files") return;

      if (e.key === "Tab" && dualPane) {
        e.preventDefault();
        setActivePane(activePane === "left" ? "right" : "left");
      } else if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        void toggleDualPane();
      } else if (e.key === "F5") {
        e.preventDefault();
        void transferToOtherPane("copy");
      } else if (e.key === "F6") {
        e.preventDefault();
        void transferToOtherPane("move");
      } else if (e.key === "F7") {
        e.preventDefault();
        setPrompt({ kind: "new_folder" });
      } else if (e.key === "F2") {
        e.preventDefault();
        openRenameForActive();
      } else if (e.key === "Delete") {
        e.preventDefault();
        void deleteSelected(e.shiftKey);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r") {
        e.preventDefault();
        void refreshBothPanes();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "h") {
        e.preventDefault();
        void toggleShowHidden();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        copyToClipboard("copy");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "x") {
        copyToClipboard("cut");
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "v") {
        void pasteFromClipboard();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const openOrToggleGit = () => {
    if (activeWorkspacePage === "git") {
      selectWorkspacePage("files");
      return;
    }
    if (gitTabs.length > 0) {
      openToolPage("git");
      return;
    }
    const pane = panes[activePane];
    const focused = pane.focusedPath;
    let target = pane.rootPath;
    if (focused && focused !== pane.rootPath) {
      for (const entries of Object.values(pane.childrenMap)) {
        const found = entries.find((e) => e.path === focused);
        if (found) {
          target = found.uri.startsWith("archive://")
            ? pane.rootPath
            : found.kind === "directory"
              ? found.path
              : parentPath(found.path);
          break;
        }
      }
    }
    openNewGitTab(target);
  };

  return (
    <div
      className={`flex h-dvh w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100 ${
        platformName === "ios"
          ? "pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]"
          : ""
      }`}
    >
      <AppSplashScreen />
      <TopBar
        onOpenSearch={() => toggleToolPage("search")}
        onOpenDiskMap={() => {
          if (activeWorkspacePage === "disk-map") {
            selectWorkspacePage("files");
          } else if (diskMapTabs.length > 0) {
            openToolPage("disk-map");
          } else {
            openDiskMap(panes[activePane].rootPath);
          }
        }}
        onOpenVault={() => toggleToolPage("vault")}
        onOpenApps={() => toggleToolPage("apps")}
        onOpenGit={openOrToggleGit}
        onOpenSshQuickConnect={() => setShowSshQuickLaunch(true)}
        onOpenSshWorkspace={() => {
          if (activeWorkspacePage === "ssh") {
            selectWorkspacePage("files");
          } else {
            launchInSshWorkspace({ kind: "focus" });
          }
        }}
        onOpenWebServer={() => {
          if (activeWorkspacePage === "lan") {
            selectWorkspacePage("files");
          } else {
            openLanShare(panes[activePane].rootPath);
          }
        }}
        onOpenSettings={() => toggleToolPage("settings")}
      />

      <WorkspaceTabBar />

      <UpdateBanner />

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* File Explorer (kept mounted while tool pages are active) */}
        <div
          className={
            activeWorkspacePage === "files"
              ? "flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row"
              : "hidden"
          }
        >
        {dualPane ? (
          <>
            <TreePane
              paneId="left"
              onOpenProperties={setPropertiesEntry}
              onOpenDiskMap={(p) => openDiskMap(p)}
              onShareLan={(p) => openLanShare(p)}
              onRenameEntry={(entry) =>
                setPrompt({ kind: "rename", path: entry.path, currentName: entry.name })
              }
              onBatchRename={openBatchRenameForActive}
              onNewFolder={(parentDir, defaultName) =>
                setPrompt({ kind: "new_folder", parentDir, defaultName })
              }
              onNewTextFile={(parentDir, defaultName) =>
                setPrompt({ kind: "new_file", parentDir, defaultName })
              }
              onCreateZip={(sources, outputDir) =>
                setPrompt({ kind: "create_zip", sources, outputDir })
              }
            />

            <CenterToolbar
              onNewFolder={() => setPrompt({ kind: "new_folder" })}
              onNewFile={() => setPrompt({ kind: "new_file" })}
              onRename={openRenameForActive}
              onBatchRename={openBatchRenameForActive}
              onCreateZip={() => setPrompt({ kind: "create_zip" })}
              onSearch={() => openToolPage("search")}
              onFeedback={() => setShowFeedback(true)}
            />

            <TreePane
              paneId="right"
              onOpenProperties={setPropertiesEntry}
              onOpenDiskMap={(p) => openDiskMap(p)}
              onShareLan={(p) => openLanShare(p)}
              onRenameEntry={(entry) =>
                setPrompt({ kind: "rename", path: entry.path, currentName: entry.name })
              }
              onBatchRename={openBatchRenameForActive}
              onNewFolder={(parentDir, defaultName) =>
                setPrompt({ kind: "new_folder", parentDir, defaultName })
              }
              onNewTextFile={(parentDir, defaultName) =>
                setPrompt({ kind: "new_file", parentDir, defaultName })
              }
              onCreateZip={(sources, outputDir) =>
                setPrompt({ kind: "create_zip", sources, outputDir })
              }
            />
          </>
        ) : (
          <>
            <TreePane
              paneId={activePane}
              onOpenProperties={setPropertiesEntry}
              onOpenDiskMap={(p) => openDiskMap(p)}
              onShareLan={(p) => openLanShare(p)}
              onRenameEntry={(entry) =>
                setPrompt({ kind: "rename", path: entry.path, currentName: entry.name })
              }
              onBatchRename={openBatchRenameForActive}
              onNewFolder={(parentDir, defaultName) =>
                setPrompt({ kind: "new_folder", parentDir, defaultName })
              }
              onNewTextFile={(parentDir, defaultName) =>
                setPrompt({ kind: "new_file", parentDir, defaultName })
              }
              onCreateZip={(sources, outputDir) =>
                setPrompt({ kind: "create_zip", sources, outputDir })
              }
            />

            <CenterToolbar
              onNewFolder={() => setPrompt({ kind: "new_folder" })}
              onNewFile={() => setPrompt({ kind: "new_file" })}
              onRename={openRenameForActive}
              onBatchRename={openBatchRenameForActive}
              onCreateZip={() => setPrompt({ kind: "create_zip" })}
              onSearch={() => openToolPage("search")}
              onFeedback={() => setShowFeedback(true)}
            />
          </>
        )}
        </div>

        {/* Dedicated Full-Area Tool Pages (kept alive in memory until closed) */}
        {openToolPages.includes("search") && (
          <div
            className={
              activeWorkspacePage === "search"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "hidden"
            }
          >
            <SearchDialog
              onClose={() => closeToolPage("search")}
              onBackToFiles={() => selectWorkspacePage("files")}
            />
          </div>
        )}

        {openToolPages.includes("disk-map") && diskMapTabs.length > 0 && (
          <div
            className={
              activeWorkspacePage === "disk-map"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "hidden"
            }
          >
            <DiskMapView />
          </div>
        )}

        {openToolPages.includes("vault") && (
          <div
            className={
              activeWorkspacePage === "vault"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "hidden"
            }
          >
            <VaultView onClose={() => closeToolPage("vault")} />
          </div>
        )}

        {openToolPages.includes("apps") && (
          <div
            className={
              activeWorkspacePage === "apps"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "hidden"
            }
          >
            <AppManagerView
              onClose={() => closeToolPage("apps")}
              onBackToFiles={() => selectWorkspacePage("files")}
            />
          </div>
        )}

        {openToolPages.includes("git") && gitTabs.length > 0 && (
          <div
            className={
              activeWorkspacePage === "git"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "hidden"
            }
          >
            <GitExplorerView />
          </div>
        )}

        {openToolPages.includes("ssh") && (
          <div
            className={
              activeWorkspacePage === "ssh"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "hidden"
            }
          >
            {sshWorkspaces.map((ws) => (
              <SshTerminalView
                key={ws.id}
                workspaceId={ws.id}
                workspaceTitle={ws.title}
                initialSession={ws.initialSession}
                pendingRequest={ws.pendingRequest}
                onConsumePendingRequest={(reqId) =>
                  consumeSshWorkspaceRequest(ws.id, reqId)
                }
                isActive={
                  activeWorkspacePage === "ssh" && activeSshWorkspaceId === ws.id
                }
                onClose={() => closeSshWorkspace(ws.id)}
              />
            ))}
          </div>
        )}

        {openToolPages.includes("lan") && (
          <div
            className={
              activeWorkspacePage === "lan"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "hidden"
            }
          >
            <WebServerPanel
              defaultRoot={lanDefaultRoot || panes[activePane].rootPath}
              onClose={() => closeToolPage("lan")}
            />
          </div>
        )}

        {openToolPages.includes("settings") && (
          <div
            className={
              activeWorkspacePage === "settings"
                ? "flex min-h-0 flex-1 flex-col overflow-hidden"
                : "hidden"
            }
          >
            <SettingsDialog onClose={() => closeToolPage("settings")} />
          </div>
        )}
      </main>

      <AudioMiniPlayer />
      <JobDrawer />
      <ViewerModal />

      {/* Modals */}
      {prompt?.kind === "new_folder" && (
        <PromptDialog
          title="New Folder"
          label="Folder name"
          initialValue={prompt.defaultName ?? ""}
          placeholder="new-folder"
          confirmLabel="Create"
          selectMode="all"
          onConfirm={(name) => void createNewFolder(name, prompt.parentDir)}
          onClose={() => setPrompt(null)}
        />
      )}

      {prompt?.kind === "new_file" && (
        <PromptDialog
          title="New Text File (any extension)"
          label="Filename with extension (e.g. notes.md, script.sh, config.json)"
          initialValue={prompt.defaultName !== undefined ? prompt.defaultName : "untitled.txt"}
          placeholder="notes.md"
          confirmLabel="Create"
          selectMode="stem"
          checkboxLabel="Open in Text Editor after creating"
          checkboxDefault={true}
          onConfirm={(name, openAfter) =>
            void createNewFile(name, prompt.parentDir, Boolean(openAfter))
          }
          onClose={() => setPrompt(null)}
        />
      )}

      {prompt?.kind === "create_zip" && (
        <ArchiveCompressDialog
          onConfirm={(name, options) =>
            void packSelectedToZip(name, prompt.sources, prompt.outputDir, options)
          }
          onClose={() => setPrompt(null)}
        />
      )}

      {prompt?.kind === "rename" && (
        <PromptDialog
          title="Rename Item"
          label="New name"
          initialValue={prompt.currentName}
          confirmLabel="Rename"
          selectMode="stem"
          onConfirm={(name) => void renamePath(prompt.path, name)}
          onClose={() => setPrompt(null)}
        />
      )}

      {batchRenamePaths && (
        <BatchRenameDialog
          paths={batchRenamePaths}
          onClose={() => setBatchRenamePaths(null)}
        />
      )}

      {propertiesEntry && (
        <PropertiesDialog
          entry={propertiesEntry}
          onClose={() => setPropertiesEntry(null)}
        />
      )}

      {showSshQuickLaunch && (
        <SshQuickLaunchDialog onClose={() => setShowSshQuickLaunch(false)} />
      )}

      {showFeedback && <FeedbackDialog onClose={() => setShowFeedback(false)} />}

      <RootPasswordDialog />
      <ArchiveExtractorModal />
      <ArchivePasswordChangeDialog />

      {archiveExtractPicker && (
        <FolderPickerDialog
          title="Extract Archive To..."
          initialPath={parentPath(archiveExtractPicker.archivePath)}
          onSelect={(destDir) => {
            void extractArchiveToDir(
              archiveExtractPicker.archivePath,
              archiveExtractPicker.internalPrefix,
              destDir,
            );
          }}
          onClose={closeArchiveExtractPicker}
        />
      )}

      {archivePasswordPrompt && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!extractPwInput) return;
              const pw = extractPwInput;
              setExtractPwInput("");
              void extractArchiveToDir(
                archivePasswordPrompt.archivePath,
                archivePasswordPrompt.internalPrefix,
                archivePasswordPrompt.destDir,
                pw,
              );
            }}
            className="w-full max-w-md rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-sm font-semibold text-zinc-100">
              <span>Archive Password Required</span>
              <button
                type="button"
                onClick={() => {
                  setExtractPwInput("");
                  closeArchivePasswordPrompt();
                }}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2.5 p-4 text-xs">
              <p className="truncate font-mono text-zinc-400" title={archivePasswordPrompt.archivePath}>
                {archivePasswordPrompt.archivePath}
              </p>
              <input
                type="password"
                autoFocus
                value={extractPwInput}
                onChange={(e) => setExtractPwInput(e.target.value)}
                placeholder="Enter archive password"
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 focus:border-amber-500 focus:outline-none"
              />
              {archivePasswordPrompt.error && (
                <p className="text-[11px] text-rose-300">{archivePasswordPrompt.error}</p>
              )}
            </div>
            <div className="flex justify-end gap-2 border-t border-zinc-800 px-4 py-2.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setExtractPwInput("");
                  closeArchivePasswordPrompt();
                }}
                className="rounded border border-zinc-700 px-3 py-1.5 text-zinc-200 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!extractPwInput}
                className="rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              >
                Extract
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Temporary Interface Zoom HUD Pill */}
      {showZoomHud && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-9 left-1/2 z-[80] -translate-x-1/2 rounded-full border border-zinc-700 bg-zinc-900/95 px-3.5 py-1.5 font-mono text-xs font-semibold text-zinc-100 shadow-2xl"
        >
          <span className="mr-1.5 text-zinc-400">Zoom</span>
          <span className="text-amber-400">{formatUiZoom(uiZoom)}</span>
        </div>
      )}

      {/* Toasts */}
      <div className="pointer-events-none fixed bottom-9 right-4 z-50 flex max-w-md flex-col gap-1.5">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto flex items-start justify-between gap-2.5 rounded border px-3 py-2 text-xs shadow-xl ${
              t.kind === "error"
                ? "border-rose-500/60 bg-rose-950/95 text-rose-200"
                : t.kind === "success"
                  ? "border-emerald-500/60 bg-emerald-950/95 text-emerald-200"
                  : "border-zinc-700 bg-zinc-900/95 text-zinc-200"
            }`}
          >
            <span className="break-all">{t.text}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="shrink-0 rounded p-0.5 opacity-70 hover:opacity-100"
              title="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};

export default App;
