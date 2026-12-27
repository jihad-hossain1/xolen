import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  Cloud,
  Code2,
  Columns2,
  Copy,
  CopyPlus,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  FolderOpen,
  KeyRound,
  Loader2,
  MoreVertical,
  Palette,
  Plus,
  Rows2,
  Search,
  Server,
  Shield,
  Sparkles,
  Tag,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import {
  buildSshCommandString,
  collectAllTags,
  detectOsBadge,
  duplicateSshHost,
  filterSshHosts,
  makeId,
  resolveEffectiveHostConfig,
} from "../../lib/sshWorkspace";
import {
  useXolenStore,
  type SshWorkspaceInitialSession,
  type SshWorkspaceLaunchRequest,
} from "../../store/useXolenStore";
import { getTerminalTheme } from "../../lib/terminalThemes";
import {
  applyStickyModifiers,
  getTerminalFontOption,
  loadAndroidTerminalPrefs,
  pushRecentCommand,
  saveAndroidTerminalPrefs,
  type AndroidTerminalPrefs,
} from "../../lib/androidTerminalKeys";
import {
  computeCursorPopoverPosition,
  getTerminalSuggestions,
  loadCommandUsage,
  recordCommandUsage,
  saveCommandUsage,
  shouldTabAcceptSuggestion,
  updateInputBuffer,
  type CommandUsageMap,
  type TerminalCursorMetrics,
  type TerminalSuggestion,
} from "../../lib/terminalSuggestions";
import { AndroidTerminalDock } from "./AndroidTerminalDock";
import { SshCloudSyncModal } from "./SshCloudSyncModal";
import { PtyTerminalPane, type StickyModifierState } from "./PtyTerminalPane";
import { useSshCloudSync } from "../../hooks/useSshCloudSync";
import { SftpTransferTab } from "./SftpTransferTab";
import { TerminalThemePickerModal } from "./TerminalThemePickerModal";
import type {
  SshGroup,
  SshHost,
  SshHostExecOptions,
  SshIdentity,
  SshSnippet,
  SshWorkspaceData,
} from "../../types/vfs";

interface SshTerminalViewProps {
  workspaceId: string;
  workspaceTitle: string;
  initialSession?: SshWorkspaceInitialSession;
  pendingRequest?: SshWorkspaceLaunchRequest | null;
  onConsumePendingRequest?: (requestId: string) => void;
  isActive: boolean;
  onClose: () => void;
}

interface SplitPane {
  id: string;
  exited?: boolean;
}

interface SessionTab {
  id: string;
  kind: "local" | "ssh";
  title: string;
  cwd?: string | null;
  host?: SshHost;
  sshOpts?: SshHostExecOptions;
  startupCommand?: string | null;
  colorTheme?: string | null;
  splitLayout: "single" | "horizontal" | "vertical";
  panes: SplitPane[];
  activePaneId: string;
}

type MainTab = "vaults" | "sftp" | string;
type VaultSection = "hosts" | "keychain" | "snippets";

const EMPTY_WORKSPACE: SshWorkspaceData = {
  groups: [],
  identities: [],
  snippets: [],
  hosts: [],
};

const OS_OPTIONS = [
  { value: "", label: "Auto-detect" },
  { value: "ubuntu", label: "Ubuntu" },
  { value: "debian", label: "Debian" },
  { value: "fedora", label: "Fedora / RHEL" },
  { value: "arch", label: "Arch Linux" },
  { value: "alpine", label: "Alpine" },
  { value: "windows", label: "Windows" },
  { value: "linux", label: "Generic Linux" },
];

