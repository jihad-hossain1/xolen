import { describe, expect, it } from "vitest";
import {
  computeReadingStats,
  extractMarkdownHeadings,
  isExternalUrl,
  resolveRelativePosixPath,
  slugifyHeading,
} from "./markdown";

describe("markdown utilities", () => {
  it("slugifies headings and deduplicates TOC entries while ignoring code fences", () => {
    const md = [
      "# Overview",
      "```md",
      "# Not a heading",
      "```",
      "## Setup & Usage",
      "## Setup & Usage",
      "### `API` Details",
    ].join("\n");

    expect(slugifyHeading("Setup & Usage")).toBe("setup-usage");
    const headings = extractMarkdownHeadings(md);
    expect(headings).toEqual([
      { level: 1, text: "Overview", id: "overview" },
      { level: 2, text: "Setup & Usage", id: "setup-usage" },
      { level: 2, text: "Setup & Usage", id: "setup-usage-1" },
      { level: 3, text: "API Details", id: "api-details" },
    ]);
  });

  it("computes word count and reading time", () => {
    expect(computeReadingStats("")).toEqual({ words: 0, minutes: 0 });
    expect(computeReadingStats("# Hello world from Linux Xplorar")).toEqual({
      words: 5,
      minutes: 1,
    });
  });

  it("resolves relative POSIX paths and detects external URLs", () => {
    expect(resolveRelativePosixPath("/home/user/docs/README.md", "./guide.md")).toBe(
      "/home/user/docs/guide.md",
    );
    expect(resolveRelativePosixPath("/home/user/docs/README.md", "../assets/logo.png")).toBe(
      "/home/user/assets/logo.png",
    );
    expect(resolveRelativePosixPath("/home/user/docs/README.md", "./other.md#top")).toBe(
      "/home/user/docs/other.md",
    );
    expect(isExternalUrl("https://example.com")).toBe(true);
    expect(isExternalUrl("./local.md")).toBe(false);
  });
});
