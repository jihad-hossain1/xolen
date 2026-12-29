import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AppWindow,
  Archive,
  Binary,
  BookOpen,
  CheckSquare,
  ChevronRight,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Database,
  ExternalLink,
  Eye,
  EyeOff,
  FileImage,
  FilePlus,
  Files,
  FileText,
  FolderOpen,
  FolderPlus,
  HardDrive,
  Info,
  Link2,
  MoveRight,
  Pencil,
  Play,
  KeyRound,
  Replace,
  Scissors,
  Server,
  Share2,
  ShieldCheck,
  Square,
  Star,
  Terminal,
  Trash2,
} from "lucide-react";
import { ipc, isTauriRuntime } from "../../lib/ipc";
import { joinPath, parentPath, pathBaseName } from "../../lib/format";
import { getInstallerLabel, isAndroidApk, isInstallerFile } from "../../lib/installers";
import { resolveEffectiveHostConfig } from "../../lib/sshWorkspace";
import { useXolenStore } from "../../store/useXolenStore";
import { useViewerStore } from "../../store/useViewerStore";
import type { DesktopAppMatch, PaneId, SshHost, SshWorkspaceData, VfsEntry } from "../../types/vfs";

const AUDIO_EXTS = new Set(["mp3", "wav", "ogg", "flac", "m4a", "aac", "opus"]);
const VIDEO_EXTS = new Set(["mp4", "webm", "mkv", "mov", "ogv", "m4v"]);

interface ContextMenuProps {
  paneId: PaneId;
  x: number;
  y: number;
  entry: VfsEntry;
  onClose: () => void;
  onOpenProperties: (entry: VfsEntry) => void;
  onOpenDiskMap: (targetPath: string) => void;
  onShareLan: (folderPath: string) => void;
  onRenameEntry: (entry: VfsEntry) => void;
  onBatchRename: () => void;
  onNewFolder: (parentDir: string) => void;
  onNewTextFile: (parentDir: string) => void;
  onCreateZip: (sources: string[], outputDir: string) => void;
}

type SubmenuId = "open_with" | "mark" | "send_ssh" | null;

