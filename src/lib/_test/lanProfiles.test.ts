import { describe, expect, it } from "vitest";
import {
  createDefaultLanProfile,
  createNextLanProfile,
  pickNextFreePort,
  removeLanProfile,
} from "../lanProfiles";

describe("lanProfiles helpers", () => {
  it("picks the next free port skipping already used ports", () => {
    expect(pickNextFreePort([], 8080)).toBe(8080);
    expect(pickNextFreePort([8080, 8081], 8080)).toBe(8082);
    expect(pickNextFreePort([8080, 8082], 8080)).toBe(8081);
  });

  it("creates default and subsequent profiles with unique IDs and free ports", () => {
    const first = createDefaultLanProfile("/home/user");
    expect(first.id).toBe("default");
    expect(first.port).toBe(8080);

    const second = createNextLanProfile([first], "/home/user/Photos");
    expect(second.id).not.toBe(first.id);
    expect(second.port).toBe(8081);
    expect(second.name).toBe("Share 2");
  });

  it("removes profiles cleanly and always keeps at least one fallback tab", () => {
    const p1 = createDefaultLanProfile("/a");
    const p2 = createNextLanProfile([p1], "/b");

    const afterRemove = removeLanProfile([p1, p2], p1.id, "/fallback");
    expect(afterRemove.profiles).toHaveLength(1);
    expect(afterRemove.nextActiveId).toBe(p2.id);

    const afterRemoveLast = removeLanProfile([p2], p2.id, "/fallback");
    expect(afterRemoveLast.profiles).toHaveLength(1);
    expect(afterRemoveLast.profiles[0].id).toBe("default");
    expect(afterRemoveLast.profiles[0].root_dir).toBe("/fallback");
  });
});
