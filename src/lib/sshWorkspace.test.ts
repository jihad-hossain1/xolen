import { describe, expect, it } from "vitest";
import {
  buildSshCommandString,
  collectAllTags,
  duplicateSshHost,
  filterSshHosts,
  resolveEffectiveHostConfig,
} from "./sshWorkspace";
import type { SshGroup, SshHost, SshIdentity } from "../types/vfs";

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
    expect(eff.agentForwarding).toBe(true);
    expect(buildSshCommandString(host, eff)).toBe(
      "ssh -p 2222 -i /home/u/.ssh/id_ed25519 -A deploy@10.0.0.12",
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
});
