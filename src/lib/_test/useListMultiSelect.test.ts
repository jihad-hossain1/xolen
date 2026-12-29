import { describe, expect, it } from "vitest";
import { computeClickSelection } from "../../hooks/useListMultiSelect";

describe("computeClickSelection", () => {
  const keys = ["a", "b", "c", "d", "e"];

  it("selects a single item on plain click", () => {
    const res = computeClickSelection(keys, ["a", "b"], "a", "d", {});
    expect(res).toEqual({ selected: ["d"], anchor: "d" });
  });

  it("toggles items on Ctrl+click", () => {
    const added = computeClickSelection(keys, ["a"], "a", "c", { ctrlKey: true });
    expect(added).toEqual({ selected: ["a", "c"], anchor: "c" });

    const removed = computeClickSelection(keys, ["a", "c"], "c", "a", { ctrlKey: true });
    expect(removed).toEqual({ selected: ["c"], anchor: "a" });
  });

  it("selects a contiguous range on Shift+click", () => {
    const res = computeClickSelection(keys, ["b"], "b", "d", { shiftKey: true });
    expect(res).toEqual({ selected: ["b", "c", "d"], anchor: "b" });
  });

  it("adds a contiguous range without clearing prior selection on Ctrl+Shift+click", () => {
    const res = computeClickSelection(keys, ["a"], "c", "e", {
      ctrlKey: true,
      shiftKey: true,
    });
    expect(res).toEqual({ selected: ["a", "c", "d", "e"], anchor: "c" });
  });

  it("supports Cmd (metaKey) like Ctrl on macOS", () => {
    const res = computeClickSelection(keys, ["a"], "a", "e", { metaKey: true });
    expect(res).toEqual({ selected: ["a", "e"], anchor: "e" });
  });
});
