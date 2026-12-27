import { describe, expect, it } from "vitest";
import {
  buildAuthorizedKeysAppendCommand,
  buildSshCopyIdCommand,
  classifyImportedKeyFile,
  countHostsUsingIdentity,
  filterKeychainIdentities,
  formatCertValidityTimestamp,
  formatKeyTypeSubtitle,
  suggestKeyLabel,
} from "../sshKeychain";
import type { SshGroup, SshHost, SshIdentity } from "../../types/vfs";

describe("sshKeychain helpers", () => {
  const identities: SshIdentity[] = [
    {
      id: "id-1",
      label: "smarttech",
      username: "deploy",
      kind: "key",
      key_type: "ED25519",
      fingerprint: "SHA256:abcdef123456",
      agent_forwarding: false,
    },
    {
      id: "id-2",
      label: "Corp Cert",
      username: "ops",
      kind: "certificate",
      agent_forwarding: false,
    },
    {
      id: "id-3",
      label: "YubiKey",
      username: "admin",
      kind: "fido2",
      agent_forwarding: false,
    },
    {
      id: "id-4",
      label: "Legacy Login",
      username: "root",
      kind: "password",
      agent_forwarding: false,
    },
  ];

  const groups: SshGroup[] = [
    { id: "g-1", name: "Prod", default_identity_id: "id-1" },
  ];

  const hosts: SshHost[] = [
    { id: "h-1", label: "web1", address: "10.0.0.1", port: 22, group_id: "g-1", tags: [], agent_forwarding: false },
    { id: "h-2", label: "web2", address: "10.0.0.2", port: 22, identity_id: "id-1", tags: [], agent_forwarding: false },
    { id: "h-3", label: "db1", address: "10.0.0.3", port: 22, group_id: "g-1", identity_id: "id-2", tags: [], agent_forwarding: false },
  ];

  it("formats key type subtitles matching keychain cards", () => {
    expect(formatKeyTypeSubtitle(identities[0])).toBe("Type ED25519");
    expect(formatKeyTypeSubtitle(identities[1])).toBe("Type Certificate");
    expect(formatKeyTypeSubtitle(identities[2])).toBe("Type FIDO2");
    expect(formatKeyTypeSubtitle(identities[3])).toBe("Type Password");
    expect(formatKeyTypeSubtitle({ kind: "key", key_type: null })).toBe("Type unknown");
  });

  it("counts direct and group-inherited host references accurately", () => {
    expect(countHostsUsingIdentity("id-1", hosts, groups)).toBe(2);
    expect(countHostsUsingIdentity("id-2", hosts, groups)).toBe(1);
    expect(countHostsUsingIdentity("id-3", hosts, groups)).toBe(0);
  });

  it("filters keychain identities across label, type, username, and fingerprint", () => {
    expect(filterKeychainIdentities(identities, "")).toHaveLength(4);
    expect(filterKeychainIdentities(identities, "ed25519").map((i) => i.id)).toEqual(["id-1"]);
    expect(filterKeychainIdentities(identities, "abcdef").map((i) => i.id)).toEqual(["id-1"]);
    expect(filterKeychainIdentities(identities, "yubi").map((i) => i.id)).toEqual(["id-3"]);
  });

  it("classifies imported files and suggests clean labels", () => {
    expect(classifyImportedKeyFile("id_ed25519")).toBe("private");
    expect(classifyImportedKeyFile("server.pem")).toBe("private");
    expect(classifyImportedKeyFile("id_ed25519.pub")).toBe("public");
    expect(classifyImportedKeyFile("id_ed25519-cert.pub")).toBe("certificate");
    expect(classifyImportedKeyFile("user.cert")).toBe("certificate");

    expect(suggestKeyLabel("/home/u/.ssh/smarttech.pem")).toBe("smarttech");
    expect(suggestKeyLabel("prod-cert.pub")).toBe("prod");
    expect(suggestKeyLabel("id_ed25519.pub")).toBe("id_ed25519");
  });

  it("builds ssh-copy-id and safe authorized_keys append commands", () => {
    expect(buildSshCopyIdCommand("10.0.0.5", 2222, "ubuntu", "/home/u/.ssh/id_ed25519")).toBe(
      "ssh-copy-id -p 2222 -i /home/u/.ssh/id_ed25519.pub ubuntu@10.0.0.5",
    );
    const cmd = buildAuthorizedKeysAppendCommand("ssh-ed25519 AAAAC3 user's laptop");
    expect(cmd).toContain("chmod 700 ~/.ssh");
    expect(cmd).toContain("user'\\''s laptop");
  });

  it("formats certificate validity timestamps", () => {
    expect(formatCertValidityTimestamp(0)).toBe("Beginning of time");
    expect(formatCertValidityTimestamp(1735689600)).toBe("2025-01-01");
    expect(formatCertValidityTimestamp(18446744073709551615)).toBe("No expiration");
  });
});
