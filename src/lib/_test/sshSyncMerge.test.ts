import { describe, expect, it } from "vitest";
import type { SshWorkspaceData } from "../../types/vfs";
import {
  buildSshExportBundle,
  mergeSshWorkspaces,
  parseSshImportJson,
} from "../sshSyncMerge";

const LOCAL_WS: SshWorkspaceData = {
  groups: [{ id: "g1", name: "Production", default_port: 22 }],
  identities: [
    {
      id: "i1",
      label: "Root Key",
      username: "root",
      password: "local-secret",
      passphrase: "key-pass-secret",
      key_path: "~/.ssh/id_ed25519",
      agent_forwarding: true,
    },
  ],
  snippets: [{ id: "s1", label: "Logs", command: "journalctl -xe" }],
  hosts: [
    {
      id: "h1",
      label: "Prod API",
      address: "103.42.5.189",
      port: 22,
      group_id: "g1",
      tags: ["prod"],
      username: "root",
      password: "pw1",
      agent_forwarding: false,
    },
  ],
  default_terminal_theme: "obsidian",
};

const INCOMING_WS: SshWorkspaceData = {
  groups: [{ id: "g-remote", name: "production", default_port: 22 }],
  identities: [
    {
      id: "i-remote",
      label: "Root Key",
      username: "root",
      password: "remote-secret",
      agent_forwarding: true,
    },
  ],
  snippets: [
    { id: "s-remote", label: "Deploy", command: "docker compose up -d" },
  ],
  hosts: [
    {
      id: "h-dup",
      label: "Prod API Renamed",
      address: " 103.42.5.189 ",
      port: 2222,
      group_id: "g-remote",
      tags: ["docker"],
      username: "ubuntu",
      password: "pw2",
      notes: "Imported note",
      agent_forwarding: true,
    },
    {
      id: "h-new",
      label: "Staging DB",
      address: "10.0.0.50",
      port: 22,
      group_id: "g-remote",
      identity_id: "i-remote",
      startup_snippet_id: "s-remote",
      tags: ["db"],
      agent_forwarding: false,
    },
  ],
};

describe("sshSyncMerge", () => {
  it("exports bundle with optional password stripping and parses both bundle & raw workspace JSON", () => {
    const stripped = buildSshExportBundle(LOCAL_WS, "0.1.0", false);
    expect(stripped.workspace.hosts[0].password).toBeNull();
    expect(stripped.workspace.identities[0].password).toBeNull();
    expect(stripped.workspace.identities[0].passphrase).toBeNull();

    const parsedBundle = parseSshImportJson(JSON.stringify(stripped));
    expect(parsedBundle.hosts).toHaveLength(1);
    expect(parsedBundle.hosts[0].address).toBe("103.42.5.189");

    const parsedRaw = parseSshImportJson(JSON.stringify(LOCAL_WS));
    expect(parsedRaw.hosts[0].password).toBe("pw1");

    expect(() => parseSshImportJson("{not valid json")).toThrow();
  });

  it("identifies duplicate hosts by IP and remaps foreign keys across merge/skip/overwrite policies", () => {
    const merged = mergeSshWorkspaces(LOCAL_WS, INCOMING_WS, "merge");
    expect(merged.stats.hostsAdded).toBe(1);
    expect(merged.stats.hostsUpdated).toBe(1);
    expect(merged.stats.hostsSkipped).toBe(0);
    expect(merged.stats.duplicateIps).toEqual(["103.42.5.189"]);

    // Existing host preserved local password & label, merged tags & filled missing notes
    const prod = merged.merged.hosts.find((h) => h.address === "103.42.5.189")!;
    expect(prod.id).toBe("h1");
    expect(prod.password).toBe("pw1");
    expect(prod.notes).toBe("Imported note");
    expect(prod.tags).toEqual(["prod", "docker"]);

    // New host's group_id & identity_id were remapped to local deduplicated IDs
    const staging = merged.merged.hosts.find((h) => h.address === "10.0.0.50")!;
    expect(staging.group_id).toBe("g1");
    expect(staging.identity_id).toBe("i1");
    expect(staging.startup_snippet_id).toBe("s-remote");

    // Skip policy leaves duplicate untouched
    const skipped = mergeSshWorkspaces(LOCAL_WS, INCOMING_WS, "skip");
    expect(skipped.stats.hostsSkipped).toBe(1);
    expect(skipped.stats.hostsUpdated).toBe(0);
    expect(skipped.merged.hosts[0].notes).toBeUndefined();

    // Overwrite policy replaces duplicate fields while keeping stable local id
    const overwritten = mergeSshWorkspaces(LOCAL_WS, INCOMING_WS, "overwrite");
    expect(overwritten.stats.hostsUpdated).toBe(1);
    expect(overwritten.merged.hosts[0].id).toBe("h1");
    expect(overwritten.merged.hosts[0].label).toBe("Prod API Renamed");
    expect(overwritten.merged.hosts[0].port).toBe(2222);
  });
});
