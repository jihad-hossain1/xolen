import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileKey2,
  Fingerprint,
  FolderOpen,
  KeyRound,
  LayoutGrid,
  List,
  Lock,
  MoreHorizontal,
  PanelRightClose,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { ipc } from "../../lib/ipc";
import {
  buildAuthorizedKeysAppendCommand,
  buildSshCopyIdCommand,
  classifyImportedKeyFile,
  countHostsUsingIdentity,
  filterKeychainIdentities,
  formatCertValidityTimestamp,
  formatKeyTypeSubtitle,
  suggestKeyLabel,
} from "../../lib/sshKeychain";
import { makeId, resolveEffectiveHostConfig } from "../../lib/sshWorkspace";
import { FolderPickerDialog } from "../dialogs/FolderPickerDialog";
import { KeyGenerateModal, type GeneratedKeyResult } from "./KeyGenerateModal";
import type {
  SshHost,
  SshIdentity,
  SshKeyInspection,
  SshKeyKind,
  SshWorkspaceData,
} from "../../types/vfs";

interface KeychainTabProps {
  workspace: SshWorkspaceData;
  localKeys: string[];
  homeDir: string;
  isMobile: boolean;
  onPersistWorkspace: (next: SshWorkspaceData) => Promise<void>;
  onToast: (kind: "info" | "success" | "error", text: string) => void;
}

interface DraftState {
  id: string | null; // null = unsaved new item
  kind: SshKeyKind;
  label: string;
  username: string;
  password: string;
  privateKey: string;
  publicKey: string;
  certificate: string;
  passphrase: string;
  agentForwarding: boolean;
  existingKeyPath: string | null;
  existingCertPath: string | null;
  isManaged: boolean;
}

const EMPTY_DRAFT = (kind: SshKeyKind = "key"): DraftState => ({
  id: null,
  kind,
  label: "",
  username: "",
  password: "",
  privateKey: "",
  publicKey: "",
  certificate: "",
  passphrase: "",
  agentForwarding: false,
  existingKeyPath: null,
  existingCertPath: null,
  isManaged: false,
});

function draftFromIdentity(ident: SshIdentity): DraftState {
  return {
    id: ident.id,
    kind: ident.kind ?? "key",
    label: ident.label,
    username: ident.username ?? "",
    password: ident.password ?? "",
    privateKey: "",
    publicKey: ident.public_key ?? "",
    certificate: "",
    passphrase: ident.passphrase ?? "",
    agentForwarding: Boolean(ident.agent_forwarding),
    existingKeyPath: ident.key_path ?? null,
    existingCertPath: ident.certificate_path ?? null,
    isManaged: Boolean(ident.is_managed),
  };
}

function kindIcon(kind?: SshKeyKind) {
  if (kind === "certificate") return ShieldCheck;
  if (kind === "fido2") return Fingerprint;
  if (kind === "password") return Lock;
  return KeyRound;
}

