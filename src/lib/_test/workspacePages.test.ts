import { describe, expect, it } from "vitest";
import {
  closeToolPageState,
  openToolPageState,
  selectWorkspacePageState,
  toggleToolPageState,
} from "../workspacePages";

describe("workspacePages state helpers", () => {
  it("opens tool pages once and activates them", () => {
    const s1 = openToolPageState([], "vault");
    expect(s1).toEqual({
      openToolPages: ["vault"],
      activeWorkspacePage: "vault",
    });

    const s2 = openToolPageState(s1.openToolPages, "settings");
    expect(s2).toEqual({
      openToolPages: ["vault", "settings"],
      activeWorkspacePage: "settings",
    });

    // Re-opening an already open page focuses it without duplicating
    const s3 = openToolPageState(s2.openToolPages, "vault");
    expect(s3).toEqual({
      openToolPages: ["vault", "settings"],
      activeWorkspacePage: "vault",
    });
  });

  it("toggles active tool page back to files while keeping it open", () => {
    const s1 = toggleToolPageState(["vault", "ssh"], "ssh", "ssh");
    expect(s1).toEqual({
      openToolPages: ["vault", "ssh"],
      activeWorkspacePage: "files",
    });

    const s2 = toggleToolPageState(s1.openToolPages, s1.activeWorkspacePage, "ssh");
    expect(s2).toEqual({
      openToolPages: ["vault", "ssh"],
      activeWorkspacePage: "ssh",
    });
  });

  it("closes active tool page and selects previous tab or files", () => {
    const s1 = closeToolPageState(["search", "vault", "ssh"], "ssh", "ssh");
    expect(s1).toEqual({
      openToolPages: ["search", "vault"],
      activeWorkspacePage: "vault",
    });

    const s2 = closeToolPageState(["search", "vault"], "search", "search");
    expect(s2).toEqual({
      openToolPages: ["vault"],
      activeWorkspacePage: "vault",
    });

    const s3 = closeToolPageState(["vault"], "vault", "vault");
    expect(s3).toEqual({
      openToolPages: [],
      activeWorkspacePage: "files",
    });
  });

  it("switches to files or any tool page via selectWorkspacePageState", () => {
    expect(selectWorkspacePageState(["git"], "files")).toEqual({
      openToolPages: ["git"],
      activeWorkspacePage: "files",
    });
    expect(selectWorkspacePageState(["git"], "disk-map")).toEqual({
      openToolPages: ["git", "disk-map"],
      activeWorkspacePage: "disk-map",
    });
  });
});
