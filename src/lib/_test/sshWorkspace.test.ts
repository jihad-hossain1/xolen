import { describe, expect, it } from "vitest";
import {
  buildSshCommandString,
  collectAllTags,
  duplicateSshHost,
  filterSshHosts,
  parseQuickConnectTarget,
  resolveEffectiveHostConfig,
} from "../sshWorkspace";
import type { SshGroup, SshHost, SshIdentity } from "../../types/vfs";

describe("sshWorkspace helpers", () => {
  const groups: SshGroup[] = [
    {
      id: "g-prod",
      name: "Production",
      default_username: "ubuntu",
      default_port: 2222,
      default_identity_id: "id-ops",
    },
  ];
  const identities: SshIdentity[] = [
    {
      id: "id-ops",
      label: "Ops Key",
      username: "deploy",
      key_path: "/home/u/.ssh/id_ed25519",
      passphrase: "secret-pass",
      certificate_path: "/home/u/.ssh/id_ed25519-cert.pub",
      agent_forwarding: true,
    },
  ];
  const host: SshHost = {
    id: "h-1",
    label: "unity",
    address: "10.0.0.12",
    port: 0,
    group_id: "g-prod",
    tags: ["ubuntu", "web"],
    agent_forwarding: false,
  };

  it("inherits credentials from group and identity", () => {
    const eff = resolveEffectiveHostConfig(host, groups, identities);
    expect(eff.username).toBe("deploy");
    expect(eff.port).toBe(2222);
    expect(eff.keyPath).toBe("/home/u/.ssh/id_ed25519");
    expect(eff.keyPassphrase).toBe("secret-pass");
    expect(eff.certificatePath).toBe("/home/u/.ssh/id_ed25519-cert.pub");
    expect(eff.agentForwarding).toBe(true);
    expect(buildSshCommandString(host, eff)).toBe(
      "ssh -p 2222 -i /home/u/.ssh/id_ed25519 -o CertificateFile=/home/u/.ssh/id_ed25519-cert.pub -A deploy@10.0.0.12",
    );
  });

  it("filters hosts by group, tag, and query and duplicates cleanly", () => {
    const copy = duplicateSshHost(host);
    expect(copy.id).not.toBe(host.id);
    expect(copy.label).toBe("unity (Copy)");

    const list = [host, { ...copy, group_id: null, tags: ["staging"] }];
    expect(collectAllTags(list)).toEqual(["staging", "ubuntu", "web"]);
    expect(filterSshHosts(list, "10.0.0", "g-prod", "web")).toHaveLength(1);
    expect(filterSshHosts(list, "", null, "staging")).toHaveLength(1);
  });

  it("parses quick-connect targets cleanly", () => {
    expect(parseQuickConnectTarget("ubuntu@192.168.1.50")).toEqual({
      host: "192.168.1.50",
      port: 22,
      username: "ubuntu",
      label: "ubuntu@192.168.1.50",
    });

    expect(parseQuickConnectTarget("root@example.com:2222")).toEqual({
      host: "example.com",
      port: 2222,
      username: "root",
      label: "root@example.com:2222",
    });

    expect(parseQuickConnectTarget("mybox.local")).toEqual({
      host: "mybox.local",
      port: 22,
      username: null,
      label: "mybox.local",
    });

    expect(parseQuickConnectTarget("ssh -p 2200 deploy@10.0.0.5")).toEqual({
      host: "10.0.0.5",
      port: 2200,
      username: "deploy",
      label: "deploy@10.0.0.5:2200",
    });

    expect(parseQuickConnectTarget("admin@[2001:db8::1]:2222")).toEqual({
      host: "2001:db8::1",
      port: 2222,
      username: "admin",
      label: "admin@2001:db8::1:2222",
    });

    expect(parseQuickConnectTarget("")).toBeNull();
    expect(parseQuickConnectTarget("@host")).toBeNull();
    expect(parseQuickConnectTarget("user@host:99999")).toBeNull();
    expect(parseQuickConnectTarget("user@host:abc")).toBeNull();
  });
});
