export type ToolPageId =
  | "search"
  | "disk-map"
  | "vault"
  | "apps"
  | "git"
  | "network"
  | "ssh"
  | "lan"
  | "settings";

export type WorkspacePageId = "files" | ToolPageId;

export interface WorkspacePageState {
  openToolPages: ToolPageId[];
  activeWorkspacePage: WorkspacePageId;
}

export function openToolPageState(
  openToolPages: ToolPageId[],
  page: ToolPageId,
): WorkspacePageState {
  const nextOpen = openToolPages.includes(page)
    ? openToolPages
    : [...openToolPages, page];
  return {
    openToolPages: nextOpen,
    activeWorkspacePage: page,
  };
}

export function toggleToolPageState(
  openToolPages: ToolPageId[],
  activeWorkspacePage: WorkspacePageId,
  page: ToolPageId,
): WorkspacePageState {
  if (activeWorkspacePage === page) {
    return {
      openToolPages,
      activeWorkspacePage: "files",
    };
  }
  return openToolPageState(openToolPages, page);
}

export function selectWorkspacePageState(
  openToolPages: ToolPageId[],
  page: WorkspacePageId,
): WorkspacePageState {
  if (page === "files") {
    return {
      openToolPages,
      activeWorkspacePage: "files",
    };
  }
  return openToolPageState(openToolPages, page);
}

export function closeToolPageState(
  openToolPages: ToolPageId[],
  activeWorkspacePage: WorkspacePageId,
  page: ToolPageId,
): WorkspacePageState {
  const idx = openToolPages.indexOf(page);
  if (idx === -1) {
    return {
      openToolPages,
      activeWorkspacePage:
        activeWorkspacePage === page ? "files" : activeWorkspacePage,
    };
  }
  const nextOpen = openToolPages.filter((p) => p !== page);
  if (activeWorkspacePage !== page) {
    return {
      openToolPages: nextOpen,
      activeWorkspacePage,
    };
  }
  const fallback: WorkspacePageId =
    nextOpen[idx - 1] ?? nextOpen[idx] ?? "files";
  return {
    openToolPages: nextOpen,
    activeWorkspacePage: fallback,
  };
}