export const SshTerminalView: React.FC<SshTerminalViewProps> = ({
  workspaceId,
  workspaceTitle,
  initialSession,
  pendingRequest,
  onConsumePendingRequest,
  isActive,
  onClose,
}) => {
  const pushToast = useXolenStore((s) => s.pushToast);
  const platform = useXolenStore((s) => s.platform);
  const isAndroid = platform.platform === "android" || platform.platform === "ios";
  const sshWorkspaces = useXolenStore((s) => s.sshWorkspaces);
  const focusSshWorkspace = useXolenStore((s) => s.focusSshWorkspace);
  const openNewSshWorkspace = useXolenStore((s) => s.openNewSshWorkspace);
  const setSshWorkspaceSessionCount = useXolenStore(
    (s) => s.setSshWorkspaceSessionCount,
  );

  const [workspace, setWorkspace] = useState<SshWorkspaceData>(EMPTY_WORKSPACE);
  const [localKeys, setLocalKeys] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<MainTab>("vaults");
  const [sftpHostId, setSftpHostId] = useState<string | null>(null);
  const [vaultSection, setVaultSection] = useState<VaultSection>("hosts");
  const [sessions, setSessions] = useState<SessionTab[]>([]);

  // Filtering
  const [query, setQuery] = useState("");
  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [newGroupName, setNewGroupName] = useState("");
  const [showNewGroup, setShowNewGroup] = useState(false);

  // Host drawer (create / edit)
  const [hostDrawerOpen, setHostDrawerOpen] = useState(false);
  const [editingHostId, setEditingHostId] = useState<string | null>(null);
  const [formAddress, setFormAddress] = useState("");
  const [formLabel, setFormLabel] = useState("");
  const [formPort, setFormPort] = useState("22");
  const [formGroupId, setFormGroupId] = useState("");
  const [formTags, setFormTags] = useState("");
  const [formOsIcon, setFormOsIcon] = useState("");
  const [formUsername, setFormUsername] = useState("");
  const [formPassword, setFormPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [formIdentityId, setFormIdentityId] = useState("");
  const [formKeyPath, setFormKeyPath] = useState("");
  const [formAgentFwd, setFormAgentFwd] = useState(false);
  const [formJumpHost, setFormJumpHost] = useState("");
  const [formStartupSnippetId, setFormStartupSnippetId] = useState("");
  const [formNotes, setFormNotes] = useState("");
  const [formColorTheme, setFormColorTheme] = useState("");
  const [showDrawerThemes, setShowDrawerThemes] = useState(false);

  // Host context menu
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    host: SshHost;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [connectingHostId, setConnectingHostId] = useState<string | null>(null);
  const [connectError, setConnectError] = useState<{
    host: SshHost;
    message: string;
  } | null>(null);

  // Keychain form
  const [idLabel, setIdLabel] = useState("");
  const [idUser, setIdUser] = useState("");
  const [idKeyPath, setIdKeyPath] = useState("");
  const [idAgentFwd, setIdAgentFwd] = useState(false);

  // Snippet form
  const [snipLabel, setSnipLabel] = useState("");
  const [snipCmd, setSnipCmd] = useState("");
  const [snipDesc, setSnipDesc] = useState("");

  // Active terminal snippet picker, theme picker & tab context menu / inline rename
  const [showSnippetPicker, setShowSnippetPicker] = useState(false);
  const [themePickerTabId, setThemePickerTabId] = useState<string | null>(null);
  const [previewThemeMap, setPreviewThemeMap] = useState<Record<string, string | null>>({});
  const [tabContextMenu, setTabContextMenu] = useState<{
    x: number;
    y: number;
    tab: SessionTab;
  } | null>(null);
  const [renamingTabId, setRenamingTabId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const initializedFromProp = useState(() => Boolean(initialSession))[0];

  // Android-only mobile terminal state (prefs, sticky Ctrl/Alt, touch cursor pad, focus hooks)
  const [androidPrefs, setAndroidPrefs] = useState<AndroidTerminalPrefs>(() =>
    loadAndroidTerminalPrefs(),
  );
  const [commandUsage, setCommandUsage] = useState<CommandUsageMap>(() =>
    loadCommandUsage(),
  );
  const [inputBufferMap, setInputBufferMap] = useState<Record<string, string>>({});
  const [cursorMetricsMap, setCursorMetricsMap] = useState<
    Record<string, TerminalCursorMetrics>
  >({});
  const [popoverDismissedBufMap, setPopoverDismissedBufMap] = useState<
    Record<string, string>
  >({});
  const [showSuggestions, setShowSuggestions] = useState(true);
  const [showCloudSyncModal, setShowCloudSyncModal] = useState(false);
  const cloudSync = useSshCloudSync();

  const sessionsRef = useRef<SessionTab[]>(sessions);
  sessionsRef.current = sessions;
  useEffect(() => {
    return () => {
      for (const s of sessionsRef.current) {
        for (const p of s.panes) {
          void ipc.ptyClose(p.id);
        }
      }
    };
  }, []);

  const inputBufferMapRef = useRef<Record<string, string>>({});
  const commandUsageRef = useRef<CommandUsageMap>(commandUsage);
  const showSuggestionsRef = useRef(showSuggestions);
  const snippetsRef = useRef(workspace.snippets);
  const interceptorsRef = useRef<
    Record<string, React.MutableRefObject<((data: string) => string) | null>>
  >({});

  commandUsageRef.current = commandUsage;
  showSuggestionsRef.current = showSuggestions;
  snippetsRef.current = workspace.snippets;
  const [ctrlMode, setCtrlMode] = useState<"off" | "armed" | "locked">("off");
  const [altMode, setAltMode] = useState<"off" | "armed" | "locked">("off");
  const [touchCursorMode, setTouchCursorMode] = useState(false);
  const lastModTapRef = useRef<{ mod: "ctrl" | "alt"; time: number } | null>(null);
  const paneFocusMapRef = useRef<Record<string, () => void>>({});
  const stickyModifiersRef = useRef<StickyModifierState>({
    ctrl: false,
    alt: false,
  });

  stickyModifiersRef.current = {
    ctrl: ctrlMode !== "off",
    alt: altMode !== "off",
    onConsume: () => {
      setCtrlMode((m) => (m === "armed" ? "off" : m));
      setAltMode((m) => (m === "armed" ? "off" : m));
    },
  };

  const updateAndroidPrefs = (next: AndroidTerminalPrefs) => {
    setAndroidPrefs(next);
    saveAndroidTerminalPrefs(next);
  };

  const handleTapAndroidModifier = (mod: "ctrl" | "alt") => {
    const now = Date.now();
    const isDoubleTap =
      lastModTapRef.current?.mod === mod &&
      now - lastModTapRef.current.time < 350;
    lastModTapRef.current = { mod, time: now };

    const setter = mod === "ctrl" ? setCtrlMode : setAltMode;
    setter((prev) => {
      if (prev === "locked") return "off";
      if (prev === "armed") return isDoubleTap ? "locked" : "off";
      return "armed";
    });
  };

  const handleRecordAndroidCommand = (command: string) => {
    const nextRecent = pushRecentCommand(androidPrefs.recentCommands, command);
    updateAndroidPrefs({ ...androidPrefs, recentCommands: nextRecent });
    setCommandUsage((prev) => {
      const nextUsage = recordCommandUsage(prev, command);
      saveCommandUsage(nextUsage);
      return nextUsage;
    });
  };

  const interceptSessionData = (sessionId: string, data: string): string => {
    const currentBuf = inputBufferMapRef.current[sessionId] ?? "";

    // Smart Tab: append matched suffix when suggestions are visible and input isn't a file path
    if (data === "\t" && showSuggestionsRef.current) {
      const suggestions = getTerminalSuggestions(
        currentBuf,
        commandUsageRef.current,
        snippetsRef.current,
        1,
      );
      const top = suggestions[0];
      if (shouldTabAcceptSuggestion(currentBuf, top)) {
        const nextBuf = top.text;
        inputBufferMapRef.current[sessionId] = nextBuf;
        setInputBufferMap((prev) => ({ ...prev, [sessionId]: nextBuf }));
        return top.remainder;
      }
      // Remote shell tab completion will alter the line, so clear local buffer estimate
      if (currentBuf) {
        inputBufferMapRef.current[sessionId] = "";
        setInputBufferMap((prev) => ({ ...prev, [sessionId]: "" }));
      }
      return data;
    }

    const { nextBuffer, submittedCommand } = updateInputBuffer(currentBuf, data);
    if (nextBuffer !== currentBuf) {
      inputBufferMapRef.current[sessionId] = nextBuffer;
      setInputBufferMap((prev) => ({ ...prev, [sessionId]: nextBuffer }));
    }
    if (submittedCommand) {
      setCommandUsage((prev) => {
        const nextUsage = recordCommandUsage(prev, submittedCommand);
        saveCommandUsage(nextUsage);
        return nextUsage;
      });
      if (isAndroid) {
        setAndroidPrefs((prev) => {
          const next = {
            ...prev,
            recentCommands: pushRecentCommand(prev.recentCommands, submittedCommand),
          };
          saveAndroidTerminalPrefs(next);
          return next;
        });
      }
    }
    return data;
  };

  const getSessionInterceptorRef = (
    sessionId: string,
  ): React.MutableRefObject<((data: string) => string) | null> => {
    if (!interceptorsRef.current[sessionId]) {
      interceptorsRef.current[sessionId] = { current: null };
    }
    interceptorsRef.current[sessionId].current = (data: string) =>
      interceptSessionData(sessionId, data);
    return interceptorsRef.current[sessionId];
  };

  const handleApplySuggestion = (
    session: SessionTab,
    suggestion: TerminalSuggestion,
  ) => {
    if (!suggestion.remainder) return;
    void ipc.ptyWrite(session.activePaneId, suggestion.remainder);
    inputBufferMapRef.current[session.id] = suggestion.text;
    setInputBufferMap((prev) => ({ ...prev, [session.id]: suggestion.text }));
    setPopoverDismissedBufMap((prev) => ({
      ...prev,
      [session.id]: suggestion.text,
    }));
    paneFocusMapRef.current[session.activePaneId]?.();
  };

  const androidFontOption = useMemo(
    () => getTerminalFontOption(androidPrefs.fontFamilyId),
    [androidPrefs.fontFamilyId],
  );
  const isAndroidSessionFullscreen =
    isAndroid && activeTab !== "vaults" && activeTab !== "sftp";

  // Keep mobile fullscreen SSH terminal & AndroidTerminalDock pinned cleanly above the soft keyboard
  const [mobileViewport, setMobileViewport] = useState<{
    top: number;
    height: number;
  } | null>(null);

  useEffect(() => {
    if (!isAndroidSessionFullscreen || typeof window === "undefined") {
      setMobileViewport(null);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      setMobileViewport({
        top: Math.max(0, Math.round(vv.offsetTop)),
        height: Math.max(200, Math.round(vv.height)),
      });
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [isAndroidSessionFullscreen]);

  useEffect(() => {
    if (!initializedFromProp || !initialSession) return;
    const paneId = makeId(initialSession.kind);
    const tab: SessionTab = {
      id: paneId,
      kind: initialSession.kind,
      title: initialSession.title,
      cwd: initialSession.cwd ?? null,
      host: initialSession.host,
      sshOpts: initialSession.sshOpts,
      startupCommand: initialSession.startupCommand ?? null,
      splitLayout: "single",
      panes: [{ id: paneId }],
      activePaneId: paneId,
    };
    setSessions([tab]);
    setActiveTab(paneId);
    // Run only once on mount for duplicated-in-new-window workspaces
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const lastProcessedRequestIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingRequest) return;
    if (lastProcessedRequestIdRef.current === pendingRequest.id) return;
    lastProcessedRequestIdRef.current = pendingRequest.id;

    if (pendingRequest.kind === "session") {
      const s = pendingRequest.session;
      const paneId = makeId(s.kind);
      const tab: SessionTab = {
        id: paneId,
        kind: s.kind,
        title: s.title,
        cwd: s.cwd ?? null,
        host: s.host,
        sshOpts: s.sshOpts,
        startupCommand: s.startupCommand ?? null,
        colorTheme: s.colorTheme ?? null,
        splitLayout: "single",
        panes: [{ id: paneId }],
        activePaneId: paneId,
      };
      setSessions((prev) => [...prev, tab]);
      setActiveTab(paneId);
    } else if (pendingRequest.kind === "sftp") {
      setSftpHostId(pendingRequest.hostId);
      setActiveTab("sftp");
    } else if (pendingRequest.kind === "vaults") {
      setActiveTab("vaults");
    }
    onConsumePendingRequest?.(pendingRequest.id);
  }, [pendingRequest, onConsumePendingRequest]);

  useEffect(() => {
    setSshWorkspaceSessionCount(workspaceId, sessions.length);
  }, [workspaceId, sessions.length, setSshWorkspaceSessionCount]);

  useEffect(() => {
    if (!tabContextMenu) return;
    const close = () => setTabContextMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [tabContextMenu]);

  useEffect(() => {
    void (async () => {
      try {
        const [data, keys] = await Promise.all([
          ipc.sshWorkspaceLoad(),
          ipc.sshListLocalKeys(),
        ]);
        setWorkspace(data);
        setLocalKeys(keys);
      } catch (err) {
        pushToast("error", `Failed to load SSH workspace: ${String(err)}`);
      }
    })();
  }, [pushToast]);

  const persistWorkspace = async (next: SshWorkspaceData) => {
    setWorkspace(next);
    try {
      await ipc.sshWorkspaceSave(next);
    } catch (err) {
      pushToast("error", `Failed to save SSH workspace: ${String(err)}`);
    }
    if (cloudSync.isAuthenticated && cloudSync.autoSync) {
      void cloudSync.pushToCloud(next).catch(() => {
        pushToast("info", "Saved locally (offline — cloud sync will retry later).");
      });
    }
  };

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [contextMenu]);

  const allTags = useMemo(() => collectAllTags(workspace.hosts), [workspace.hosts]);
  const filteredHosts = useMemo(
    () => filterSshHosts(workspace.hosts, query, selectedGroupId, selectedTag),
    [workspace.hosts, query, selectedGroupId, selectedTag],
  );

  const openNewHostDrawer = (host?: SshHost) => {
    setEditingHostId(host?.id ?? null);
    setFormAddress(host?.address ?? "");
    setFormLabel(host?.label ?? "");
    setFormPort(String(host?.port ?? 22));
    setFormGroupId(host?.group_id ?? selectedGroupId ?? "");
    setFormTags((host?.tags ?? []).join(", "));
    setFormOsIcon(host?.os_icon ?? "");
    setFormUsername(host?.username ?? "");
    setFormPassword(host?.password ?? "");
    setShowPassword(false);
    setFormIdentityId(host?.identity_id ?? "");
    setFormKeyPath(host?.key_path ?? "");
    setFormAgentFwd(Boolean(host?.agent_forwarding));
    setFormJumpHost(host?.jump_host ?? "");
    setFormStartupSnippetId(host?.startup_snippet_id ?? "");
    setFormNotes(host?.notes ?? "");
    setFormColorTheme(host?.color_theme ?? "");
    setShowDrawerThemes(false);
    setHostDrawerOpen(true);
  };

  const buildHostFromForm = (): SshHost | null => {
    const address = formAddress.trim();
    if (!address) {
      pushToast("error", "Enter an IP address or hostname.");
      return null;
    }
    const label = formLabel.trim() || address;
    const portNum = Math.max(1, Math.min(65535, Number(formPort) || 22));
    const tags = formTags
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);
    return {
      id: editingHostId ?? makeId("host"),
      label,
      address,
      port: portNum,
      group_id: formGroupId || null,
      tags,
      os_icon: formOsIcon || null,
      username: formUsername.trim() || null,
      password: formPassword || null,
      identity_id: formIdentityId || null,
      key_path: formKeyPath.trim() || null,
      agent_forwarding: formAgentFwd,
      jump_host: formJumpHost.trim() || null,
      startup_snippet_id: formStartupSnippetId || null,
      notes: formNotes.trim() || null,
      color_theme: formColorTheme || null,
    };
  };

  const saveHost = async (andConnect = false) => {
    const host = buildHostFromForm();
    if (!host) return;
    const exists = workspace.hosts.some((h) => h.id === host.id);
    const hosts = exists
      ? workspace.hosts.map((h) => (h.id === host.id ? host : h))
      : [host, ...workspace.hosts];
    await persistWorkspace({ ...workspace, hosts });
    setHostDrawerOpen(false);
    pushToast("success", exists ? `Updated host "${host.label}"` : `Saved host "${host.label}"`);
    if (andConnect) {
      openSshSession(host);
    } else if (activeTab === "sftp") {
      setSftpHostId(host.id);
    }
  };

  const removeHost = async (host: SshHost) => {
    const hosts = workspace.hosts.filter((h) => h.id !== host.id);
    await persistWorkspace({ ...workspace, hosts });
    pushToast("info", `Removed host "${host.label}"`);
  };

  const moveHostToGroup = async (host: SshHost, groupId: string | null) => {
    const hosts = workspace.hosts.map((h) =>
      h.id === host.id ? { ...h, group_id: groupId } : h,
    );
    await persistWorkspace({ ...workspace, hosts });
  };

  const createGroup = async () => {
    const name = newGroupName.trim();
    if (!name) return;
    const group: SshGroup = { id: makeId("grp"), name };
    await persistWorkspace({ ...workspace, groups: [...workspace.groups, group] });
    setNewGroupName("");
    setShowNewGroup(false);
  };

  const deleteGroup = async (groupId: string) => {
    await persistWorkspace({
      ...workspace,
      groups: workspace.groups.filter((g) => g.id !== groupId),
      hosts: workspace.hosts.map((h) =>
        h.group_id === groupId ? { ...h, group_id: null } : h,
      ),
    });
    if (selectedGroupId === groupId) setSelectedGroupId(null);
  };

  const addIdentity = async () => {
    if (!idLabel.trim()) return;
    const identity: SshIdentity = {
      id: makeId("id"),
      label: idLabel.trim(),
      username: idUser.trim(),
      key_path: idKeyPath.trim() || null,
      agent_forwarding: idAgentFwd,
    };
    await persistWorkspace({
      ...workspace,
      identities: [...workspace.identities, identity],
    });
    setIdLabel("");
    setIdUser("");
    setIdKeyPath("");
    setIdAgentFwd(false);
  };

  const addSnippet = async () => {
    if (!snipLabel.trim() || !snipCmd.trim()) return;
    const snippet: SshSnippet = {
      id: makeId("snip"),
      label: snipLabel.trim(),
      command: snipCmd.trim(),
      description: snipDesc.trim() || null,
    };
    await persistWorkspace({
      ...workspace,
      snippets: [...workspace.snippets, snippet],
    });
    setSnipLabel("");
    setSnipCmd("");
    setSnipDesc("");
  };

  const openLocalTerminal = () => {
    const id = makeId("local");
    const tab: SessionTab = {
      id,
      kind: "local",
      title: "Local Terminal",
      colorTheme: workspace.default_terminal_theme ?? null,
      splitLayout: "single",
      panes: [{ id }],
      activePaneId: id,
    };
    setSessions((prev) => [...prev, tab]);
    setActiveTab(id);
  };

  const openSshSession = async (host: SshHost) => {
    if (connectingHostId === host.id) return;
    const startupSnippet = host.startup_snippet_id
      ? workspace.snippets.find((sn) => sn.id === host.startup_snippet_id)
      : undefined;
    const eff = resolveEffectiveHostConfig(
      host,
      workspace.groups,
      workspace.identities,
    );

    const sshOpts: SshHostExecOptions = {
      host: host.address,
      port: eff.port,
      username: eff.username,
      password: eff.password,
      key_path: eff.keyPath,
      agent_forwarding: eff.agentForwarding,
      jump_host: eff.jumpHost,
      command: "",
    };

    setConnectingHostId(host.id);
    setConnectError(null);
    try {
      await ipc.sshTestConnection(sshOpts);
    } catch (err) {
      const msg = String(err);
      setConnectError({ host, message: msg });
      pushToast("error", `Failed to connect to ${host.label || host.address}: ${msg}`);
      return;
    } finally {
      setConnectingHostId((cur) => (cur === host.id ? null : cur));
    }

    const id = makeId("ssh");
    const tab: SessionTab = {
      id,
      kind: "ssh",
      title: host.label || host.address,
      host,
      sshOpts,
      startupCommand: startupSnippet?.command ?? null,
      colorTheme: host.color_theme ?? workspace.default_terminal_theme ?? null,
      splitLayout: "single",
      panes: [{ id }],
      activePaneId: id,
    };
    setSessions((prev) => [...prev, tab]);
    setActiveTab(id);
  };

  const duplicateTab = (tab: SessionTab) => {
    const id = makeId(tab.kind);
    const copy: SessionTab = {
      id,
      kind: tab.kind,
      title: tab.title,
      host: tab.host,
      sshOpts: tab.sshOpts,
      startupCommand: tab.startupCommand,
      colorTheme: tab.colorTheme ?? null,
      splitLayout: "single",
      panes: [{ id }],
      activePaneId: id,
    };
    setSessions((prev) => [...prev, copy]);
    setActiveTab(id);
  };

  const duplicateTabInNewWindow = (tab: SessionTab) => {
    openNewSshWorkspace({
      kind: tab.kind,
      title: tab.title,
      host: tab.host,
      sshOpts: tab.sshOpts,
      startupCommand: tab.startupCommand,
    });
  };

  const splitTab = (tabId: string, layout: "horizontal" | "vertical") => {
    setSessions((prev) =>
      prev.map((t) => {
        if (t.id !== tabId) return t;
        const newPaneId = makeId(`${t.kind}-split`);
        return {
          ...t,
          splitLayout: layout,
          panes: [...t.panes, { id: newPaneId }],
          activePaneId: newPaneId,
        };
      }),
    );
    setActiveTab(tabId);
  };

  const closeSplitPane = (tabId: string, paneId: string) => {
    void ipc.ptyClose(paneId);
    setSessions((prev) => {
      const next = prev
        .map((t) => {
          if (t.id !== tabId) return t;
          const remaining = t.panes.filter((p) => p.id !== paneId);
          if (remaining.length === 0) return null;
          return {
            ...t,
            splitLayout: remaining.length === 1 ? "single" : t.splitLayout,
            panes: remaining,
            activePaneId:
              t.activePaneId === paneId ? remaining[remaining.length - 1].id : t.activePaneId,
          };
        })
        .filter((x): x is SessionTab => x !== null);
      if (!next.some((t) => t.id === tabId)) {
        setActiveTab((cur) =>
          cur === tabId ? (next[next.length - 1]?.id ?? "vaults") : cur,
        );
      }
      return next;
    });
  };

  const startRenameTab = (tab: SessionTab) => {
    setRenamingTabId(tab.id);
    setRenameDraft(tab.title);
  };

  const commitRenameTab = () => {
    if (!renamingTabId) return;
    const clean = renameDraft.trim();
    if (clean) {
      setSessions((prev) =>
        prev.map((t) => (t.id === renamingTabId ? { ...t, title: clean } : t)),
      );
    }
    setRenamingTabId(null);
    setRenameDraft("");
  };

  const closeSession = (id: string) => {
    const target = sessions.find((s) => s.id === id);
    if (target) {
      for (const p of target.panes) {
        void ipc.ptyClose(p.id);
      }
    } else {
      void ipc.ptyClose(id);
    }
    setSessions((prev) => prev.filter((s) => s.id !== id));
    if (activeTab === id) {
      setActiveTab("vaults");
    }
  };

  const handleCloseWorkspace = () => {
    for (const s of sessions) {
      for (const p of s.panes) {
        void ipc.ptyClose(p.id);
      }
    }
    onClose();
  };

  const applySessionTheme = async (session: SessionTab, themeId: string) => {
    setSessions((prev) =>
      prev.map((s) => (s.id === session.id ? { ...s, colorTheme: themeId } : s)),
    );
    setThemePickerTabId(null);
    if (session.kind === "ssh" && session.host) {
      const hostId = session.host.id;
      const hosts = workspace.hosts.map((h) =>
        h.id === hostId ? { ...h, color_theme: themeId } : h,
      );
      await persistWorkspace({ ...workspace, hosts });
      setSessions((prev) =>
        prev.map((s) =>
          s.host?.id === hostId
            ? { ...s, colorTheme: themeId, host: { ...s.host, color_theme: themeId } }
            : s,
        ),
      );
    } else {
      await persistWorkspace({ ...workspace, default_terminal_theme: themeId });
    }
  };

  const openExternal = async (host: SshHost) => {
    const eff = resolveEffectiveHostConfig(host, workspace.groups, workspace.identities);
    try {
      await ipc.sshOpenExternal({
        host: host.address,
        port: eff.port,
        username: eff.username,
        key_path: eff.keyPath,
        agent_forwarding: eff.agentForwarding,
        jump_host: eff.jumpHost,
        command: "",
      });
    } catch (err) {
      pushToast("error", String(err));
    }
  };

  const copyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1500);
    } catch {
      pushToast("error", "Clipboard write failed.");
    }
  };

  return (
    <div
      style={
        isActive && isAndroidSessionFullscreen && mobileViewport
          ? {
              top: `${mobileViewport.top}px`,
              height: `${mobileViewport.height}px`,
            }
          : undefined
      }
      className={
        isActive
          ? isAndroidSessionFullscreen
            ? "fixed inset-x-0 top-0 z-50 flex flex-col overflow-hidden bg-zinc-950 text-zinc-100" +
              (mobileViewport ? "" : " bottom-0")
            : "relative flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-900 text-zinc-100"
          : "hidden"
      }
    >
        {/* Top Workspace Tab Bar (hidden on Android during fullscreen terminal session; AndroidTerminalDock handles navigation) */}
        {!isAndroidSessionFullscreen && (
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-950/80 px-2 py-1.5 text-xs">
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {sshWorkspaces.length > 1 ? (
              <div className="mr-1 flex shrink-0 items-center gap-1">
                {sshWorkspaces.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => focusSshWorkspace(ws.id)}
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
                      ws.id === workspaceId
                        ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                        : "border-zinc-700 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                    }`}
                    title={`Switch to ${ws.title}`}
                  >
                    {ws.title}
                  </button>
                ))}
              </div>
            ) : (
              <span className="hidden shrink-0 rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-amber-300 sm:inline">
                {workspaceTitle}
              </span>
            )}
            <button
              type="button"
              onClick={() => setActiveTab("vaults")}
              className={`flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                activeTab === "vaults"
                  ? "bg-zinc-800 text-amber-300"
                  : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
              }`}
            >
              <Shield className="h-3.5 w-3.5" />
              Vaults
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("sftp")}
              className={`flex shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                activeTab === "sftp"
                  ? "bg-zinc-800 text-amber-300"
                  : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              SFTP
            </button>

            {sessions.length > 0 && <div className="mx-1 h-4 w-px bg-zinc-700" />}

            {sessions.map((tab) => (
              <div
                key={tab.id}
                data-no-drag="true"
                onClick={() => setActiveTab(tab.id)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setTabContextMenu({
                    x: Math.min(e.clientX, window.innerWidth - 220),
                    y: Math.min(e.clientY, window.innerHeight - 260),
                    tab,
                  });
                }}
                className={`group flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1.5 transition ${
                  activeTab === tab.id
                    ? "bg-zinc-800 text-zinc-100"
                    : "text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200"
                }`}
                title="Right-click for tab options (Duplicate, Rename, Split, Close)"
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeSession(tab.id);
                  }}
                  className="rounded p-0.5 text-zinc-500 hover:bg-zinc-700 hover:text-zinc-100"
                  title="Close tab"
                >
                  <X className="h-3 w-3" />
                </button>
                <Terminal
                  className={`h-3.5 w-3.5 ${
                    tab.kind === "local" ? "text-amber-400" : "text-emerald-400"
                  }`}
                />
                {renamingTabId === tab.id ? (
                  <input
                    autoFocus
                    value={renameDraft}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenameDraft(e.target.value)}
                    onBlur={commitRenameTab}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitRenameTab();
                      if (e.key === "Escape") {
                        setRenamingTabId(null);
                        setRenameDraft("");
                      }
                    }}
                    className="w-28 rounded border border-amber-500/60 bg-zinc-950 px-1 py-0.5 text-xs text-zinc-100 outline-none"
                  />
                ) : (
                  <span className="max-w-[140px] truncate">{tab.title}</span>
                )}
              </div>
            ))}

            {!isAndroid && (
              <button
                type="button"
                onClick={openLocalTerminal}
                className="ml-0.5 flex shrink-0 items-center justify-center rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-amber-300"
                title="New Local Terminal Tab"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={handleCloseWorkspace}
              className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
              title="Close SSH Workspace"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        )}

        {/* Main Content */}
        {activeTab === "vaults" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Action Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900 px-4 py-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => openNewHostDrawer()}
                  className="flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
                >
                  <Plus className="h-3.5 w-3.5" />
                  New host
                </button>
                {!isAndroid && (
                  <button
                    type="button"
                    onClick={openLocalTerminal}
                    className="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-700"
                  >
                    <Terminal className="h-3.5 w-3.5 text-amber-400" />
                    Terminal
                  </button>
                )}

                <button
                  type="button"
                  onMouseEnter={() => cloudSync.prefetchConfigs()}
                  onClick={() => {
                    cloudSync.prefetchConfigs();
                    setShowCloudSyncModal(true);
                  }}
                  className="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 font-medium text-zinc-200 hover:bg-zinc-700"
                  title="Export/Import SSH JSON (offline) or optional Cloud Sync"
                >
                  <Cloud
                    className={`h-3.5 w-3.5 ${
                      cloudSync.isAuthenticated ? "text-emerald-400" : "text-amber-400"
                    }`}
                  />
                  <span>
                    {cloudSync.isAuthenticated && cloudSync.user
                      ? `Sync (${cloudSync.user.name})`
                      : "Sync / JSON"}
                  </span>
                </button>

                <div className="ml-1 flex items-center rounded-md border border-zinc-800 bg-zinc-950/60 p-0.5">
                  {(
                    [
                      { id: "hosts", label: "Hosts", icon: Server },
                      { id: "keychain", label: "Keychain", icon: KeyRound },
                      { id: "snippets", label: "Snippets", icon: Code2 },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setVaultSection(id)}
                      className={`flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium ${
                        vaultSection === id
                          ? "bg-zinc-800 text-amber-300"
                          : "text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      <Icon className="h-3 w-3" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {vaultSection === "hosts" && (
                <div className="relative">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search hosts, IPs, tags..."
                    className="w-56 rounded-md border border-zinc-700 bg-zinc-950/70 py-1.5 pr-3 pl-8 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Vaults Body */}
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {vaultSection === "hosts" && (
                <div className="space-y-4">
                  {/* Groups Bar */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                      Groups:
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedGroupId(null)}
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] ${
                        selectedGroupId === null
                          ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                          : "border-zinc-700 bg-zinc-800/70 text-zinc-300 hover:bg-zinc-800"
                      }`}
                    >
                      All ({workspace.hosts.length})
                    </button>
                    {workspace.groups.map((g) => (
                      <div
                        key={g.id}
                        className={`flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] ${
                          selectedGroupId === g.id
                            ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                            : "border-zinc-700 bg-zinc-800/70 text-zinc-300"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedGroupId((cur) => (cur === g.id ? null : g.id))
                          }
                          className="flex items-center gap-1"
                        >
                          <Folder className="h-3 w-3" />
                          {g.name}
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteGroup(g.id)}
                          className="ml-0.5 text-zinc-500 hover:text-rose-400"
                          title={`Delete group ${g.name}`}
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))}
                    {showNewGroup ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void createGroup();
                        }}
                        className="flex items-center gap-1"
                      >
                        <input
                          autoFocus
                          value={newGroupName}
                          onChange={(e) => setNewGroupName(e.target.value)}
                          placeholder="Group name"
                          className="w-32 rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-100 focus:border-amber-500 focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="rounded bg-amber-500 px-2 py-0.5 text-[11px] font-semibold text-zinc-950"
                        >
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowNewGroup(false)}
                          className="text-zinc-500 hover:text-zinc-200"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowNewGroup(true)}
                        className="flex items-center gap-1 rounded-full border border-dashed border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-400 hover:border-zinc-500 hover:text-zinc-200"
                      >
                        <Plus className="h-3 w-3" />
                        Group
                      </button>
                    )}
                  </div>

                  {/* Tags Bar */}
                  {allTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Tag className="h-3 w-3 text-zinc-500" />
                      {allTags.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setSelectedTag((cur) => (cur === tag ? null : tag))}
                          className={`rounded border px-2 py-0.5 text-[10px] ${
                            selectedTag === tag
                              ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                              : "border-zinc-800 bg-zinc-950/50 text-zinc-400 hover:text-zinc-200"
                          }`}
                        >
                          #{tag}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Hosts Grid */}
                  <div>
                    <h3 className="mb-2.5 text-xs font-semibold text-zinc-200">Hosts</h3>
                    {connectError && (
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                        <div className="flex min-w-0 flex-1 items-start gap-2">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                          <div className="min-w-0">
                            <div className="font-semibold text-rose-100">
                              Could not connect to {connectError.host.label || connectError.host.address}
                            </div>
                            <div className="break-words text-[11px] text-rose-300">
                              {connectError.message}
                            </div>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const h = connectError.host;
                              setConnectError(null);
                              openNewHostDrawer(h);
                            }}
                            className="rounded border border-rose-400/40 bg-rose-500/20 px-2 py-1 text-[11px] font-medium text-rose-100 hover:bg-rose-500/30"
                          >
                            Edit Host
                          </button>
                          <button
                            type="button"
                            onClick={() => setConnectError(null)}
                            className="rounded p-1 text-rose-300 hover:bg-rose-500/20 hover:text-rose-100"
                            title="Dismiss"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                    {filteredHosts.length === 0 ? (
                      <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-zinc-800 bg-zinc-950/30 py-14 text-center text-xs text-zinc-400">
                        <Server className="h-8 w-8 text-zinc-600" />
                        <p>
                          {workspace.hosts.length === 0
                            ? "No saved SSH hosts yet."
                            : "No hosts match the current filter."}
                        </p>
                        <button
                          type="button"
                          onClick={() => openNewHostDrawer()}
                          className="mt-1 rounded-md bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
                        >
                          + Add Your First Host
                        </button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                        {filteredHosts.map((host) => {
                          const eff = resolveEffectiveHostConfig(
                            host,
                            workspace.groups,
                            workspace.identities,
                          );
                          const badge = detectOsBadge(host);
                          const group = host.group_id
                            ? workspace.groups.find((g) => g.id === host.group_id)
                            : null;
                          const isConnecting = connectingHostId === host.id;
                          return (
                            <div
                              key={host.id}
                              onClick={() => void openSshSession(host)}
                              onContextMenu={(e) => {
                                e.preventDefault();
                                setContextMenu({ x: e.clientX, y: e.clientY, host });
                              }}
                              className={`group flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition ${
                                isConnecting
                                  ? "border-amber-500/60 bg-amber-500/10"
                                  : "border-zinc-800 bg-zinc-950/60 hover:border-amber-500/50 hover:bg-zinc-800/60"
                              }`}
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-3">
                                <div
                                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border text-xs font-bold ${badge.colorClass}`}
                                >
                                  {isConnecting ? (
                                    <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
                                  ) : (
                                    badge.label
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 truncate font-semibold text-zinc-100">
                                    <span className="truncate">{host.label}</span>
                                    {isConnecting && (
                                      <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                                        Connecting...
                                      </span>
                                    )}
                                    {host.color_theme && (
                                      <span
                                        style={{
                                          backgroundColor: getTerminalTheme(host.color_theme).preview.accent,
                                        }}
                                        className="h-2 w-2 shrink-0 rounded-full border border-zinc-600"
                                        title={`Theme: ${getTerminalTheme(host.color_theme).name}`}
                                      />
                                    )}
                                  </div>
                                  <div className="truncate font-mono text-[11px] text-zinc-400">
                                    ssh, {eff.username ? `${eff.username}@` : ""}
                                    {host.address}
                                    {eff.port !== 22 ? `:${eff.port}` : ""}
                                  </div>
                                  {(group || (host.tags ?? []).length > 0) && (
                                    <div className="mt-1 flex flex-wrap gap-1">
                                      {group && (
                                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                                          {group.name}
                                        </span>
                                      )}
                                      {(host.tags ?? []).slice(0, 3).map((t) => (
                                        <span
                                          key={t}
                                          className="rounded border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-400"
                                        >
                                          #{t}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  setContextMenu({
                                    x: Math.min(rect.left, window.innerWidth - 220),
                                    y: Math.min(rect.bottom + 4, window.innerHeight - 300),
                                    host,
                                  });
                                }}
                                className="rounded p-1 text-zinc-500 hover:bg-zinc-700 hover:text-zinc-100"
                                title="Host actions"
                              >
                                <MoreVertical className="h-4 w-4" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Keychain Section */}
              {vaultSection === "keychain" && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <div className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/40 p-4">
                    <h3 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
                      <KeyRound className="h-4 w-4 text-amber-400" />
                      Saved Identities
                    </h3>
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <input
                        placeholder="Label (e.g. Prod Deploy)"
                        value={idLabel}
                        onChange={(e) => setIdLabel(e.target.value)}
                        className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                      />
                      <input
                        placeholder="Username (e.g. ubuntu)"
                        value={idUser}
                        onChange={(e) => setIdUser(e.target.value)}
                        className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                      />
                      <input
                        placeholder="Private key path (optional)"
                        value={idKeyPath}
                        onChange={(e) => setIdKeyPath(e.target.value)}
                        className="col-span-2 rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono text-zinc-100"
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs">
                      <label className="flex items-center gap-1.5 text-zinc-300">
                        <input
                          type="checkbox"
                          checked={idAgentFwd}
                          onChange={(e) => setIdAgentFwd(e.target.checked)}
                          className="accent-amber-500"
                        />
                        Agent Forwarding
                      </label>
                      <button
                        type="button"
                        onClick={() => void addIdentity()}
                        className="rounded bg-amber-500 px-3 py-1 font-semibold text-zinc-950 hover:bg-amber-400"
                      >
                        Add Identity
                      </button>
                    </div>
                    <div className="space-y-2 pt-2">
                      {workspace.identities.length === 0 ? (
                        <p className="text-[11px] text-zinc-500">No saved identities yet.</p>
                      ) : (
                        workspace.identities.map((ident) => (
                          <div
                            key={ident.id}
                            className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-zinc-100">{ident.label}</div>
                              <div className="truncate font-mono text-[10px] text-zinc-400">
                                {ident.username || "default user"}
                                {ident.key_path ? ` · ${ident.key_path}` : ""}
                                {ident.agent_forwarding ? " · -A" : ""}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                void persistWorkspace({
                                  ...workspace,
                                  identities: workspace.identities.filter(
                                    (i) => i.id !== ident.id,
                                  ),
                                })
                              }
                              className="text-zinc-500 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/40 p-4">
                    <h3 className="text-xs font-semibold text-zinc-200">
                      Detected Local Keys (~/.ssh)
                    </h3>
                    {localKeys.length === 0 ? (
                      <p className="text-[11px] text-zinc-500">
                        No private keys detected in ~/.ssh/.
                      </p>
                    ) : (
                      localKeys.map((kp) => (
                        <div
                          key={kp}
                          className="flex items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-900 px-3 py-2 font-mono text-[11px] text-zinc-300"
                        >
                          <span className="truncate">{kp}</span>
                          <button
                            type="button"
                            onClick={() => setIdKeyPath(kp)}
                            className="shrink-0 rounded border border-zinc-700 bg-zinc-800 px-2 py-0.5 font-sans text-[10px] text-amber-300 hover:bg-zinc-700"
                          >
                            Use
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* Snippets Section */}
              {vaultSection === "snippets" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-2 rounded-lg border border-zinc-800 bg-zinc-950/40 p-4 sm:grid-cols-3 text-xs">
                    <input
                      placeholder="Snippet name (e.g. Disk Usage)"
                      value={snipLabel}
                      onChange={(e) => setSnipLabel(e.target.value)}
                      className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                    />
                    <input
                      placeholder="Command (e.g. df -h && free -h)"
                      value={snipCmd}
                      onChange={(e) => setSnipCmd(e.target.value)}
                      className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono text-zinc-100 sm:col-span-2"
                    />
                    <input
                      placeholder="Description (optional)"
                      value={snipDesc}
                      onChange={(e) => setSnipDesc(e.target.value)}
                      className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-100 sm:col-span-2"
                    />
                    <button
                      type="button"
                      onClick={() => void addSnippet()}
                      className="rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400"
                    >
                      Save Snippet
                    </button>
                  </div>

                  {workspace.snippets.length === 0 ? (
                    <p className="text-xs text-zinc-500">
                      No snippets saved yet. Snippets can run in any terminal tab or as a host
                      startup command.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                      {workspace.snippets.map((sn) => (
                        <div
                          key={sn.id}
                          className="flex items-start justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-semibold text-zinc-100">{sn.label}</div>
                            <pre className="mt-1 truncate font-mono text-[11px] text-amber-300">
                              {sn.command}
                            </pre>
                            {sn.description && (
                              <div className="mt-0.5 text-[10px] text-zinc-500">
                                {sn.description}
                              </div>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void copyText(sn.command, sn.id)}
                              className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
                              title="Copy command"
                            >
                              {copiedId === sn.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void persistWorkspace({
                                  ...workspace,
                                  snippets: workspace.snippets.filter((x) => x.id !== sn.id),
                                })
                              }
                              className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-400 hover:text-rose-400"
                              title="Delete snippet"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : activeTab === "sftp" ? (
          /* Embedded Dual-Pane SFTP Transfer Tab */
          <SftpTransferTab
            hosts={workspace.hosts}
            groups={workspace.groups}
            identities={workspace.identities}
            initialHostId={sftpHostId}
            onAddHost={() => openNewHostDrawer()}
          />
        ) : null}

        {/* Real Interactive PTY Session Tabs (kept mounted so switching tabs or minimizing preserves live shells) */}
        {sessions.map((session) => {
          const isTabActive = activeTab === session.id;
          const allExited = session.panes.every((p) => p.exited);
          const layoutClass =
            session.splitLayout === "horizontal"
              ? "flex-col"
              : session.splitLayout === "vertical"
                ? "flex-row"
                : "flex-col";
          return (
            <div
              key={session.id}
              className={
                isTabActive ? "flex min-h-0 flex-1 flex-col" : "hidden"
              }
            >
              {!isAndroid && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs">
                <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-300">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      session.kind === "local"
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {session.kind}
                  </span>
                  <span>
                    {session.kind === "ssh" && session.host
                      ? buildSshCommandString(
                          session.host,
                          resolveEffectiveHostConfig(
                            session.host,
                            workspace.groups,
                            workspace.identities,
                          ),
                        )
                      : "Interactive local shell"}
                  </span>
                  {session.panes.length > 1 && (
                    <span className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-300">
                      {session.panes.length} panes
                    </span>
                  )}
                  {allExited && (
                    <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                      closed
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setThemePickerTabId(session.id)}
                      className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                      title="Select Color Theme with live preview (saved per host)"
                    >
                      <Palette className="h-3 w-3 text-amber-400" />
                      <span className="hidden sm:inline">Theme</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => splitTab(session.id, "horizontal")}
                    className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-700"
                    title="Split horizontally (top / bottom)"
                  >
                    <Rows2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => splitTab(session.id, "vertical")}
                    className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-1 text-[11px] text-zinc-300 hover:bg-zinc-700"
                    title="Split vertically (side-by-side)"
                  >
                    <Columns2 className="h-3 w-3" />
                  </button>
                  {workspace.snippets.length > 0 && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => setShowSnippetPicker((v) => !v)}
                        className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                      >
                        <Code2 className="h-3 w-3 text-amber-400" />
                        Snippets
                      </button>
                      {showSnippetPicker && (
                        <div className="absolute right-0 top-7 z-30 w-60 rounded-md border border-zinc-700 bg-zinc-900 py-1 shadow-2xl">
                          {workspace.snippets.map((sn) => (
                            <button
                              key={sn.id}
                              type="button"
                              onClick={() => {
                                setShowSnippetPicker(false);
                                void ipc.ptyWrite(
                                  session.activePaneId,
                                  `${sn.command}\n`,
                                );
                              }}
                              className="flex w-full flex-col px-3 py-1.5 text-left hover:bg-zinc-800"
                            >
                              <span className="font-medium text-zinc-100">
                                {sn.label}
                              </span>
                              <span className="truncate font-mono text-[10px] text-zinc-400">
                                {sn.command}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {!isAndroid && session.kind === "ssh" && session.host && (
                    <button
                      type="button"
                      onClick={() => void openExternal(session.host!)}
                      className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 hover:bg-zinc-700"
                      title="Open interactive session in system terminal"
                    >
                      <ExternalLink className="h-3 w-3" />
                      External
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void ipc.ptyWrite(session.activePaneId, "clear\n")}
                    className="flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-700"
                    title="Send clear command"
                  >
                    <Trash2 className="h-3 w-3" />
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      setTabContextMenu({
                        x: Math.min(rect.left - 160, window.innerWidth - 220),
                        y: Math.min(rect.bottom + 4, window.innerHeight - 260),
                        tab: session,
                      });
                    }}
                    className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700"
                    title="Session actions"
                  >
                    <MoreVertical className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              )}

              <div className={`flex min-h-0 flex-1 gap-px overflow-hidden bg-zinc-800 ${layoutClass}`}>
                {session.panes.map((pane) => {
                  const isFocusedPane = session.activePaneId === pane.id;
                  return (
                    <div
                      key={pane.id}
                      onMouseDown={() =>
                        setSessions((prev) =>
                          prev.map((s) =>
                            s.id === session.id ? { ...s, activePaneId: pane.id } : s,
                          ),
                        )
                      }
                      className={`relative min-h-0 min-w-0 flex-1 overflow-hidden ${
                        session.panes.length > 1 && isFocusedPane
                          ? "ring-1 ring-inset ring-amber-500/60"
                          : ""
                      }`}
                    >
                      {session.panes.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            closeSplitPane(session.id, pane.id);
                          }}
                          className="absolute right-1.5 top-1.5 z-10 rounded bg-zinc-900/80 p-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-400"
                          title="Close split pane"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                      <PtyTerminalPane
                        sessionId={pane.id}
                        kind={session.kind}
                        isVisible={isActive && isTabActive}
                        themeId={
                          previewThemeMap[session.id] ??
                          session.colorTheme ??
                          workspace.default_terminal_theme
                        }
                        fontSize={isAndroid ? androidPrefs.fontSize : undefined}
                        fontFamily={isAndroid ? androidFontOption.cssFamily : undefined}
                        stickyModifiersRef={isAndroid ? stickyModifiersRef : undefined}
                        interceptDataRef={getSessionInterceptorRef(session.id)}
                        touchCursorMode={isAndroid ? touchCursorMode : false}
                        onRegisterFocus={(fn) => {
                          paneFocusMapRef.current[pane.id] = fn;
                        }}
                        onCursorPositionChange={
                          isAndroid
                            ? (metrics) => {
                                setCursorMetricsMap((prev) => {
                                  const cur = prev[pane.id];
                                  if (
                                    cur &&
                                    cur.cursorX === metrics.cursorX &&
                                    cur.cursorY === metrics.cursorY &&
                                    Math.abs(cur.cellWidth - metrics.cellWidth) < 0.5 &&
                                    Math.abs(cur.cellHeight - metrics.cellHeight) < 0.5 &&
                                    cur.containerWidth === metrics.containerWidth &&
                                    cur.containerHeight === metrics.containerHeight
                                  ) {
                                    return prev;
                                  }
                                  return { ...prev, [pane.id]: metrics };
                                });
                              }
                            : undefined
                        }
                        cwd={session.cwd}
                        sshOpts={session.sshOpts}
                        startupCommand={session.startupCommand}
                        onExit={(exitCode) => {
                          if (exitCode === 0) {
                            closeSplitPane(session.id, pane.id);
                          } else {
                            setSessions((prev) =>
                              prev.map((s) =>
                                s.id === session.id
                                  ? {
                                      ...s,
                                      panes: s.panes.map((p) =>
                                        p.id === pane.id ? { ...p, exited: true } : p,
                                      ),
                                    }
                                  : s,
                              ),
                            );
                          }
                        }}
                        onError={(msg) => pushToast("error", msg)}
                      />

                      {/* Mobile (Android & iOS) Cursor-Anchored Vertical Command Suggestion Popover */}
                      {isAndroid &&
                        pane.id === session.activePaneId &&
                        showSuggestions &&
                        (() => {
                          const currentBuf = inputBufferMap[session.id] ?? "";
                          if (
                            !currentBuf.trim() ||
                            popoverDismissedBufMap[session.id] === currentBuf
                          ) {
                            return null;
                          }
                          const suggestions = getTerminalSuggestions(
                            currentBuf,
                            commandUsage,
                            workspace.snippets,
                            5,
                          );
                          const metrics = cursorMetricsMap[pane.id];
                          if (suggestions.length === 0 || !metrics) return null;

                          const ROW_H = 44;
                          const popoverHeight = Math.min(suggestions.length, 5) * ROW_H + 2;
                          const popoverWidth = Math.min(
                            200,
                            Math.max(140, metrics.containerWidth - 16),
                          );
                          const pos = computeCursorPopoverPosition(
                            metrics,
                            currentBuf.length,
                            popoverWidth,
                            popoverHeight,
                          );

                          return (
                            <>
                              <div
                                className="absolute inset-0 z-20"
                                onPointerDown={() => {
                                  setPopoverDismissedBufMap((prev) => ({
                                    ...prev,
                                    [session.id]: currentBuf,
                                  }));
                                }}
                              />
                              <div
                                role="listbox"
                                aria-label="Command suggestions"
                                style={{
                                  left: `${pos.left}px`,
                                  top: `${pos.top}px`,
                                  width: `${popoverWidth}px`,
                                }}
                                onPointerDown={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                }}
                                className="absolute z-30 overflow-hidden rounded-xl border border-zinc-300 bg-zinc-100 text-zinc-950 shadow-2xl"
                              >
                                <div className="max-h-56 divide-y divide-zinc-300 overflow-y-auto">
                                  {suggestions.map((sug) => {
                                    const matchedPrefix = sug.text.slice(
                                      0,
                                      sug.text.length - sug.remainder.length,
                                    );
                                    return (
                                      <button
                                        key={`${sug.source}-${sug.text}`}
                                        type="button"
                                        role="option"
                                        onClick={() => handleApplySuggestion(session, sug)}
                                        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left font-mono text-sm active:bg-zinc-200"
                                      >
                                        <span className="truncate">
                                          <span className="font-semibold text-zinc-950">
                                            {matchedPrefix}
                                          </span>
                                          <span className="text-zinc-500">
                                            {sug.remainder}
                                          </span>
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </>
                          );
                        })()}
                    </div>
                  );
                })}
              </div>

              {/* Live Keyword & Most-Used Command Suggestion Bar (Desktop; Mobile uses cursor-anchored popover above) */}
              {!isAndroid && (() => {
                const currentBuf = inputBufferMap[session.id] ?? "";
                const suggestions = showSuggestions
                  ? getTerminalSuggestions(
                      currentBuf,
                      commandUsage,
                      workspace.snippets,
                      8,
                    )
                  : [];
                const canTabAccept = shouldTabAcceptSuggestion(
                  currentBuf,
                  suggestions[0],
                );
                return (
                  <div className="flex shrink-0 items-center gap-1.5 border-t border-zinc-800 bg-zinc-900/95 px-2 py-1 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setShowSuggestions((v) => !v)}
                      className={`flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition ${
                        showSuggestions
                          ? "border-amber-500/50 bg-amber-500/15 text-amber-300"
                          : "border-zinc-700 bg-zinc-800 text-zinc-400 hover:text-zinc-200"
                      }`}
                      title={
                        showSuggestions
                          ? "Hide command suggestions (disables Smart Tab)"
                          : "Show command suggestions"
                      }
                    >
                      <Sparkles className="h-3 w-3" />
                      <span className="hidden sm:inline">
                        {showSuggestions ? "Suggest" : "Suggest Off"}
                      </span>
                    </button>

                    {showSuggestions && (
                      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                        {suggestions.length === 0 ? (
                          <span className="truncate font-mono text-[10px] text-zinc-500">
                            No keyword match — Tab uses remote shell completion
                          </span>
                        ) : (
                          suggestions.map((sug, idx) => (
                            <button
                              key={`${sug.source}-${sug.text}`}
                              type="button"
                              onClick={() => handleApplySuggestion(session, sug)}
                              className={`flex shrink-0 items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] transition ${
                                idx === 0 && canTabAccept
                                  ? "border-amber-500/60 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
                                  : "border-zinc-700/80 bg-zinc-800/80 text-zinc-200 hover:bg-zinc-700"
                              }`}
                              title={
                                sug.label
                                  ? `Snippet: ${sug.label}`
                                  : sug.count
                                    ? `Used ${sug.count} time(s) — click or press Tab to append`
                                    : "Click or press Tab to append"
                              }
                            >
                              <span className="max-w-[220px] truncate">{sug.text}</span>
                              {sug.source === "frequent" && sug.count && (
                                <span className="rounded bg-zinc-900/80 px-1 text-[9px] text-amber-400">
                                  ×{sug.count}
                                </span>
                              )}
                              {sug.source === "snippet" && (
                                <span className="rounded bg-zinc-900/80 px-1 text-[9px] text-sky-400">
                                  snip
                                </span>
                              )}
                              {idx === 0 && canTabAccept && (
                                <span className="rounded bg-amber-500/30 px-1 text-[9px] font-semibold text-amber-300">
                                  Tab ⇥
                                </span>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {isAndroid && (
                <AndroidTerminalDock
                  sessions={sessions.map((s) => ({
                    id: s.id,
                    title: s.title,
                    osBadge: s.host ? detectOsBadge(s.host).label : "SH",
                    hasPassword: Boolean(s.sshOpts?.password),
                  }))}
                  activeSessionId={session.id}
                  onBackToVaults={() => setActiveTab("vaults")}
                  onSelectSession={(id) => setActiveTab(id)}
                  onCloseSession={(id) => closeSession(id)}
                  onNewSession={() => setActiveTab("vaults")}
                  onOpenSftp={() => {
                    if (session.host) setSftpHostId(session.host.id);
                    setActiveTab("sftp");
                  }}
                  onOpenThemePicker={() => setThemePickerTabId(session.id)}
                  activeThemeName={
                    getTerminalTheme(
                      previewThemeMap[session.id] ??
                        session.colorTheme ??
                        workspace.default_terminal_theme,
                    ).name
                  }
                  snippets={workspace.snippets}
                  hasHostPassword={Boolean(session.sshOpts?.password)}
                  onSendHostPassword={() => {
                    const pw = session.sshOpts?.password;
                    if (pw) {
                      void ipc.ptyWrite(session.activePaneId, `${pw}\n`);
                    }
                  }}
                  onSendData={(data) => {
                    const mods = stickyModifiersRef.current;
                    let payload =
                      mods.ctrl || mods.alt
                        ? applyStickyModifiers(data, mods.ctrl, mods.alt)
                        : data;
                    if (mods.ctrl || mods.alt) {
                      mods.onConsume?.();
                    }
                    payload = interceptSessionData(session.id, payload);
                    if (payload) {
                      void ipc.ptyWrite(session.activePaneId, payload);
                    }
                  }}
                  onRecordCommand={handleRecordAndroidCommand}
                  onFocusTerminal={() => {
                    paneFocusMapRef.current[session.activePaneId]?.();
                  }}
                  ctrlMode={ctrlMode}
                  altMode={altMode}
                  onTapModifier={handleTapAndroidModifier}
                  touchCursorMode={touchCursorMode}
                  onToggleTouchCursor={() => setTouchCursorMode((v) => !v)}
                  prefs={androidPrefs}
                  onUpdatePrefs={updateAndroidPrefs}
                />
              )}
            </div>
          );
        })}

        {/* New / Edit Host Slide-over Drawer */}
        {hostDrawerOpen && (
          <div
            className="absolute inset-x-0 bottom-0 top-[42px] z-40 flex justify-end bg-black/35"
            onMouseDown={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) setHostDrawerOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="flex h-full w-full max-w-sm flex-col border-l border-t border-zinc-700 bg-zinc-900 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-zinc-800 px-3 py-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-100">
                    {editingHostId ? "Edit Host" : "New Host"}
                  </h3>
                  <p className="text-[11px] text-zinc-400">Personal vault</p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setHostDrawerOpen(false);
                  }}
                  className="rounded border border-zinc-700 bg-zinc-800 p-1 text-zinc-300 hover:bg-zinc-700 hover:text-zinc-100"
                  title="Close host drawer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-xs">
              {/* Address */}
              <div className="space-y-1.5 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3">
                <label className="text-[11px] font-semibold text-zinc-300">Address</label>
                <input
                  autoFocus
                  placeholder="IP or Hostname"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono text-zinc-100 focus:border-amber-500 focus:outline-none"
                />
              </div>

              {/* General */}
              <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3">
                <div className="text-[11px] font-semibold text-zinc-300">General</div>
                <input
                  placeholder="Label"
                  value={formLabel}
                  onChange={(e) => setFormLabel(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                />
                <select
                  value={formGroupId}
                  onChange={(e) => setFormGroupId(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                >
                  <option value="">No Parent Group</option>
                  {workspace.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Tags (comma-separated, e.g. prod, ubuntu)"
                  value={formTags}
                  onChange={(e) => setFormTags(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                />
                <select
                  value={formOsIcon}
                  onChange={(e) => setFormOsIcon(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                >
                  {OS_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>
                      OS Icon: {o.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* SSH Port & Credentials */}
              <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3">
                <div className="flex items-center gap-2 text-[11px] font-semibold text-zinc-300">
                  <span>SSH on</span>
                  <input
                    type="number"
                    value={formPort}
                    onChange={(e) => setFormPort(e.target.value)}
                    className="w-16 rounded border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-center font-mono text-zinc-100"
                  />
                  <span>port</span>
                </div>

                <div className="pt-1 text-[11px] font-semibold text-zinc-300">Credentials</div>
                <input
                  placeholder="Username"
                  value={formUsername}
                  onChange={(e) => setFormUsername(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                />
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    placeholder="Password (optional, auto-fills on connect)"
                    value={formPassword}
                    onChange={(e) => setFormPassword(e.target.value)}
                    className="w-full rounded border border-zinc-700 bg-zinc-900 py-1.5 pr-8 pl-2.5 text-zinc-100"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                  >
                    {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  </button>
                </div>

                <select
                  value={formIdentityId}
                  onChange={(e) => setFormIdentityId(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                >
                  <option value="">No Keychain Identity</option>
                  {workspace.identities.map((id) => (
                    <option key={id.id} value={id.id}>
                      Identity: {id.label} ({id.username})
                    </option>
                  ))}
                </select>

                <input
                  placeholder="SSH key path (e.g. ~/.ssh/id_ed25519)"
                  value={formKeyPath}
                  onChange={(e) => setFormKeyPath(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono text-zinc-100"
                />
                {localKeys.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {localKeys.map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setFormKeyPath(k)}
                        className="rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 hover:text-amber-300"
                      >
                        {k.split(/[\\/]/).pop()}
                      </button>
                    ))}
                  </div>
                )}

                <label className="flex items-center justify-between pt-1 text-zinc-300">
                  <span>Agent Forwarding (-A)</span>
                  <input
                    type="checkbox"
                    checked={formAgentFwd}
                    onChange={(e) => setFormAgentFwd(e.target.checked)}
                    className="accent-amber-500"
                  />
                </label>

                <input
                  placeholder="Jump Host / Bastion (-J, optional)"
                  value={formJumpHost}
                  onChange={(e) => setFormJumpHost(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 font-mono text-zinc-100"
                />

                <select
                  value={formStartupSnippetId}
                  onChange={(e) => setFormStartupSnippetId(e.target.value)}
                  className="w-full rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-100"
                >
                  <option value="">No Startup Snippet</option>
                  {workspace.snippets.map((sn) => (
                    <option key={sn.id} value={sn.id}>
                      Startup: {sn.label}
                    </option>
                  ))}
                </select>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setShowDrawerThemes(true)}
                    className="flex w-full items-center justify-between rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1.5 text-zinc-200 hover:bg-zinc-800"
                  >
                    <span className="flex items-center gap-2">
                      <Palette className="h-3.5 w-3.5 text-amber-400" />
                      Color Theme
                    </span>
                    <span className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                      <span
                        style={{
                          backgroundColor: getTerminalTheme(
                            formColorTheme || workspace.default_terminal_theme,
                          ).preview.accent,
                        }}
                        className="h-2.5 w-2.5 rounded-full border border-zinc-600"
                      />
                      {formColorTheme
                        ? getTerminalTheme(formColorTheme).name
                        : "Default"}
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 border-t border-zinc-800 p-3">
              <button
                type="button"
                onClick={() => void saveHost(false)}
                className="flex-1 rounded-md border border-zinc-700 bg-zinc-800 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => void saveHost(true)}
                className="flex-1 rounded-md bg-amber-500 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
              >
                Connect
              </button>
            </div>
            </div>
          </div>
        )}

        {/* Live Color Theme Picker Modal (for active session tab) */}
        {themePickerTabId && (() => {
          const targetSession = sessions.find((s) => s.id === themePickerTabId);
          if (!targetSession) return null;
          return (
            <TerminalThemePickerModal
              title={
                targetSession.kind === "ssh"
                  ? `Saved per host for "${targetSession.title}"`
                  : "Saved as default theme for Local Terminal"
              }
              initialThemeId={
                targetSession.colorTheme ?? workspace.default_terminal_theme
              }
              onPreview={(tid) =>
                setPreviewThemeMap((prev) => ({ ...prev, [targetSession.id]: tid }))
              }
              onApply={(tid) => {
                setPreviewThemeMap((prev) => {
                  const next = { ...prev };
                  delete next[targetSession.id];
                  return next;
                });
                void applySessionTheme(targetSession, tid);
              }}
              onClose={() => {
                setPreviewThemeMap((prev) => {
                  const next = { ...prev };
                  delete next[targetSession.id];
                  return next;
                });
                setThemePickerTabId(null);
              }}
            />
          );
        })()}

        {/* Live Color Theme Picker Modal (for Host Drawer) */}
        {showDrawerThemes && (
          <TerminalThemePickerModal
            title={`Host theme for "${formLabel.trim() || formAddress.trim() || "New Host"}"`}
            initialThemeId={formColorTheme || workspace.default_terminal_theme}
            onApply={(tid) => {
              setFormColorTheme(tid);
              setShowDrawerThemes(false);
            }}
            onClose={() => setShowDrawerThemes(false)}
          />
        )}

        {/* Session Tab Right-Click Context Menu */}
        {tabContextMenu && (
          <div
            style={{ left: tabContextMenu.x, top: tabContextMenu.y }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-[60] w-56 rounded-md border border-zinc-700 bg-zinc-900 py-1 text-xs text-zinc-200 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => {
                duplicateTab(tabContextMenu.tab);
                setTabContextMenu(null);
              }}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left hover:bg-zinc-800"
            >
              <CopyPlus className="h-3.5 w-3.5 text-zinc-400" />
              Duplicate
            </button>
            <button
              type="button"
              onClick={() => {
                duplicateTabInNewWindow(tabContextMenu.tab);
                setTabContextMenu(null);
              }}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left hover:bg-zinc-800"
            >
              <ExternalLink className="h-3.5 w-3.5 text-zinc-400" />
              Duplicate in a new window
            </button>
            <button
              type="button"
              onClick={() => {
                startRenameTab(tabContextMenu.tab);
                setTabContextMenu(null);
              }}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left hover:bg-zinc-800"
            >
              <Edit3 className="h-3.5 w-3.5 text-zinc-400" />
              Rename
            </button>
            <button
              type="button"
              onClick={() => {
                splitTab(tabContextMenu.tab.id, "horizontal");
                setTabContextMenu(null);
              }}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left hover:bg-zinc-800"
            >
              <Rows2 className="h-3.5 w-3.5 text-zinc-400" />
              Split horizontally
            </button>
            <button
              type="button"
              onClick={() => {
                splitTab(tabContextMenu.tab.id, "vertical");
                setTabContextMenu(null);
              }}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left hover:bg-zinc-800"
            >
              <Columns2 className="h-3.5 w-3.5 text-zinc-400" />
              Split vertically
            </button>
            <div className="my-1 border-t border-zinc-800" />
            <button
              type="button"
              onClick={() => {
                closeSession(tabContextMenu.tab.id);
                setTabContextMenu(null);
              }}
              className="flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-500/10"
            >
              <X className="h-3.5 w-3.5" />
              Close
            </button>
          </div>
        )}

        {/* Host Context Menu */}
        {contextMenu && (
          <div
            style={{ left: contextMenu.x, top: contextMenu.y }}
            onClick={(e) => e.stopPropagation()}
            className="fixed z-[60] w-52 rounded-md border border-zinc-700 bg-zinc-900 py-1 text-xs text-zinc-200 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => {
                openSshSession(contextMenu.host);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800"
            >
              <Terminal className="h-3.5 w-3.5 text-emerald-400" />
              Quick Connect
            </button>
            {!isAndroid && (
              <button
                type="button"
                onClick={() => {
                  void openExternal(contextMenu.host);
                  setContextMenu(null);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800"
              >
                <ExternalLink className="h-3.5 w-3.5 text-sky-400" />
                Open in External Terminal
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setSftpHostId(contextMenu.host.id);
                setActiveTab("sftp");
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800"
            >
              <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
              Open SFTP Tab
            </button>
            <div className="my-1 border-t border-zinc-800" />
            <button
              type="button"
              onClick={() => {
                openNewHostDrawer(contextMenu.host);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800"
            >
              <Edit3 className="h-3.5 w-3.5 text-zinc-400" />
              Edit Host Details
            </button>
            <button
              type="button"
              onClick={() => {
                const copy = duplicateSshHost(contextMenu.host);
                void persistWorkspace({
                  ...workspace,
                  hosts: [copy, ...workspace.hosts],
                });
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800"
            >
              <Copy className="h-3.5 w-3.5 text-zinc-400" />
              Duplicate
            </button>
            {workspace.groups.length > 0 && (
              <div className="border-y border-zinc-800 py-1">
                <div className="px-3 py-0.5 text-[10px] font-semibold uppercase text-zinc-500">
                  Move to Group
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void moveHostToGroup(contextMenu.host, null);
                    setContextMenu(null);
                  }}
                  className="flex w-full px-3 py-1 text-left text-[11px] hover:bg-zinc-800"
                >
                  (No Group)
                </button>
                {workspace.groups.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      void moveHostToGroup(contextMenu.host, g.id);
                      setContextMenu(null);
                    }}
                    className="flex w-full px-3 py-1 text-left text-[11px] hover:bg-zinc-800"
                  >
                    {g.name}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                const eff = resolveEffectiveHostConfig(
                  contextMenu.host,
                  workspace.groups,
                  workspace.identities,
                );
                void copyText(buildSshCommandString(contextMenu.host, eff), "ctx-copy");
                pushToast("info", "Copied SSH command to clipboard.");
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800"
            >
              <Copy className="h-3.5 w-3.5 text-zinc-400" />
              Copy SSH Command
            </button>
            <div className="my-1 border-t border-zinc-800" />
            <button
              type="button"
              onClick={() => {
                void removeHost(contextMenu.host);
                setContextMenu(null);
              }}
              className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Remove
            </button>
          </div>
        )}

        {showCloudSyncModal && (
          <SshCloudSyncModal
            workspace={workspace}
            onApplyWorkspace={persistWorkspace}
            cloud={cloudSync}
            pushToast={pushToast}
            onClose={() => setShowCloudSyncModal(false)}
          />
        )}
    </div>
  );
};