export const KeychainTab: React.FC<KeychainTabProps> = ({
  workspace,
  localKeys,
  homeDir,
  isMobile,
  onPersistWorkspace,
  onToast,
}) => {
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [showSearch, setShowSearch] = useState(false);
  const [query, setQuery] = useState("");
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [localKeysExpanded, setLocalKeysExpanded] = useState(true);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [draft, setDraft] = useState<DraftState>(() => EMPTY_DRAFT("key"));
  const [inspection, setInspection] = useState<SshKeyInspection | null>(null);
  const [loadingBundle, setLoadingBundle] = useState(false);
  const [saving, setSaving] = useState(false);

  const [revealPrivate, setRevealPrivate] = useState(true);
  const [revealPassphrase, setRevealPassphrase] = useState(false);
  const [revealPassword, setRevealPassword] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const [genModalAlg, setGenModalAlg] = useState<"ed25519" | "ed25519-sk" | null>(null);
  const [showExportPicker, setShowExportPicker] = useState(false);
  const [showDeployModal, setShowDeployModal] = useState(false);
  const [deployHostId, setDeployHostId] = useState<string>("");
  const [deploying, setDeploying] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const newMenuRef = useRef<HTMLDivElement>(null);
  const overflowRef = useRef<HTMLDivElement>(null);
  const inspectSeqRef = useRef(0);

  // Close menus on outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (newMenuRef.current && !newMenuRef.current.contains(target)) {
        setNewMenuOpen(false);
      }
      if (overflowRef.current && !overflowRef.current.contains(target)) {
        setOverflowOpen(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, []);

  // Debounced live key inspection via Rust core (russh::keys)
  useEffect(() => {
    if (!drawerOpen || draft.kind === "password") {
      setInspection(null);
      return;
    }
    const hasAny =
      draft.privateKey.trim() || draft.publicKey.trim() || draft.certificate.trim();
    if (!hasAny) {
      setInspection(null);
      return;
    }
    const seq = ++inspectSeqRef.current;
    const timer = window.setTimeout(() => {
      ipc
        .sshKeyInspect(
          draft.privateKey.trim() || null,
          draft.passphrase || null,
          draft.publicKey.trim() || null,
          draft.certificate.trim() || null,
        )
        .then((res) => {
          if (inspectSeqRef.current !== seq) return;
          setInspection(res);
          // Auto-fill derived public key when unlocked private key has one
          if (res.public_key && !draft.publicKey.trim() && draft.privateKey.trim()) {
            setDraft((prev) =>
              prev.publicKey.trim() ? prev : { ...prev, publicKey: res.public_key ?? "" },
            );
          }
        })
        .catch(() => {
          if (inspectSeqRef.current === seq) setInspection(null);
        });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [
    drawerOpen,
    draft.kind,
    draft.privateKey,
    draft.passphrase,
    draft.publicKey,
    draft.certificate,
  ]);

  const filteredIdentities = useMemo(
    () => filterKeychainIdentities(workspace.identities, query),
    [workspace.identities, query],
  );

  const selectedIdentity = useMemo(
    () => (selectedId ? workspace.identities.find((i) => i.id === selectedId) ?? null : null),
    [selectedId, workspace.identities],
  );

  const openNewDraft = (kind: SshKeyKind = "key") => {
    setSelectedId("__new__");
    setDraft(EMPTY_DRAFT(kind));
    setInspection(null);
    setRevealPrivate(true);
    setDrawerOpen(true);
    setNewMenuOpen(false);
    setOverflowOpen(false);
  };

  const openExisting = async (ident: SshIdentity) => {
    setSelectedId(ident.id);
    setDraft(draftFromIdentity(ident));
    setInspection(null);
    setRevealPrivate(false);
    setDrawerOpen(true);
    setOverflowOpen(false);

    if ((ident.kind ?? "key") !== "password" && ident.key_path) {
      setLoadingBundle(true);
      try {
        const bundle = await ipc.sshKeyReadBundle(
          ident.key_path,
          ident.certificate_path ?? null,
        );
        setDraft((prev) => {
          if (prev.id !== ident.id) return prev;
          return {
            ...prev,
            privateKey: bundle.private_key ?? "",
            publicKey: bundle.public_key ?? prev.publicKey,
            certificate: bundle.certificate ?? "",
          };
        });
        setInspection(bundle.inspection);
      } catch {
        // Key file may be missing on this machine; keep metadata editable
      } finally {
        setLoadingBundle(false);
      }
    }
  };

  const importFromLocalPath = async (keyPath: string) => {
    setNewMenuOpen(false);
    setSelectedId("__new__");
    setDrawerOpen(true);
    setRevealPrivate(false);
    setLoadingBundle(true);
    try {
      const bundle = await ipc.sshKeyReadBundle(keyPath, null);
      setDraft({
        ...EMPTY_DRAFT(bundle.inspection.is_fido2 ? "fido2" : "key"),
        label: bundle.suggested_label || suggestKeyLabel(keyPath),
        privateKey: bundle.private_key ?? "",
        publicKey: bundle.public_key ?? bundle.inspection.public_key ?? "",
        certificate: bundle.certificate ?? "",
        existingKeyPath: keyPath,
        isManaged: false,
      });
      setInspection(bundle.inspection);
      onToast("info", `Loaded ${suggestKeyLabel(keyPath)} — review and click Save.`);
    } catch (err) {
      onToast("error", `Failed to read key file: ${String(err)}`);
    } finally {
      setLoadingBundle(false);
    }
  };

  const ingestFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0) return;
    const patch: Partial<DraftState> = {};
    let suggestedLabel = "";

    for (const file of arr) {
      try {
        const text = await file.text();
        const role = classifyImportedKeyFile(file.name);
        if (role === "certificate") {
          patch.certificate = text.trim();
        } else if (role === "public") {
          patch.publicKey = text.trim();
        } else {
          patch.privateKey = text;
          if (!suggestedLabel) suggestedLabel = suggestKeyLabel(file.name);
        }
      } catch (err) {
        onToast("error", `Could not read ${file.name}: ${String(err)}`);
      }
    }

    if (Object.keys(patch).length > 0) {
      if (!drawerOpen) {
        setSelectedId("__new__");
        setDrawerOpen(true);
      }
      setDraft((prev) => ({
        ...prev,
        ...patch,
        label: prev.label.trim() ? prev.label : suggestedLabel,
        // Importing new key content turns it into a managed copy on Save
        ...(patch.privateKey ? { existingKeyPath: null, isManaged: true } : {}),
      }));
      onToast(
        "success",
        arr.length === 1 ? `Imported ${arr[0].name}` : `Imported ${arr.length} key files`,
      );
    }
  };

  const handleGenerated = async (result: GeneratedKeyResult) => {
    setGenModalAlg(null);
    const { label, passphrase, keypair, saveToSshDir } = result;
    const kind: SshKeyKind = keypair.is_fido2 ? "fido2" : "key";

    setSelectedId("__new__");
    setDrawerOpen(true);
    setRevealPrivate(false);
    setDraft({
      ...EMPTY_DRAFT(kind),
      label,
      passphrase,
      privateKey: keypair.private_key,
      publicKey: keypair.public_key,
      isManaged: true,
    });

    if (saveToSshDir && homeDir) {
      try {
        const slug = label
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, "_")
          .replace(/^_+|_+$/g, "") || "xolen_key";
        await ipc.sshKeyExport(
          `${homeDir}/.ssh`,
          `id_${slug}`,
          keypair.private_key,
          keypair.public_key,
          null,
        );
        onToast("success", `Generated ${keypair.key_type} key and saved copy to ~/.ssh/id_${slug}`);
      } catch (err) {
        onToast("error", `Generated key, but failed to copy to ~/.ssh/: ${String(err)}`);
      }
    } else {
      onToast("success", `Generated ${keypair.key_type} key pair — click Save to add to Keychain.`);
    }
  };

  const handleSave = async () => {
    const label = draft.label.trim();
    if (!label) {
      onToast("error", "Please enter a label for this key.");
      return;
    }

    if (draft.kind === "key" || draft.kind === "fido2") {
      if (!draft.privateKey.trim() && !draft.existingKeyPath) {
        onToast("error", "Paste or import a private key before saving.");
        return;
      }
    } else if (draft.kind === "certificate") {
      if (!draft.certificate.trim() && !draft.existingCertPath) {
        onToast("error", "Paste or import an SSH certificate before saving.");
        return;
      }
    } else if (draft.kind === "password") {
      if (!draft.username.trim() && !draft.password) {
        onToast("error", "Enter a username or password for this identity.");
        return;
      }
    }

    setSaving(true);
    try {
      const id = draft.id ?? makeId("id");
      let keyPath = draft.existingKeyPath;
      let certPath = draft.existingCertPath;
      let isManaged = draft.isManaged;

      if (draft.kind !== "password") {
        const shouldWriteManaged =
          isManaged ||
          !keyPath ||
          Boolean(draft.privateKey.trim() && !draft.existingKeyPath) ||
          Boolean(draft.certificate.trim() && !draft.existingCertPath);

        if (shouldWriteManaged && (draft.privateKey.trim() || draft.publicKey.trim() || draft.certificate.trim())) {
          const paths = await ipc.sshKeySaveManaged(
            id,
            draft.privateKey.trim() || null,
            draft.publicKey.trim() || null,
            draft.certificate.trim() || null,
          );
          if (draft.privateKey.trim()) keyPath = paths.key_path;
          if (draft.certificate.trim()) certPath = paths.certificate_path ?? null;
          isManaged = true;
        }
      }

      const finalInspection =
        draft.kind !== "password"
          ? await ipc.sshKeyInspect(
              draft.privateKey.trim() || null,
              draft.passphrase || null,
              draft.publicKey.trim() || null,
              draft.certificate.trim() || null,
            )
          : null;

      const updated: SshIdentity = {
        id,
        label,
        username: draft.username.trim(),
        password: draft.kind === "password" ? draft.password || null : null,
        key_path: draft.kind === "password" ? null : keyPath,
        certificate_path: draft.kind === "password" ? null : certPath,
        agent_forwarding: draft.agentForwarding,
        kind: draft.kind,
        key_type:
          draft.kind === "password"
            ? "Password"
            : (finalInspection?.key_type ?? selectedIdentity?.key_type ?? null),
        fingerprint:
          draft.kind === "password"
            ? null
            : (finalInspection?.fingerprint ?? selectedIdentity?.fingerprint ?? null),
        public_key:
          draft.kind === "password"
            ? null
            : (finalInspection?.public_key ?? (draft.publicKey.trim() || null)),
        passphrase: draft.kind === "password" ? null : draft.passphrase || null,
        is_encrypted: Boolean(finalInspection?.is_encrypted ?? selectedIdentity?.is_encrypted),
        is_managed: draft.kind === "password" ? false : isManaged,
      };

      const exists = workspace.identities.some((i) => i.id === id);
      const nextIdentities = exists
        ? workspace.identities.map((i) => (i.id === id ? updated : i))
        : [...workspace.identities, updated];

      await onPersistWorkspace({ ...workspace, identities: nextIdentities });
      setSelectedId(id);
      setDraft((prev) => ({
        ...prev,
        id,
        existingKeyPath: updated.key_path ?? null,
        existingCertPath: updated.certificate_path ?? null,
        isManaged: Boolean(updated.is_managed),
        publicKey: updated.public_key ?? prev.publicKey,
      }));
      if (finalInspection) setInspection(finalInspection);
      onToast("success", exists ? `Updated "${label}"` : `Added "${label}" to Keychain`);
    } catch (err) {
      onToast("error", `Failed to save key: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (ident: SshIdentity) => {
    setOverflowOpen(false);
    const inUse = countHostsUsingIdentity(ident.id, workspace.hosts, workspace.groups);
    if (ident.is_managed) {
      try {
        await ipc.sshKeyDeleteManaged(ident.id);
      } catch {
        // Proceed with removing metadata even if file was already gone
      }
    }
    await onPersistWorkspace({
      ...workspace,
      identities: workspace.identities.filter((i) => i.id !== ident.id),
      hosts: workspace.hosts.map((h) =>
        h.identity_id === ident.id ? { ...h, identity_id: null } : h,
      ),
      groups: workspace.groups.map((g) =>
        g.default_identity_id === ident.id ? { ...g, default_identity_id: null } : g,
      ),
    });
    if (selectedId === ident.id) {
      setSelectedId(null);
      setDrawerOpen(false);
    }
    onToast(
      "info",
      inUse > 0
        ? `Removed "${ident.label}" (unlinked from ${inUse} host${inUse === 1 ? "" : "s"}).`
        : `Removed "${ident.label}" from Keychain.`,
    );
  };

  const handleDuplicate = async (ident: SshIdentity) => {
    setOverflowOpen(false);
    const newId = makeId("id");
    let keyPath = ident.key_path ?? null;
    let certPath = ident.certificate_path ?? null;
    if (ident.is_managed && ident.key_path) {
      try {
        const bundle = await ipc.sshKeyReadBundle(ident.key_path, ident.certificate_path ?? null);
        const paths = await ipc.sshKeySaveManaged(
          newId,
          bundle.private_key ?? null,
          bundle.public_key ?? null,
          bundle.certificate ?? null,
        );
        keyPath = paths.key_path;
        certPath = paths.certificate_path ?? null;
      } catch {
        // Fall back to metadata copy
      }
    }
    const copy: SshIdentity = {
      ...ident,
      id: newId,
      label: `${ident.label} (Copy)`,
      key_path: keyPath,
      certificate_path: certPath,
    };
    await onPersistWorkspace({
      ...workspace,
      identities: [...workspace.identities, copy],
    });
    void openExisting(copy);
    onToast("success", `Duplicated "${ident.label}"`);
  };

  const copyText = async (text: string, fieldKey: string, label: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(fieldKey);
      window.setTimeout(() => setCopiedField(null), 1500);
      onToast("success", `Copied ${label}`);
    } catch {
      onToast("error", "Clipboard write failed");
    }
  };

  const handleExportToDir = async (destDir: string) => {
    setShowExportPicker(false);
    const slug =
      draft.label
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "") || "xolen_key";
    try {
      const paths = await ipc.sshKeyExport(
        destDir,
        slug,
        draft.privateKey.trim() || null,
        draft.publicKey.trim() || null,
        draft.certificate.trim() || null,
      );
      onToast("success", `Exported key to ${paths.key_path}`);
    } catch (err) {
      onToast("error", `Export failed: ${String(err)}`);
    }
  };

  const handleDeployToHost = async (host: SshHost) => {
    const pubKey = draft.publicKey.trim() || inspection?.public_key?.trim() || "";
    if (!pubKey) {
      onToast("error", "No public key available to deploy.");
      return;
    }
    setDeploying(true);
    try {
      const eff = resolveEffectiveHostConfig(host, workspace.groups, workspace.identities);
      const command = buildAuthorizedKeysAppendCommand(pubKey);
      const res = await ipc.sshExecHost({
        host: host.address,
        port: eff.port,
        username: eff.username,
        password: eff.password,
        key_path: eff.keyPath,
        key_passphrase: eff.keyPassphrase,
        certificate_path: eff.certificatePath,
        agent_forwarding: eff.agentForwarding,
        jump_host: eff.jumpHost,
        command,
      });
      if (res.exit_code === 0) {
        onToast("success", `Deployed public key to ${host.label}`);
        setShowDeployModal(false);
      } else {
        onToast("error", res.stderr.trim() || `SSH exited with code ${res.exit_code}`);
      }
    } catch (err) {
      onToast("error", `Deploy failed: ${String(err)}`);
    } finally {
      setDeploying(false);
    }
  };

  const draftSubtitle = formatKeyTypeSubtitle({
    kind: draft.kind,
    key_type: inspection?.key_type ?? selectedIdentity?.key_type ?? null,
  });

  return (
    <div className="relative flex h-full min-h-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950/30">
      {/* Main Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Toolbar matching Termius-style Keychain */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/60 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Split "+ New key ▾" button */}
            <div ref={newMenuRef} className="relative flex items-center">
              <button
                type="button"
                onClick={() => openNewDraft("key")}
                className="flex items-center gap-1.5 rounded-l-md border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/25"
              >
                <Plus className="h-3.5 w-3.5" />
                New key
              </button>
              <button
                type="button"
                onClick={() => setNewMenuOpen((v) => !v)}
                className="rounded-r-md border border-l-0 border-amber-500/40 bg-amber-500/15 px-1.5 py-1.5 text-amber-300 hover:bg-amber-500/25"
                title="More key options"
              >
                <ChevronDown className="h-3.5 w-3.5" />
              </button>

              {newMenuOpen && (
                <div className="absolute top-full left-0 z-30 mt-1 w-52 overflow-hidden rounded-md border border-zinc-700 bg-zinc-900 py-1 text-xs text-zinc-200 shadow-2xl">
                  <button
                    type="button"
                    onClick={() => openNewDraft("key")}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-amber-400" />
                    Paste / Import Key
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewMenuOpen(false);
                      setGenModalAlg("ed25519");
                    }}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                    Generate Key Pair…
                  </button>
                  <button
                    type="button"
                    onClick={() => openNewDraft("password")}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800"
                  >
                    <Lock className="h-3.5 w-3.5 text-zinc-400" />
                    Password Identity
                  </button>
                  {localKeys.length > 0 && (
                    <>
                      <div className="my-1 border-t border-zinc-800" />
                      <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                        Import from ~/.ssh
                      </div>
                      {localKeys.slice(0, 6).map((kp) => (
                        <button
                          key={kp}
                          type="button"
                          onClick={() => void importFromLocalPath(kp)}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left font-mono text-[11px] hover:bg-zinc-800"
                        >
                          <FileKey2 className="h-3 w-3 shrink-0 text-zinc-400" />
                          <span className="truncate">{kp.split(/[\\/]/).pop()}</span>
                        </button>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => openNewDraft("certificate")}
              className="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800/80 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-zinc-400" />
              Certificate
            </button>

            <button
              type="button"
              onClick={() => {
                if (isMobile) {
                  onToast("info", "FIDO2 hardware keys require desktop OpenSSH.");
                } else {
                  openNewDraft("fido2");
                }
              }}
              className="flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800/80 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
            >
              <Fingerprint className="h-3.5 w-3.5 text-zinc-400" />
              FIDO2
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {showSearch ? (
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                <input
                  autoFocus
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search keys..."
                  className="w-44 rounded-md border border-zinc-700 bg-zinc-950 py-1 pr-6 pl-7 text-xs text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setShowSearch(false);
                  }}
                  className="absolute top-1/2 right-1.5 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowSearch(true)}
                className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                title="Search keychain"
              >
                <Search className="h-4 w-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setViewMode((m) => (m === "grid" ? "list" : "grid"))}
              className="rounded-md p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              title={viewMode === "grid" ? "Switch to list view" : "Switch to grid view"}
            >
              {viewMode === "grid" ? (
                <LayoutGrid className="h-4 w-4" />
              ) : (
                <List className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        {/* Keys Area */}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
          <section className="space-y-2.5">
            <h3 className="text-xs font-semibold text-zinc-200">Keys</h3>

            <div
              className={
                viewMode === "grid"
                  ? "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
                  : "flex flex-col gap-2"
              }
            >
              {/* Unsaved draft card matching Termius "Add a label... / Type unknown" */}
              {drawerOpen && selectedId === "__new__" && (
                <button
                  type="button"
                  onClick={() => setDrawerOpen(true)}
                  className="flex items-center gap-3 rounded-lg border border-amber-500 bg-zinc-900 px-3.5 py-3 text-left ring-1 ring-amber-500/40"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                    {React.createElement(kindIcon(draft.kind), { className: "h-5 w-5" })}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-zinc-100">
                      {draft.label.trim() || "Add a label..."}
                    </div>
                    <div className="truncate text-[11px] text-zinc-400">{draftSubtitle}</div>
                  </div>
                </button>
              )}

              {filteredIdentities.map((ident) => {
                const Icon = kindIcon(ident.kind);
                const isSelected = selectedId === ident.id;
                const usageCount = countHostsUsingIdentity(
                  ident.id,
                  workspace.hosts,
                  workspace.groups,
                );
                return (
                  <button
                    key={ident.id}
                    type="button"
                    onClick={() => void openExisting(ident)}
                    className={`flex items-center gap-3 rounded-lg border px-3.5 py-3 text-left transition-colors ${
                      isSelected
                        ? "border-amber-500 bg-zinc-900 ring-1 ring-amber-500/40"
                        : "border-zinc-800 bg-zinc-900/70 hover:border-zinc-700 hover:bg-zinc-900"
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                        ident.kind === "certificate"
                          ? "bg-emerald-500/15 text-emerald-400"
                          : ident.kind === "fido2"
                            ? "bg-sky-500/15 text-sky-400"
                            : ident.kind === "password"
                              ? "bg-zinc-700/50 text-zinc-300"
                              : "bg-amber-500/15 text-amber-400"
                      }`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-zinc-100">
                          {ident.label}
                        </span>
                        {ident.is_encrypted && (
                          <Lock
                            className="h-3 w-3 shrink-0 text-amber-400/80"
                            aria-label="Encrypted key"
                          />
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-400">
                        <span>{formatKeyTypeSubtitle(ident)}</span>
                        {ident.username && (
                          <span className="truncate font-mono text-[10px] text-zinc-500">
                            {ident.username}
                          </span>
                        )}
                      </div>
                    </div>
                    {usageCount > 0 && (
                      <span className="shrink-0 rounded-full border border-zinc-700 bg-zinc-800 px-2 py-0.5 text-[10px] text-zinc-300">
                        {usageCount} host{usageCount === 1 ? "" : "s"}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {filteredIdentities.length === 0 && !(drawerOpen && selectedId === "__new__") && (
              <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-800 bg-zinc-900/30 px-4 py-10 text-center">
                <KeyRound className="mb-2 h-8 w-8 text-zinc-600" />
                <p className="text-xs font-medium text-zinc-300">
                  {query.trim() ? "No matching keys found" : "Your keychain is empty"}
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">
                  Add an SSH key, generate a new key pair, or import from ~/.ssh.
                </p>
                {!query.trim() && (
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openNewDraft("key")}
                      className="rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
                    >
                      + New key
                    </button>
                    <button
                      type="button"
                      onClick={() => setGenModalAlg("ed25519")}
                      className="rounded-md border border-zinc-700 bg-zinc-800 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-700"
                    >
                      Generate Key Pair
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Collapsible Detected Local Keys (~/.ssh) */}
          {localKeys.length > 0 && (
            <section className="space-y-2 border-t border-zinc-800/80 pt-4">
              <button
                type="button"
                onClick={() => setLocalKeysExpanded((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300 hover:text-zinc-100"
              >
                {localKeysExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5 text-zinc-500" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 text-zinc-500" />
                )}
                Detected Local Keys (~/.ssh)
                <span className="ml-1 rounded-full bg-zinc-800 px-1.5 py-0.5 text-[10px] font-normal text-zinc-400">
                  {localKeys.length}
                </span>
              </button>

              {localKeysExpanded && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {localKeys.map((kp) => (
                    <div
                      key={kp}
                      className="flex items-center justify-between gap-2 rounded-md border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-mono text-[11px] font-medium text-zinc-200">
                          {kp.split(/[\\/]/).pop()}
                        </div>
                        <div className="truncate font-mono text-[10px] text-zinc-500">{kp}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void importFromLocalPath(kp)}
                        className="shrink-0 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-amber-300 hover:bg-zinc-700"
                      >
                        Import
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Right Inspector Drawer */}
      {drawerOpen && (
        <aside className="flex w-80 shrink-0 flex-col border-l border-zinc-800 bg-zinc-900 max-md:fixed max-md:inset-y-0 max-md:right-0 max-md:z-40 max-md:w-[min(340px,95vw)] max-md:shadow-2xl">
          {/* Inspector Header */}
          <div className="flex items-start justify-between gap-2 border-b border-zinc-800 px-4 py-3">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-zinc-100">
                {draft.id ? draft.label || "Edit Key" : "New Key"}
              </div>
              <div className="text-[11px] text-zinc-400">
                {draft.isManaged ? "Managed keychain (0600)" : "Local keychain"}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <div ref={overflowRef} className="relative">
                <button
                  type="button"
                  onClick={() => setOverflowOpen((v) => !v)}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  title="Key actions"
                >
                  <MoreHorizontal className="h-4 w-4" />
                </button>
                {overflowOpen && (
                  <div className="absolute top-full right-0 z-40 mt-1 w-48 overflow-hidden rounded-md border border-zinc-700 bg-zinc-900 py-1 text-xs text-zinc-200 shadow-2xl">
                    <button
                      type="button"
                      disabled={!(draft.publicKey.trim() || inspection?.public_key)}
                      onClick={() => {
                        setOverflowOpen(false);
                        void copyText(
                          draft.publicKey.trim() || inspection?.public_key || "",
                          "menu-pub",
                          "public key",
                        );
                      }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800 disabled:opacity-40"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy Public Key
                    </button>
                    {!isMobile && (
                      <>
                        <button
                          type="button"
                          disabled={workspace.hosts.length === 0}
                          onClick={() => {
                            setOverflowOpen(false);
                            const host = workspace.hosts[0];
                            if (host) {
                              const eff = resolveEffectiveHostConfig(
                                host,
                                workspace.groups,
                                workspace.identities,
                              );
                              void copyText(
                                buildSshCopyIdCommand(
                                  host.address,
                                  eff.port,
                                  eff.username,
                                  draft.existingKeyPath,
                                ),
                                "copy-id",
                                "ssh-copy-id command",
                              );
                            }
                          }}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800 disabled:opacity-40"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Copy ssh-copy-id
                        </button>
                        <button
                          type="button"
                          disabled={
                            workspace.hosts.length === 0 ||
                            !(draft.publicKey.trim() || inspection?.public_key)
                          }
                          onClick={() => {
                            setOverflowOpen(false);
                            setDeployHostId(workspace.hosts[0]?.id ?? "");
                            setShowDeployModal(true);
                          }}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800 disabled:opacity-40"
                        >
                          <Send className="h-3.5 w-3.5" />
                          Deploy to Host…
                        </button>
                        <button
                          type="button"
                          disabled={!draft.privateKey.trim() && !draft.publicKey.trim()}
                          onClick={() => {
                            setOverflowOpen(false);
                            setShowExportPicker(true);
                          }}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800 disabled:opacity-40"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Export to Folder…
                        </button>
                      </>
                    )}
                    {selectedIdentity && (
                      <>
                        <div className="my-1 border-t border-zinc-800" />
                        <button
                          type="button"
                          onClick={() => void handleDuplicate(selectedIdentity)}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-zinc-800"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          Duplicate
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(selectedIdentity)}
                          className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-rose-400 hover:bg-rose-950/50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete Key
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  if (selectedId === "__new__") setSelectedId(null);
                }}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                title="Collapse inspector"
              >
                <PanelRightClose className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Inspector Body */}
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3 text-xs">
            {loadingBundle && (
              <div className="rounded border border-zinc-800 bg-zinc-950/60 px-2.5 py-1.5 text-[11px] text-zinc-400">
                Loading key files…
              </div>
            )}

            {/* Primary Card: Form Fields */}
            <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
              {/* Kind selector */}
              <div className="grid grid-cols-4 gap-1 rounded border border-zinc-800 bg-zinc-950 p-0.5 text-[10px]">
                {(
                  [
                    { id: "key", label: "Key" },
                    { id: "certificate", label: "Cert" },
                    { id: "fido2", label: "FIDO2" },
                    { id: "password", label: "Pass" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, kind: item.id }))}
                    className={`rounded py-1 font-medium ${
                      draft.kind === item.id
                        ? "bg-amber-500/20 text-amber-300"
                        : "text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={draft.label}
                onChange={(e) => setDraft((prev) => ({ ...prev, label: e.target.value }))}
                placeholder="Label"
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />

              <input
                type="text"
                value={draft.username}
                onChange={(e) => setDraft((prev) => ({ ...prev, username: e.target.value }))}
                placeholder="Username (optional default)"
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-[11px] text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
              />

              {draft.kind === "password" ? (
                <div className="relative">
                  <input
                    type={revealPassword ? "text" : "password"}
                    value={draft.password}
                    onChange={(e) => setDraft((prev) => ({ ...prev, password: e.target.value }))}
                    placeholder="Password"
                    className="w-full rounded-md border border-zinc-700 bg-zinc-950 py-1.5 pr-8 pl-2.5 text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setRevealPassword((v) => !v)}
                    className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                  >
                    {revealPassword ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              ) : (
                <>
                  {/* Private key textarea */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>
                        Private key{draft.kind !== "certificate" ? " *" : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => setRevealPrivate((v) => !v)}
                        className="flex items-center gap-1 text-[10px] text-zinc-500 hover:text-zinc-200"
                      >
                        {revealPrivate ? (
                          <>
                            <EyeOff className="h-3 w-3" /> Hide
                          </>
                        ) : (
                          <>
                            <Eye className="h-3 w-3" /> Show
                          </>
                        )}
                      </button>
                    </div>
                    <textarea
                      rows={4}
                      value={draft.privateKey}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          privateKey: e.target.value,
                          existingKeyPath: null,
                          isManaged: true,
                        }))
                      }
                      placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                      spellCheck={false}
                      className={`w-full resize-y rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-[10px] leading-relaxed text-zinc-100 placeholder-zinc-600 focus:border-amber-500 focus:outline-none ${
                        revealPrivate ? "" : "blur-[3px] focus:blur-none"
                      }`}
                    />
                  </div>

                  {/* Passphrase */}
                  <div className="relative">
                    <input
                      type={revealPassphrase ? "text" : "password"}
                      value={draft.passphrase}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, passphrase: e.target.value }))
                      }
                      placeholder={
                        inspection?.needs_passphrase
                          ? "Passphrase required to unlock *"
                          : "Passphrase (optional)"
                      }
                      className={`w-full rounded-md border bg-zinc-950 py-1.5 pr-8 pl-2.5 text-zinc-100 placeholder-zinc-500 focus:outline-none ${
                        inspection?.needs_passphrase
                          ? "border-amber-500 ring-1 ring-amber-500/30"
                          : "border-zinc-700 focus:border-amber-500"
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setRevealPassphrase((v) => !v)}
                      className="absolute top-1/2 right-2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200"
                    >
                      {revealPassphrase ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>

                  {/* Live Inspection Status */}
                  {inspection && (
                    <div
                      className={`flex items-start gap-1.5 rounded-md border px-2.5 py-1.5 text-[10px] ${
                        inspection.error
                          ? "border-amber-500/40 bg-amber-500/10 text-amber-300"
                          : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      }`}
                    >
                      {inspection.error ? (
                        <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
                      ) : (
                        <Check className="mt-0.5 h-3 w-3 shrink-0" />
                      )}
                      <div className="min-w-0 break-all">
                        {inspection.error ? (
                          inspection.error
                        ) : (
                          <>
                            <span className="font-semibold">
                              {inspection.key_type || "Valid key"}
                            </span>
                            {inspection.fingerprint && (
                              <div className="font-mono opacity-80">{inspection.fingerprint}</div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Public key textarea */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span>Public key</span>
                      {(draft.publicKey.trim() || inspection?.public_key) && (
                        <button
                          type="button"
                          onClick={() =>
                            void copyText(
                              draft.publicKey.trim() || inspection?.public_key || "",
                              "pub",
                              "public key",
                            )
                          }
                          className="flex items-center gap-1 text-[10px] text-amber-400 hover:underline"
                        >
                          {copiedField === "pub" ? (
                            <>
                              <Check className="h-3 w-3" /> Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" /> Copy
                            </>
                          )}
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={3}
                      value={draft.publicKey}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, publicKey: e.target.value }))
                      }
                      placeholder="ssh-ed25519 AAAA..."
                      spellCheck={false}
                      className="w-full resize-y rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-[10px] leading-relaxed text-zinc-100 placeholder-zinc-600 focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  {/* Certificate textarea */}
                  <div className="space-y-1">
                    <span className="text-[11px] text-zinc-400">Certificate</span>
                    <textarea
                      rows={3}
                      value={draft.certificate}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          certificate: e.target.value,
                          existingCertPath: null,
                        }))
                      }
                      placeholder="ssh-ed25519-cert-v01@openssh.com AAAA..."
                      spellCheck={false}
                      className="w-full resize-y rounded-md border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 font-mono text-[10px] leading-relaxed text-zinc-100 placeholder-zinc-600 focus:border-amber-500 focus:outline-none"
                    />
                    {inspection?.certificate_info && (
                      <div className="space-y-0.5 rounded border border-zinc-800 bg-zinc-950/70 px-2 py-1 text-[10px] text-zinc-400">
                        <div>
                          <span className="text-zinc-500">ID:</span>{" "}
                          <span className="text-zinc-200">{inspection.certificate_info.key_id || "—"}</span>
                        </div>
                        {inspection.certificate_info.principals.length > 0 && (
                          <div>
                            <span className="text-zinc-500">Principals:</span>{" "}
                            <span className="font-mono text-zinc-200">
                              {inspection.certificate_info.principals.join(", ")}
                            </span>
                          </div>
                        )}
                        <div>
                          <span className="text-zinc-500">Valid:</span>{" "}
                          {formatCertValidityTimestamp(inspection.certificate_info.valid_after)} →{" "}
                          {formatCertValidityTimestamp(inspection.certificate_info.valid_before)}
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}

              <label className="flex items-center gap-2 pt-1 text-[11px] text-zinc-300">
                <input
                  type="checkbox"
                  checked={draft.agentForwarding}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, agentForwarding: e.target.checked }))
                  }
                  className="accent-amber-500"
                />
                Agent Forwarding (-A)
              </label>

              {draft.existingKeyPath && (
                <div className="truncate rounded border border-zinc-800 bg-zinc-950/60 px-2 py-1 font-mono text-[10px] text-zinc-500" title={draft.existingKeyPath}>
                  <FolderOpen className="mr-1 inline h-3 w-3" />
                  {draft.existingKeyPath}
                </div>
              )}
            </div>

            {/* Drag-and-drop & Import card matching screenshot */}
            {draft.kind !== "password" && (
              <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    if (e.dataTransfer.files?.length) {
                      void ingestFiles(e.dataTransfer.files);
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`flex cursor-pointer flex-col items-center justify-center rounded-md border border-dashed px-3 py-5 text-center transition-colors ${
                    dragActive
                      ? "border-amber-500 bg-amber-500/10 text-amber-300"
                      : "border-zinc-700 bg-zinc-900/40 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                  }`}
                >
                  <Upload className="mb-1.5 h-5 w-5 opacity-80" />
                  <span className="text-[11px]">
                    Drag and drop a private key file to import
                  </span>
                  <span className="mt-0.5 text-[10px] text-zinc-500">
                    Supports private key, .pub, and -cert.pub
                  </span>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      void ingestFiles(e.target.files);
                      e.target.value = "";
                    }
                  }}
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full rounded-md bg-amber-500 py-2 text-xs font-semibold text-zinc-950 hover:bg-amber-400"
                >
                  Import from key file
                </button>

                <button
                  type="button"
                  onClick={() => setGenModalAlg(draft.kind === "fido2" ? "ed25519-sk" : "ed25519")}
                  className="flex w-full items-center justify-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-800 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                >
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  Generate key pair
                </button>
              </div>
            )}
          </div>

          {/* Inspector Footer */}
          <div className="flex items-center justify-end gap-2 border-t border-zinc-800 bg-zinc-900 px-3 py-2.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setDrawerOpen(false);
                if (selectedId === "__new__") setSelectedId(null);
              }}
              className="rounded border border-zinc-700 px-3 py-1.5 text-zinc-300 hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="rounded bg-amber-500 px-3.5 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-60"
            >
              {saving ? "Saving…" : draft.id ? "Save Changes" : "Save Key"}
            </button>
          </div>
        </aside>
      )}

      {/* Key Generation Modal */}
      {genModalAlg && (
        <KeyGenerateModal
          isMobile={isMobile}
          defaultAlgorithm={genModalAlg}
          onGenerated={(res) => void handleGenerated(res)}
          onClose={() => setGenModalAlg(null)}
        />
      )}

      {/* Export Folder Picker */}
      {showExportPicker && (
        <FolderPickerDialog
          title="Export Key Files To..."
          initialPath={homeDir ? `${homeDir}/.ssh` : "/"}
          onSelect={(dir) => void handleExportToDir(dir)}
          onClose={() => setShowExportPicker(false)}
        />
      )}

      {/* Deploy Public Key to Host Modal */}
      {showDeployModal && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 text-xs font-semibold text-zinc-100">
              <span>Deploy Public Key to Host</span>
              <button
                type="button"
                onClick={() => setShowDeployModal(false)}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-3 p-4 text-xs">
              <p className="text-[11px] text-zinc-400">
                Appends this key&apos;s public key to <code className="font-mono text-zinc-200">~/.ssh/authorized_keys</code> on the selected host.
              </p>
              <select
                value={deployHostId}
                onChange={(e) => setDeployHostId(e.target.value)}
                className="w-full rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1.5 text-zinc-100"
              >
                {workspace.hosts.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.label} ({h.address})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 border-t border-zinc-800 px-4 py-2.5 text-xs">
              <button
                type="button"
                onClick={() => setShowDeployModal(false)}
                className="rounded border border-zinc-700 px-3 py-1.5 text-zinc-300 hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deploying || !deployHostId}
                onClick={() => {
                  const host = workspace.hosts.find((h) => h.id === deployHostId);
                  if (host) void handleDeployToHost(host);
                }}
                className="rounded bg-amber-500 px-3 py-1.5 font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-50"
              >
                {deploying ? "Deploying…" : "Deploy"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
