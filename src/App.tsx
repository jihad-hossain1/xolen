import React, { useEffect, useState } from "react";
import { X } from "lucide-react";
import { TopBar } from "./components/layout/TopBar";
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
import { NetworkManagerView } from "./components/tools/NetworkManagerView";
import { SshTerminalView } from "./components/tools/SshTerminalView";
import { SshQuickLaunchDialog } from "./components/dialogs/SshQuickLaunchDialog";
import { WebServerPanel } from "./components/tools/WebServerPanel";
import { applyThemeToDocument, normalizeThemeId, subscribeSystemTheme } from "./lib/themes";
import { parentPath } from "./lib/format";
import { useXplorarStore } from "./store/useXplorarStore";
import type { VfsEntry } from "./types/vfs";

type PromptState =
  | { kind: "new_folder"; parentDir?: string }
  | { kind: "new_file"; parentDir?: string }
  | { kind: "create_zip"; sources?: string[]; outputDir?: string }
  | { kind: "rename"; path: string; currentName: string }
  | null;

export const App: React.FC = () => {
  const init = useXplorarStore((s) => s.init);
  const currentTheme = useXplorarStore((s) => normalizeThemeId(s.config.theme));
  const dualPane = useXplorarStore((s) => s.config.dual_pane ?? true);
  const activePane = useXplorarStore((s) => s.activePane);
  const panes = useXplorarStore((s) => s.panes);
  const toasts = useXplorarStore((s) => s.toasts);
  const dismissToast = useXplorarStore((s) => s.dismissToast);
  const setActivePane = useXplorarStore((s) => s.setActivePane);
  const toggleDualPane = useXplorarStore((s) => s.toggleDualPane);
  const createNewFolder = useXplorarStore((s) => s.createNewFolder);
  const createNewFile = useXplorarStore((s) => s.createNewFile);
  const renamePath = useXplorarStore((s) => s.renamePath);
  const packSelectedToZip = useXplorarStore((s) => s.packSelectedToZip);
  const transferToOtherPane = useXplorarStore((s) => s.transferToOtherPane);
  const deleteSelected = useXplorarStore((s) => s.deleteSelected);
  const toggleShowHidden = useXplorarStore((s) => s.toggleShowHidden);
  const copyToClipboard = useXplorarStore((s) => s.copyToClipboard);
  const pasteFromClipboard = useXplorarStore((s) => s.pasteFromClipboard);
  const pushToast = useXplorarStore((s) => s.pushToast);
  const hasDiskMapTabs = useXplorarStore((s) => s.diskMapTabs.length > 0);
  const openDiskMap = useXplorarStore((s) => s.openDiskMap);
  const activeGitTabId = useXplorarStore((s) => s.activeGitTabId);
  const openNewGitTab = useXplorarStore((s) => s.openNewGitTab);
  const archivePasswordPrompt = useXplorarStore((s) => s.archivePasswordPrompt);
  const extractArchiveToDir = useXplorarStore((s) => s.extractArchiveToDir);
  const closeArchivePasswordPrompt = useXplorarStore((s) => s.closeArchivePasswordPrompt);
  const archiveExtractPicker = useXplorarStore((s) => s.archiveExtractPicker);
  const closeArchiveExtractPicker = useXplorarStore((s) => s.closeArchiveExtractPicker);
  const sshWorkspaces = useXplorarStore((s) => s.sshWorkspaces);
  const activeSshWorkspaceId = useXplorarStore((s) => s.activeSshWorkspaceId);
  const launchInSshWorkspace = useXplorarStore((s) => s.launchInSshWorkspace);
  const consumeSshWorkspaceRequest = useXplorarStore((s) => s.consumeSshWorkspaceRequest);
  const minimizeSshWorkspace = useXplorarStore((s) => s.minimizeSshWorkspace);
  const closeSshWorkspace = useXplorarStore((s) => s.closeSshWorkspace);

  const [prompt, setPrompt] = useState<PromptState>(null);
  const [extractPwInput, setExtractPwInput] = useState("");
  const [showSearch, setShowSearch] = useState(false);
  const [showVault, setShowVault] = useState(false);
  const [showApps, setShowApps] = useState(false);
  const [showNetwork, setShowNetwork] = useState(false);
  const [showSshQuickLaunch, setShowSshQuickLaunch] = useState(false);
  const [lanSharePath, setLanSharePath] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [batchRenamePaths, setBatchRenamePaths] = useState<string[] | null>(null);
  const [propertiesEntry, setPropertiesEntry] = useState<VfsEntry | null>(null);

  useEffect(() => {
    void init();
  }, [init]);

  useEffect(() => {
    applyThemeToDocument(currentTheme);
    if (currentTheme !== "system") return;
    return subscribeSystemTheme(() => {
      applyThemeToDocument("system");
    });
  }, [currentTheme]);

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
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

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
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setShowSearch(true);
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

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-zinc-950 text-zinc-100">
      <TopBar
        onOpenSearch={() => setShowSearch(true)}
        onOpenDiskMap={() => openDiskMap(panes[activePane].rootPath)}
        onOpenVault={() => setShowVault(true)}
        onOpenApps={() => setShowApps(true)}
        onOpenGit={() => {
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
        }}
        onOpenNetwork={() => setShowNetwork(true)}
        onOpenSshQuickConnect={() => setShowSshQuickLaunch(true)}
        onOpenSshWorkspace={() =>
          launchInSshWorkspace({ kind: "focus", maximize: true })
        }
        onOpenWebServer={() => setLanSharePath(panes[activePane].rootPath)}
        onOpenSettings={() => setShowSettings(true)}
      />

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
        {dualPane ? (
          <>
            <TreePane
              paneId="left"
              onOpenProperties={setPropertiesEntry}
              onOpenDiskMap={(p) => openDiskMap(p)}
              onShareLan={(p) => setLanSharePath(p)}
              onRenameEntry={(entry) =>
                setPrompt({ kind: "rename", path: entry.path, currentName: entry.name })
              }
              onBatchRename={openBatchRenameForActive}
              onNewFolder={(parentDir) => setPrompt({ kind: "new_folder", parentDir })}
              onNewTextFile={(parentDir) => setPrompt({ kind: "new_file", parentDir })}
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
              onSearch={() => setShowSearch(true)}
              onFeedback={() => setShowFeedback(true)}
            />

            <TreePane
              paneId="right"
              onOpenProperties={setPropertiesEntry}
              onOpenDiskMap={(p) => openDiskMap(p)}
              onShareLan={(p) => setLanSharePath(p)}
              onRenameEntry={(entry) =>
                setPrompt({ kind: "rename", path: entry.path, currentName: entry.name })
              }
              onBatchRename={openBatchRenameForActive}
              onNewFolder={(parentDir) => setPrompt({ kind: "new_folder", parentDir })}
              onNewTextFile={(parentDir) => setPrompt({ kind: "new_file", parentDir })}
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
              onShareLan={(p) => setLanSharePath(p)}
              onRenameEntry={(entry) =>
                setPrompt({ kind: "rename", path: entry.path, currentName: entry.name })
              }
              onBatchRename={openBatchRenameForActive}
              onNewFolder={(parentDir) => setPrompt({ kind: "new_folder", parentDir })}
              onNewTextFile={(parentDir) => setPrompt({ kind: "new_file", parentDir })}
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
              onSearch={() => setShowSearch(true)}
              onFeedback={() => setShowFeedback(true)}
            />
          </>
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
          placeholder="new-folder"
          confirmLabel="Create"
          onConfirm={(name) => void createNewFolder(name, prompt.parentDir)}
          onClose={() => setPrompt(null)}
        />
      )}

      {prompt?.kind === "new_file" && (
        <PromptDialog
          title="New Text File (any extension)"
          label="Filename with extension (e.g. notes.md, script.sh, config.json)"
          initialValue="untitled.txt"
          placeholder="notes.md"
          confirmLabel="Create"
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

      {showSearch && <SearchDialog onClose={() => setShowSearch(false)} />}

      {propertiesEntry && (
        <PropertiesDialog
          entry={propertiesEntry}
          onClose={() => setPropertiesEntry(null)}
        />
      )}

      {hasDiskMapTabs && <DiskMapView />}

      {showVault && <VaultView onClose={() => setShowVault(false)} />}

      {showApps && <AppManagerView onClose={() => setShowApps(false)} />}

      {activeGitTabId !== null && <GitExplorerView />}

      {showNetwork && <NetworkManagerView onClose={() => setShowNetwork(false)} />}

      {sshWorkspaces.map((ws) => (
        <SshTerminalView
          key={ws.id}
          workspaceId={ws.id}
          workspaceTitle={ws.title}
          initialSession={ws.initialSession}
          pendingRequest={ws.pendingRequest}
          onConsumePendingRequest={(reqId) => consumeSshWorkspaceRequest(ws.id, reqId)}
          isActive={activeSshWorkspaceId === ws.id}
          onMinimize={minimizeSshWorkspace}
          onClose={() => closeSshWorkspace(ws.id)}
          onOpenNetwork={() => {
            minimizeSshWorkspace();
            setShowNetwork(true);
          }}
        />
      ))}

      {showSshQuickLaunch && (
        <SshQuickLaunchDialog onClose={() => setShowSshQuickLaunch(false)} />
      )}

      {lanSharePath && (
        <WebServerPanel
          defaultRoot={lanSharePath}
          onClose={() => setLanSharePath(null)}
        />
      )}

      {showSettings && <SettingsDialog onClose={() => setShowSettings(false)} />}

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
