import { describe, expect, it } from "vitest";
import { normalizeEnteredPath, splitForPathAutocomplete } from "../pathBar";

describe("pathBar helpers", () => {
  it("normalizes whitespace, quotes, file:// URIs, tilde, and trailing slashes", () => {
    expect(normalizeEnteredPath("  /home/jihad/Downloads/  ", "/home/jihad")).toBe(
      "/home/jihad/Downloads",
    );
    expect(normalizeEnteredPath(`"/home/jihad/My Docs"`, "/home/jihad")).toBe(
      "/home/jihad/My Docs",
    );
    expect(normalizeEnteredPath("file:///home/jihad/My%20Docs/", "/home/jihad")).toBe(
      "/home/jihad/My Docs",
    );
    expect(normalizeEnteredPath("~", "/home/jihad")).toBe("/home/jihad");
    expect(normalizeEnteredPath("~/Projects/", "/home/jihad")).toBe(
      "/home/jihad/Projects",
    );
    expect(normalizeEnteredPath("/", "/home/jihad")).toBe("/");
    expect(normalizeEnteredPath("C:", "C:\\Users\\Me")).toBe("C:\\");
    expect(normalizeEnteredPath("C:\\", "C:\\Users\\Me")).toBe("C:\\");
    expect(normalizeEnteredPath("file:///C:/Users/Me", "C:\\Users\\Me")).toBe(
      "C:/Users/Me",
    );
  });

  it("splits paths for live subfolder autocomplete", () => {
    expect(splitForPathAutocomplete("/home/jihad/Do", "/home/jihad")).toEqual({
      parentDir: "/home/jihad",
      prefix: "do",
    });
    expect(splitForPathAutocomplete("/home/jihad/", "/home/jihad")).toEqual({
      parentDir: "/home/jihad",
      prefix: "",
    });
    expect(splitForPathAutocomplete("/etc", "/home/jihad")).toEqual({
      parentDir: "/",
      prefix: "etc",
    });
    expect(splitForPathAutocomplete("C:\\Do", "C:\\Users\\Me")).toEqual({
      parentDir: "C:\\",
      prefix: "do",
    });
    expect(splitForPathAutocomplete("~/Do", "/home/jihad")).toEqual({
      parentDir: "/home/jihad",
      prefix: "do",
    });
  });
});
