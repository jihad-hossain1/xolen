import { describe, expect, it } from "vitest";
import { formatBytes, joinPath, parentPath, pathBaseName, splitPathBreadcrumbs } from "../format";

describe("format utilities", () => {
  it("formats byte sizes cleanly", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1024 * 1024 * 2.5)).toBe("2.5 MB");
  });

  it("resolves parent and joined POSIX paths", () => {
    expect(parentPath("/home/user/docs")).toBe("/home/user");
    expect(parentPath("/home")).toBe("/");
    expect(parentPath("/")).toBe("/");
    expect(joinPath("/", "etc")).toBe("/etc");
    expect(joinPath("/home/user/", "notes.md")).toBe("/home/user/notes.md");
  });

  it("resolves parent and joined Windows paths", () => {
    expect(parentPath("C:\\Users\\alice\\docs")).toBe("C:\\Users\\alice");
    expect(parentPath("C:\\Users")).toBe("C:\\");
    expect(parentPath("C:\\")).toBe("C:\\");
    expect(parentPath("C:/Users/alice")).toBe("C:/Users");
    expect(joinPath("C:\\", "Users")).toBe("C:\\Users");
    expect(joinPath("C:\\Users\\", "notes.md")).toBe("C:\\Users\\notes.md");
    expect(joinPath("C:/Users", "notes.md")).toBe("C:/Users/notes.md");
  });

  it("extracts base names for POSIX and Windows paths", () => {
    expect(pathBaseName("/home/user/docs")).toBe("docs");
    expect(pathBaseName("/home/user/docs/")).toBe("docs");
    expect(pathBaseName("/")).toBe("/");
    expect(pathBaseName("C:\\Users\\alice")).toBe("alice");
    expect(pathBaseName("C:\\")).toBe("C:\\");
  });

  it("splits POSIX and Windows paths into clickable breadcrumbs", () => {
    expect(splitPathBreadcrumbs("/home/jihad/Desktop")).toEqual([
      { label: "/", path: "/" },
      { label: "home", path: "/home" },
      { label: "jihad", path: "/home/jihad" },
      { label: "Desktop", path: "/home/jihad/Desktop" },
    ]);
    expect(splitPathBreadcrumbs("/")).toEqual([{ label: "/", path: "/" }]);
    expect(splitPathBreadcrumbs("C:\\Users\\alice\\Desktop")).toEqual([
      { label: "C:\\", path: "C:\\" },
      { label: "Users", path: "C:\\Users" },
      { label: "alice", path: "C:\\Users\\alice" },
      { label: "Desktop", path: "C:\\Users\\alice\\Desktop" },
    ]);
  });
});
