import React, { useEffect, useState } from "react";
import { TopBar } from "./components/layout/TopBar";
import { CenterToolbar } from "./components/layout/CenterToolbar";
import { JobDrawer } from "./components/layout/JobDrawer";
import { TreePane } from "./components/pane/TreePane";
import { PromptDialog } from "./components/dialogs/PromptDialog";
import { BatchRenameDialog } from "./components/dialogs/BatchRenameDialog";
import { SearchDialog } from "./components/dialogs/SearchDialog";
import { PropertiesDialog } from "./components/dialogs/PropertiesDialog";
import { SettingsDialog } from "./components/dialogs/SettingsDialog";
import { ViewerModal } from "./components/viewers/ViewerModal";
import { AudioMiniPlayer } from "./components/viewers/AudioMiniPlayer";
import { DiskMapView } from "./components/tools/DiskMapView";
import { VaultView } from "./components/tools/VaultView";
import { AppManagerView } from "./components/tools/AppManagerView";
import { GitExplorerView } from "./components/tools/GitExplorerView";
import { NetworkManagerView } from "./components/tools/NetworkManagerView";
import { SshTerminalView } from "./components/tools/SshTerminalView";
import { WebServerPanel } from "./components/tools/WebServerPanel";
import { applyThemeToDocument, normalizeThemeId, subscribeSystemTheme } from "./lib/themes";
import { useXplorarStore } from "./store/useXplorarStore";
import type { VfsEntry } from "./types/vfs";

type PromptState =
  | { kind: "new_folder" }
  | { kind: "new_file" }
  | { kind: "create_zip" }
  | { kind: "rename"; path: string; currentName: string }
  | null;

export const App: React.FC = () => {
  const init = useXplorarStore((s) => s.init);
  const currentTheme = useXplorarStore((s) => normalizeThemeId(s.config.theme));
  const activePane = useXplorarStore((s) => s.activePane);
  const panes = useXplorarStore((s) => s.panes);
  const toasts = useXplorarStore((s) => s.toasts);
  const dismissToast = useXplorarStore((s) => s.dismissToast);
  const setActivePane = useXplorarStore((s) => s.setActivePane);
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

  const [prompt, setPrompt] = useState<PromptState>(null);
  const [showSearch, setShowSearch] = useState(false);
  const [showDiskMap, setShowDiskMap] = useState(false);
  const [showVault, setShowVault] = useState(false);
  const [showApps, setShowApps] = useState(false);
  const [showGit, setShowGit] = useState(false);
  const [showNetwork, setShowNetwork] = useState(false);
  const [showSsh, setShowSsh] = useState(false);
  const [showWebServer, setShowWebServer] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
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

      if (e.key === "Tab") {
        e.preventDefault();
        setActivePane(activePane === "left" ? "right" : "left");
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
    <div className="flex h-screen w-screen flex-col bg-zinc-950 text-zinc-100">
      <TopBar
        onOpenSearch={() => setShowSearch(true)}
        onOpenDiskMap={() => setShowDiskMap(true)}
        onOpenVault={() => setShowVault(true)}
        onOpenApps={() => setShowApps(true)}
        onOpenGit={() => setShowGit(true)}
        onOpenNetwork={() => setShowNetwork(true)}
        onOpenSsh={() => setShowSsh(true)}
        onOpenWebServer={() => setShowWebServer(true)}
        onOpenSettings={() => setShowSettings(true)}
      />

      <main className="flex min-h-0 flex-1 overflow-hidden">
        <TreePane
          paneId="left"
          onOpenProperties={setPropertiesEntry}
          onRenameEntry={(entry) =>
            setPrompt({ kind: "rename", path: entry.path, currentName: entry.name })
          }
          onBatchRename={openBatchRenameForActive}
        />

        <CenterToolbar
          onNewFolder={() => setPrompt({ kind: "new_folder" })}
          onNewFile={() => setPrompt({ kind: "new_file" })}
          onRename={openRenameForActive}
          onBatchRename={openBatchRenameForActive}
          onCreateZip={() => setPrompt({ kind: "create_zip" })}
          onSearch={() => setShowSearch(true)}
        />

        <TreePane
          paneId="right"
          onOpenProperties={setPropertiesEntry}
          onRenameEntry={(entry) =>
            setPrompt({ kind: "rename", path: entry.path, currentName: entry.name })
          }
          onBatchRename={openBatchRenameForActive}
        />
      </main>

      <AudioMiniPlayer />
      <JobDrawer />
      <ViewerModal />

      {/* Modals */}
      {prompt?.kind === "new_folder" && (
        <PromptDialog
          title="New Folder"
          label="Folder name"
          confirmLabel="Create"
          onConfirm={(name) => void createNewFolder(name)}
          onClose={() => setPrompt(null)}
        />
      )}

      {prompt?.kind === "new_file" && (
        <PromptDialog
          title="New File"
          label="File name"
          confirmLabel="Create"
          onConfirm={(name) => void createNewFile(name)}
          onClose={() => setPrompt(null)}
        />
      )}

      {prompt?.kind === "create_zip" && (
        <PromptDialog
          title="Compress to ZIP"
          label="Archive filename"
          initialValue="archive.zip"
          confirmLabel="Compress"
          onConfirm={(name) => void packSelectedToZip(name)}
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

      {showDiskMap && (
        <DiskMapView
          initialPath={panes[activePane].rootPath}
          onClose={() => setShowDiskMap(false)}
        />
      )}

      {showVault && <VaultView onClose={() => setShowVault(false)} />}

      {showApps && <AppManagerView onClose={() => setShowApps(false)} />}

      {showGit && (
        <GitExplorerView
          initialPath={panes[activePane].rootPath}
          onClose={() => setShowGit(false)}
        />
      )}

      {showNetwork && <NetworkManagerView onClose={() => setShowNetwork(false)} />}

      {showSsh && <SshTerminalView onClose={() => setShowSsh(false)} />}

      {showWebServer && (
        <WebServerPanel
          defaultRoot={panes[activePane].rootPath}
          onClose={() => setShowWebServer(false)}
        />
      )}

      {showSettings && <SettingsDialog onClose={() => setShowSettings(false)} />}

      {/* Toasts */}
      <div className="pointer-events-none fixed bottom-9 right-4 z-50 flex flex-col gap-1.5">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => dismissToast(t.id)}
            className={`pointer-events-auto cursor-pointer rounded border px-3 py-2 text-xs shadow-xl ${
              t.kind === "error"
                ? "border-rose-500/60 bg-rose-950/95 text-rose-200"
                : t.kind === "success"
                  ? "border-emerald-500/60 bg-emerald-950/95 text-emerald-200"
                  : "border-zinc-700 bg-zinc-900/95 text-zinc-200"
            }`}
          >
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
};

export default App;
