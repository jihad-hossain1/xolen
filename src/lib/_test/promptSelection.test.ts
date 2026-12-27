import { describe, expect, it } from "vitest";
import { getFilenameStemRange } from "../promptSelection";

describe("promptSelection helpers", () => {
  it("selects filename stem before last extension", () => {
    expect(getFilenameStemRange("new-file.txt")).toEqual([0, 8]);
    expect(getFilenameStemRange("notes.md")).toEqual([0, 5]);
    expect(getFilenameStemRange("archive.tar.gz")).toEqual([0, 11]);
  });

  it("selects full name for extensionless names and dotfiles", () => {
    expect(getFilenameStemRange("New Folder")).toEqual([0, 10]);
    expect(getFilenameStemRange(".gitignore")).toEqual([0, 10]);
    expect(getFilenameStemRange("")).toEqual([0, 0]);
  });
});
