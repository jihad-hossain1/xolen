import { describe, expect, it } from "vitest";
import {
  getTerminalSuggestions,
  isPathLikeInput,
  recordCommandUsage,
  shouldTabAcceptSuggestion,
  updateInputBuffer,
} from "../terminalSuggestions";

describe("terminalSuggestions", () => {
  it("tracks typed input, backspace, Ctrl+W, Enter submission, and resets on Esc/Ctrl+C", () => {
    let state = updateInputBuffer("", "doc");
    expect(state).toEqual({ nextBuffer: "doc", submittedCommand: null });

    state = updateInputBuffer(state.nextBuffer, "ker ps");
    expect(state.nextBuffer).toBe("docker ps");

    state = updateInputBuffer(state.nextBuffer, "\x7f");
    expect(state.nextBuffer).toBe("docker p");

    state = updateInputBuffer(state.nextBuffer, "s\r");
    expect(state).toEqual({ nextBuffer: "", submittedCommand: "docker ps" });

    // Escape / Ctrl+C clears buffer cleanly
    expect(updateInputBuffer("vim file", "\x03")).toEqual({
      nextBuffer: "",
      submittedCommand: null,
    });
    expect(updateInputBuffer("ls", "\x1b[A")).toEqual({
      nextBuffer: "",
      submittedCommand: null,
    });
  });

  it("ranks most-used commands ahead of snippets and built-in commands", () => {
    let usage = recordCommandUsage({}, "docker compose logs -f api", 100);
    usage = recordCommandUsage(usage, "docker compose logs -f api", 200);
    usage = recordCommandUsage(usage, "docker ps", 150);

    const snippets = [
      { id: "s1", label: "Deploy", command: "docker compose up -d --build", description: "" },
    ];

    const matches = getTerminalSuggestions("doc", usage, snippets, 6);
    expect(matches[0].text).toBe("docker compose logs -f api");
    expect(matches[0].remainder).toBe("ker compose logs -f api");
    expect(matches[0].source).toBe("frequent");
    expect(matches[0].count).toBe(2);
    expect(matches[1].text).toBe("docker ps");
    expect(matches.some((m) => m.source === "snippet")).toBe(true);
  });

  it("shows top most-used commands when input buffer is empty", () => {
    let usage = recordCommandUsage({}, "htop", 10);
    usage = recordCommandUsage(usage, "git status", 20);
    usage = recordCommandUsage(usage, "git status", 30);

    const emptySuggestions = getTerminalSuggestions("", usage, [], 5);
    expect(emptySuggestions[0].text).toBe("git status");
    expect(emptySuggestions[0].remainder).toBe("git status");
    expect(emptySuggestions[1].text).toBe("htop");
  });

  it("applies Smart Tab rule: accepts command prefixes but passes file paths to remote shell", () => {
    const matches = getTerminalSuggestions("dock", {}, [], 5);
    expect(shouldTabAcceptSuggestion("dock", matches[0])).toBe(true);
    expect(shouldTabAcceptSuggestion("", matches[0])).toBe(false);
    expect(isPathLikeInput("cd /etc/ng")).toBe(true);
    expect(isPathLikeInput("cat ./README")).toBe(true);
    expect(shouldTabAcceptSuggestion("cd /etc/ng", matches[0])).toBe(false);
  });
});