export const ContextMenu: React.FC<ContextMenuProps> = ({
  paneId,
  x,
  y,
  entry,
  onClose,
  onOpenProperties,
  onOpenDiskMap,
  onShareLan,
  onRenameEntry,
  onBatchRename,
  onNewFolder,
  onNewTextFile,
  onCreateZip,
}) => {
  const pane = useXolenStore((s) => s.panes[paneId]);
  const config = useXolenStore((s) => s.config);
  const platform = useXolenStore((s) => s.platform);
  const dualPane = config.dual_pane ?? false;
  const clipboard = useXolenStore((s) => s.clipboard);

  const navigateRoot = useXolenStore((s) => s.navigateRoot);
  const openItem = useXolenStore((s) => s.openItem);
  const transferToOtherPane = useXolenStore((s) => s.transferToOtherPane);
  const duplicatePaths = useXolenStore((s) => s.duplicatePaths);
  const copyToClipboard = useXolenStore((s) => s.copyToClipboard);
  const copyPathsText = useXolenStore((s) => s.copyPathsText);
  const pasteFromClipboard = useXolenStore((s) => s.pasteFromClipboard);
  const deleteSelected = useXolenStore((s) => s.deleteSelected);
  const toggleSelect = useXolenStore((s) => s.toggleSelect);
  const selectAllInDir = useXolenStore((s) => s.selectAllInDir);
  const invertSelectionInDir = useXolenStore((s) => s.invertSelectionInDir);
  const clearSelection = useXolenStore((s) => s.clearSelection);
  const addFavorite = useXolenStore((s) => s.addFavorite);
  const hidePaths = useXolenStore((s) => s.hidePaths);
  const unhidePaths = useXolenStore((s) => s.unhidePaths);
  const sendToVault = useXolenStore((s) => s.sendToVault);
  const openTerminalHere = useXolenStore((s) => s.openTerminalHere);
  const extractArchiveToOtherPane = useXolenStore((s) => s.extractArchiveToOtherPane);
  const extractArchiveToDir = useXolenStore((s) => s.extractArchiveToDir);
  const openArchiveExtractPicker = useXolenStore((s) => s.openArchiveExtractPicker);
  const openArchiveViewer = useXolenStore((s) => s.openArchiveViewer);
  const openChangeArchivePassword = useXolenStore((s) => s.openChangeArchivePassword);
  const loadDirectory = useXolenStore((s) => s.loadDirectory);
  const pushToast = useXolenStore((s) => s.pushToast);

  const openViewer = useViewerStore((s) => s.openViewer);
  const playAudioTrack = useViewerStore((s) => s.playAudioTrack);

  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  const [activeSubmenu, setActiveSubmenu] = useState<SubmenuId>(null);
  const [desktopApps, setDesktopApps] = useState<DesktopAppMatch[]>([]);
  const [loadingApps, setLoadingApps] = useState(false);
  const [sshWorkspace, setSshWorkspace] = useState<SshWorkspaceData | null>(null);
  const [loadingSsh, setLoadingSsh] = useState(false);

  const isInArchive = entry.uri.startsWith("archive://");
  const isDir = entry.kind === "directory";
  const isFile = entry.kind === "file";
  const ext = (entry.extension ?? "").toLowerCase();
  const isAudio = isFile && AUDIO_EXTS.has(ext);
  const isVideo = isFile && VIDEO_EXTS.has(ext);
  const isHiddenByUser = config.hidden_paths.includes(entry.path);
  const isMarked = pane.selectedPaths.includes(entry.path);
  const isInstaller = !isInArchive && !isDir && isInstallerFile(entry.path, platform.platform);
  const showBrowseApkAsArchive =
    !isInArchive && platform.platform === "android" && isAndroidApk(entry.path);

  const targetDir = useMemo(() => {
    if (isInArchive) return pane.rootPath;
    return isDir ? entry.path : parentPath(entry.path);
  }, [entry.path, isDir, isInArchive, pane.rootPath]);

  const markFolderDir = useMemo(() => {
    if (isInArchive) return pane.rootPath;
    return isDir ? entry.path : parentPath(entry.path);
  }, [entry.path, isDir, isInArchive, pane.rootPath]);

  const siblingEntries = useMemo(() => {
    const key = isInArchive
      ? entry.path.slice(
          0,
          Math.max(
            entry.path.lastIndexOf("/"),
            entry.path.lastIndexOf("\\"),
            entry.path.indexOf("!") + 1,
          ),
        )
      : parentPath(entry.path);
    return pane.childrenMap[key] ?? pane.childrenMap[pane.rootPath] ?? [];
  }, [entry.path, isInArchive, pane.childrenMap, pane.rootPath]);

  const targetPaths = useMemo(() => {
    if (pane.selectedPaths.length > 0 && pane.selectedPaths.includes(entry.path)) {
      return pane.selectedPaths;
    }
    return [entry.path];
  }, [entry.path, pane.selectedPaths]);

  const folderHasAudio = useMemo(() => {
    if (!isDir) return false;
    const children = pane.childrenMap[entry.path] ?? [];
    return children.some((c) => AUDIO_EXTS.has((c.extension ?? "").toLowerCase()));
  }, [entry.path, isDir, pane.childrenMap]);

  const canPlay = isAudio || isVideo || folderHasAudio;

  // Keep menu inside viewport
  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const left = Math.max(pad, Math.min(x, window.innerWidth - rect.width - pad));
    const top = Math.max(pad, Math.min(y, window.innerHeight - rect.height - pad));
    setPos({ left, top });
  }, [x, y]);

  useEffect(() => {
    if (activeSubmenu !== "send_ssh" || sshWorkspace !== null || loadingSsh) return;
    setLoadingSsh(true);
    void ipc
      .sshWorkspaceLoad()
      .then((ws) => setSshWorkspace(ws))
      .catch(() => setSshWorkspace({ groups: [], identities: [], snippets: [], hosts: [] }))
      .finally(() => setLoadingSsh(false));
  }, [activeSubmenu, sshWorkspace, loadingSsh]);

  const handleSendToSsh = async (host: SshHost) => {
    if (!sshWorkspace) return;
    const eff = resolveEffectiveHostConfig(host, sshWorkspace.groups, sshWorkspace.identities);
    onClose();
    pushToast("info", `Uploading ${targetPaths.length} item(s) to ${host.label}...`);
    try {
      const summary = await ipc.sftpHostUpload(
        {
          host: host.address,
          port: eff.port,
          username: eff.username,
          password: eff.password,
          key_path: eff.keyPath,
          agent_forwarding: eff.agentForwarding,
          jump_host: eff.jumpHost,
          command: "",
        },
        targetPaths,
        "~",
      );
      pushToast(
        "success",
        `Uploaded ${summary.files_transferred} file(s) to ${host.label}:${summary.destination}`,
      );
    } catch (err) {
      pushToast("error", `SFTP upload to ${host.label} failed: ${String(err)}`);
    }
  };

  // Close on Escape or click outside
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onOutside);
    };
  }, [onClose]);

  // Fetch matching Linux .desktop apps when hovering "Open with"
  useEffect(() => {
    if (
      activeSubmenu !== "open_with" ||
      !isFile ||
      isInArchive ||
      !platform.supports_system_open ||
      !platform.supports_app_manager ||
      !isTauriRuntime()
    ) {
      return;
    }
    let active = true;
    setLoadingApps(true);
    ipc
      .appsForFile(entry.path)
      .then((apps) => {
        if (active) setDesktopApps(apps);
      })
      .catch(() => {
        if (active) setDesktopApps([]);
      })
      .finally(() => {
        if (active) setLoadingApps(false);
      });
    return () => {
      active = false;
    };
  }, [activeSubmenu, entry.path, isFile, isInArchive]);

  const submenuOnLeft = pos.left + 232 + 220 > window.innerWidth;

  const itemBtn =
    "flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-xs text-zinc-200 hover:bg-zinc-800 transition-colors";
  const divider = <div className="my-1 border-t border-zinc-800" />;

  const handlePlay = async () => {
    if (isAudio) {
      playAudioTrack(entry, siblingEntries);
    } else if (isVideo) {
      openViewer(entry, "video", siblingEntries);
    } else if (isDir) {
      if (!pane.childrenMap[entry.path]) {
        await loadDirectory(paneId, entry.path);
      }
      const list = useXolenStore.getState().panes[paneId].childrenMap[entry.path] ?? [];
      const firstAudio = list.find((c) => AUDIO_EXTS.has((c.extension ?? "").toLowerCase()));
      if (firstAudio) {
        playAudioTrack(firstAudio, list);
      } else {
        pushToast("info", "No playable audio files found in this folder.");
      }
    }
    onClose();
  };

  return (
    <div
      ref={menuRef}
      style={{ top: pos.top, left: pos.left }}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-50 w-56 max-h-[calc(100vh-16px)] overflow-y-auto rounded-md border border-zinc-700 bg-zinc-900 py-1 text-xs text-zinc-200 shadow-2xl"
    >
      {/* Open / Play / Open with */}
      <button
        type="button"
        onClick={() => {
          void openItem(entry, siblingEntries);
          onClose();
        }}
        className={itemBtn}
      >
        <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" />
        <span className="flex-1 font-medium">
          {isInstaller ? getInstallerLabel(entry.path, platform.platform) : "Open"}
        </span>
      </button>

      {showBrowseApkAsArchive && (
        <button
          type="button"
          onClick={() => {
            openArchiveViewer(entry.path);
            onClose();
          }}
          className={itemBtn}
        >
          <Archive className="h-3.5 w-3.5 shrink-0 text-purple-400" />
          <span className="flex-1">Browse as Archive</span>
        </button>
      )}

      {isDir && !isInArchive && (
        <button
          type="button"
          onClick={() => {
            void navigateRoot(paneId, entry.path);
            onClose();
          }}
          className={itemBtn}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <span>Set as Pane Root</span>
        </button>
      )}

      {canPlay && (
        <button type="button" onClick={() => void handlePlay()} className={itemBtn}>
          <Play className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span className="flex-1">Play{isDir ? " Folder" : ""}</span>
        </button>
      )}

      {isFile && (
        <div
          className="relative"
          onMouseEnter={() => setActiveSubmenu("open_with")}
          onMouseLeave={() => setActiveSubmenu((cur) => (cur === "open_with" ? null : cur))}
        >
          <button
            type="button"
            onClick={() => setActiveSubmenu((cur) => (cur === "open_with" ? null : "open_with"))}
            className={itemBtn}
          >
            <AppWindow className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            <span className="flex-1">Open with</span>
            <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
          </button>

          {activeSubmenu === "open_with" && (
            <div
              style={{
                [submenuOnLeft ? "right" : "left"]: "calc(100% - 2px)",
                top: 0,
              }}
              className="fixed w-52 max-h-80 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-2xl"
              // Anchor near viewport-safe position relative to parent via inline offset below
              ref={(el) => {
                if (!el || !el.parentElement) return;
                const parentRect = el.parentElement.getBoundingClientRect();
                const left = submenuOnLeft
                  ? Math.max(8, parentRect.left - el.offsetWidth + 2)
                  : Math.min(window.innerWidth - el.offsetWidth - 8, parentRect.right - 2);
                const top = Math.max(8, Math.min(parentRect.top, window.innerHeight - el.offsetHeight - 8));
                el.style.left = `${left}px`;
                el.style.right = "auto";
                el.style.top = `${top}px`;
              }}
            >
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                Built-in Viewers
              </div>
              <button
                type="button"
                onClick={() => {
                  openViewer(entry, "markdown", siblingEntries);
                  onClose();
                }}
                className={itemBtn}
              >
                <BookOpen className="h-3.5 w-3.5 text-amber-400" />
                <span>Markdown Preview</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  openViewer(entry, "text", siblingEntries);
                  onClose();
                }}
                className={itemBtn}
              >
                <FileText className="h-3.5 w-3.5 text-zinc-300" />
                <span>Text Editor</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  openViewer(entry, "hex", siblingEntries);
                  onClose();
                }}
                className={itemBtn}
              >
                <Binary className="h-3.5 w-3.5 text-zinc-300" />
                <span>Hex Viewer</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  openViewer(entry, "image", siblingEntries);
                  onClose();
                }}
                className={itemBtn}
              >
                <FileImage className="h-3.5 w-3.5 text-emerald-400" />
                <span>Image Viewer</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  openViewer(entry, "pdf", siblingEntries);
                  onClose();
                }}
                className={itemBtn}
              >
                <FileText className="h-3.5 w-3.5 text-rose-400" />
                <span>PDF Viewer</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  openViewer(entry, "sqlite", siblingEntries);
                  onClose();
                }}
                className={itemBtn}
              >
                <Database className="h-3.5 w-3.5 text-amber-400" />
                <span>SQLite Explorer</span>
              </button>

              {!isInArchive && platform.supports_system_open && (
                <>
                  {divider}
                  <button
                    type="button"
                    onClick={() => {
                      void ipc.openSystem(entry.path);
                      onClose();
                    }}
                    className={itemBtn}
                  >
                    <ExternalLink className="h-3.5 w-3.5 text-sky-400" />
                    <span>System Default App</span>
                  </button>

                  {loadingApps && (
                    <div className="px-3 py-1.5 text-[11px] text-zinc-500">Finding apps...</div>
                  )}

                  {!loadingApps && desktopApps.length > 0 && (
                    <>
                      <div className="px-3 pt-1.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                        Installed Apps
                      </div>
                      {desktopApps.map((app) => (
                        <button
                          key={app.id}
                          type="button"
                          onClick={async () => {
                            try {
                              await ipc.appsOpenFileWith(app.exec, entry.path);
                            } catch (err) {
                              pushToast("error", String(err));
                            }
                            onClose();
                          }}
                          className={itemBtn}
                        >
                          <AppWindow className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                          <span className="truncate">{app.name}</span>
                        </button>
                      ))}
                    </>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {divider}

      {/* File Operations: Copy, Copy to clipboard, Move, Duplicate, Paste */}
      {!isInArchive && (
        <>
          <button
            type="button"
            onClick={() => {
              if (dualPane) {
                void transferToOtherPane("copy", targetPaths);
              } else {
                copyToClipboard("copy", targetPaths);
              }
              onClose();
            }}
            className={itemBtn}
          >
            <Copy className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="flex-1">{dualPane ? "Copy to Other Pane" : "Copy"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              copyToClipboard("copy", targetPaths);
              onClose();
            }}
            className={itemBtn}
          >
            <ClipboardCopy className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
            <span className="flex-1">Copy to Clipboard</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (dualPane) {
                void transferToOtherPane("move", targetPaths);
              } else {
                copyToClipboard("cut", targetPaths);
              }
              onClose();
            }}
            className={itemBtn}
          >
            {dualPane ? (
              <MoveRight className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            ) : (
              <Scissors className="h-3.5 w-3.5 shrink-0 text-sky-400" />
            )}
            <span className="flex-1">{dualPane ? "Move to Other Pane" : "Move (Cut)"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              void duplicatePaths(targetPaths);
              onClose();
            }}
            className={itemBtn}
          >
            <Files className="h-3.5 w-3.5 shrink-0 text-teal-400" />
            <span className="flex-1">Duplicate</span>
          </button>

          {clipboard && clipboard.paths.length > 0 && (
            <button
              type="button"
              onClick={() => {
                void pasteFromClipboard();
                onClose();
              }}
              className={itemBtn}
            >
              <ClipboardPaste className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span className="flex-1">Paste Here ({clipboard.paths.length})</span>
            </button>
          )}

          {divider}
        </>
      )}

      {/* Create & Archive */}
      {!isInArchive && (
        <>
          <button
            type="button"
            onClick={() => {
              onNewFolder(targetDir);
              onClose();
            }}
            className={itemBtn}
          >
            <FolderPlus className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span>New Folder</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onNewTextFile(targetDir);
              onClose();
            }}
            className={itemBtn}
          >
            <FilePlus className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
            <span>New Text File…</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onCreateZip(targetPaths, isDir ? parentPath(entry.path) : targetDir);
              onClose();
            }}
            className={itemBtn}
          >
            <Archive className="h-3.5 w-3.5 shrink-0 text-purple-400" />
            <span>Compress</span>
          </button>
        </>
      )}

      {(entry.kind === "archive" || isInArchive) && (() => {
        const archPath = isInArchive ? entry.path.split("!")[0] : entry.path;
        const innerPrefix = isInArchive ? (entry.path.split("!")[1] || null) : null;
        const baseDir = parentPath(archPath);
        const subfolderName = pathBaseName(archPath).replace(
          /\.(tar\.gz|tgz|tar|zip|7z|rar|apk|jar|epub)$/i,
          "",
        );
        const canChangePassword = !isInArchive && /\.(zip|rar)$/i.test(archPath);
        return (
          <>
            <button
              type="button"
              onClick={() => {
                void extractArchiveToDir(archPath, innerPrefix, baseDir);
                onClose();
              }}
              className={`${itemBtn} text-purple-300`}
            >
              <Archive className="h-3.5 w-3.5 shrink-0 text-purple-400" />
              <span>Extract Here</span>
            </button>
            <button
              type="button"
              onClick={() => {
                void extractArchiveToDir(
                  archPath,
                  innerPrefix,
                  joinPath(baseDir, subfolderName || "extracted"),
                );
                onClose();
              }}
              className={`${itemBtn} text-purple-300`}
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-purple-400" />
              <span>Extract to {subfolderName || "folder"}/</span>
            </button>
            <button
              type="button"
              onClick={() => {
                openArchiveExtractPicker(archPath, innerPrefix);
                onClose();
              }}
              className={itemBtn}
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>Extract to...</span>
            </button>
            {dualPane && (
              <button
                type="button"
                onClick={() => {
                  void extractArchiveToOtherPane(archPath, innerPrefix);
                  onClose();
                }}
                className={itemBtn}
              >
                <Archive className="h-3.5 w-3.5 shrink-0 text-purple-400" />
                <span>Extract to Other Pane</span>
              </button>
            )}
            {canChangePassword && (
              <button
                type="button"
                onClick={() => {
                  openChangeArchivePassword(archPath);
                  onClose();
                }}
                className={itemBtn}
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>Change / Remove Password</span>
              </button>
            )}
          </>
        );
      })()}

      {!isInArchive && (
        <>
          {divider}

          {/* Rename, Mark, Hide */}
          <button
            type="button"
            onClick={() => {
              onRenameEntry(entry);
              onClose();
            }}
            className={itemBtn}
          >
            <Pencil className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
            <span>Rename</span>
          </button>

          {targetPaths.length > 1 && (
            <button
              type="button"
              onClick={() => {
                onBatchRename();
                onClose();
              }}
              className={itemBtn}
            >
              <Replace className="h-3.5 w-3.5 shrink-0 text-violet-400" />
              <span>Batch Rename Selected</span>
            </button>
          )}

          {/* Mark Submenu */}
          <div
            className="relative"
            onMouseEnter={() => setActiveSubmenu("mark")}
            onMouseLeave={() => setActiveSubmenu((cur) => (cur === "mark" ? null : cur))}
          >
            <button
              type="button"
              onClick={() => {
                toggleSelect(paneId, entry.path, isDir);
                onClose();
              }}
              className={itemBtn}
            >
              {isMarked ? (
                <CheckSquare className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              ) : (
                <Square className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              )}
              <span className="flex-1">{isMarked ? "Unmark" : "Mark"}</span>
              <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
            </button>

            {activeSubmenu === "mark" && (
              <div
                className="fixed w-48 rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-2xl"
                ref={(el) => {
                  if (!el || !el.parentElement) return;
                  const parentRect = el.parentElement.getBoundingClientRect();
                  const left = submenuOnLeft
                    ? Math.max(8, parentRect.left - el.offsetWidth + 2)
                    : Math.min(window.innerWidth - el.offsetWidth - 8, parentRect.right - 2);
                  const top = Math.max(8, Math.min(parentRect.top, window.innerHeight - el.offsetHeight - 8));
                  el.style.left = `${left}px`;
                  el.style.top = `${top}px`;
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    toggleSelect(paneId, entry.path, isDir);
                    onClose();
                  }}
                  className={itemBtn}
                >
                  {isMarked ? (
                    <Square className="h-3.5 w-3.5 text-zinc-400" />
                  ) : (
                    <CheckSquare className="h-3.5 w-3.5 text-amber-400" />
                  )}
                  <span>{isMarked ? "Unmark Item" : "Mark Item"}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    selectAllInDir(paneId, markFolderDir);
                    onClose();
                  }}
                  className={itemBtn}
                >
                  <CheckSquare className="h-3.5 w-3.5 text-zinc-300" />
                  <span>Mark All in Folder</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    invertSelectionInDir(paneId, markFolderDir);
                    onClose();
                  }}
                  className={itemBtn}
                >
                  <Replace className="h-3.5 w-3.5 text-zinc-300" />
                  <span>Invert Marks</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    clearSelection(paneId);
                    onClose();
                  }}
                  className={itemBtn}
                >
                  <Square className="h-3.5 w-3.5 text-zinc-400" />
                  <span>Unmark All</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              if (isHiddenByUser) {
                void unhidePaths(paneId, targetPaths);
              } else {
                void hidePaths(paneId, targetPaths);
              }
              onClose();
            }}
            className={itemBtn}
          >
            {isHiddenByUser ? (
              <Eye className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            ) : (
              <EyeOff className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            )}
            <span>
              {isHiddenByUser ? "Unhide" : "Hide"}
              {targetPaths.length > 1 ? ` (${targetPaths.length})` : ""}
            </span>
          </button>

          {!isInArchive && (
            <button
              type="button"
              onClick={() => {
                void sendToVault(paneId, targetPaths);
                onClose();
              }}
              className={itemBtn}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>
                Send to Vault
                {targetPaths.length > 1 ? ` (${targetPaths.length})` : ""}
              </span>
            </button>
          )}

          {isDir && (
            <button
              type="button"
              onClick={() => {
                void addFavorite(entry.name, entry.path);
                onClose();
              }}
              className={itemBtn}
            >
              <Star className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>Pin to Favorites</span>
            </button>
          )}

          {divider}

          {/* Share, Terminal, Disk Map, Show Details */}
          {!isInArchive && platform.platform !== "android" && platform.platform !== "ios" && (
            <button
              type="button"
              onClick={() => {
                void openTerminalHere(targetDir);
                onClose();
              }}
              className={itemBtn}
            >
              <Terminal className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>Open Terminal Here</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              onShareLan(targetDir);
              onClose();
            }}
            className={itemBtn}
          >
            <Share2 className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
            <span>Share via LAN (QR)</span>
          </button>

          {!isInArchive && (
            <div
              className="relative"
              onMouseEnter={() => setActiveSubmenu("send_ssh")}
              onMouseLeave={() => setActiveSubmenu((cur) => (cur === "send_ssh" ? null : cur))}
            >
              <button
                type="button"
                onClick={() =>
                  setActiveSubmenu((cur) => (cur === "send_ssh" ? null : "send_ssh"))
                }
                className={itemBtn}
              >
                <Server className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span className="flex-1">Send to SSH Host</span>
                <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
              </button>

              {activeSubmenu === "send_ssh" && (
                <div
                  style={{
                    [submenuOnLeft ? "right" : "left"]: "calc(100% - 2px)",
                    top: 0,
                  }}
                  ref={(el) => {
                    if (!el || !el.parentElement) return;
                    const parentRect = el.parentElement.getBoundingClientRect();
                    const left = submenuOnLeft
                      ? Math.max(8, parentRect.left - el.offsetWidth + 2)
                      : Math.min(window.innerWidth - el.offsetWidth - 8, parentRect.right - 2);
                    const top = Math.max(
                      8,
                      Math.min(parentRect.top, window.innerHeight - el.offsetHeight - 8),
                    );
                    el.style.left = `${left}px`;
                    el.style.top = `${top}px`;
                  }}
                  className="fixed z-50 w-52 max-h-64 overflow-y-auto rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-2xl"
                >
                  {loadingSsh ? (
                    <div className="px-3 py-1.5 text-[11px] text-zinc-400">
                      Loading hosts...
                    </div>
                  ) : !sshWorkspace || sshWorkspace.hosts.length === 0 ? (
                    <div className="px-3 py-1.5 text-[11px] text-zinc-400">
                      No saved SSH hosts
                    </div>
                  ) : (
                    sshWorkspace.hosts.map((host) => (
                      <button
                        key={host.id}
                        type="button"
                        onClick={() => void handleSendToSsh(host)}
                        className={itemBtn}
                      >
                        <Server className="h-3 w-3 shrink-0 text-amber-400" />
                        <span className="truncate">{host.label}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              void copyPathsText(targetPaths);
              onClose();
            }}
            className={itemBtn}
          >
            <Link2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            <span>Copy Path</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenDiskMap(targetDir);
              onClose();
            }}
            className={itemBtn}
          >
            <HardDrive className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>Disk Map</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenProperties(entry);
              onClose();
            }}
            className={itemBtn}
          >
            <Info className="h-3.5 w-3.5 shrink-0 text-zinc-300" />
            <span>Show Details</span>
          </button>

          {divider}

          {/* Delete */}
          <button
            type="button"
            onClick={() => {
              void deleteSelected(!platform.supports_trash, targetPaths);
              onClose();
            }}
            className={`${itemBtn} text-rose-400 hover:bg-rose-500/15`}
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0 text-rose-400" />
            <span>{platform.supports_trash ? "Delete (Move to Trash)" : "Delete Permanently"}</span>
          </button>
        </>
      )}
    </div>
  );
};
