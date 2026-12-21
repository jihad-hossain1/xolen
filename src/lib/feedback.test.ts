import { describe, expect, it } from "vitest";
import {
  buildFeedbackApplicationName,
  buildFeedbackHeaders,
  extractUploadedUrl,
  FEEDBACK_DESC_MAX,
  FEEDBACK_TITLE_MAX,
  validateFeedbackInput,
} from "./feedback";

describe("feedback helpers", () => {
  it("validates required title and description limits", () => {
    expect(validateFeedbackInput("", "ok")).toBe("Title is required.");
    expect(validateFeedbackInput("ok", "   ")).toBe("Description is required.");
    expect(validateFeedbackInput("a".repeat(FEEDBACK_TITLE_MAX + 1), "ok")).toContain("250");
    expect(validateFeedbackInput("ok", "b".repeat(FEEDBACK_DESC_MAX + 1))).toContain("1000");
    expect(validateFeedbackInput("Bug report", "Steps to reproduce")).toBeNull();
  });

  it("extracts uploaded URL from common API response formats", () => {
    expect(extractUploadedUrl({ url: "https://cdn.example/a.png" })).toBe(
      "https://cdn.example/a.png",
    );
    expect(extractUploadedUrl({ data: { secure_url: "https://cdn.example/b.png" } })).toBe(
      "https://cdn.example/b.png",
    );
    expect(
      extractUploadedUrl({
        success: true,
        message: "File uploaded successfully",
        data: {
          public_id: "uploads/abc123",
          url: "https://res.cloudinary.com/your-cloud/image/upload/v1234567890/uploads/abc123.jpg",
          format: "jpg",
          resource_type: "image",
          bytes: 123456,
          width: 1920,
          height: 1080,
        },
      }),
    ).toBe("https://res.cloudinary.com/your-cloud/image/upload/v1234567890/uploads/abc123.jpg");
    expect(extractUploadedUrl("https://cdn.example/c.png")).toBe(
      "https://cdn.example/c.png",
    );
    expect(extractUploadedUrl({})).toBeNull();
  });

  it("builds dynamic platform-specific applicationName values", () => {
    expect(buildFeedbackApplicationName("windows")).toBe("linux_xplorar_windows");
    expect(buildFeedbackApplicationName("linux")).toBe("linux_xplorar_linux");
    expect(buildFeedbackApplicationName("android")).toBe("linux_xplorar_android");
    expect(buildFeedbackApplicationName("macOS")).toBe("linux_xplorar_macos");
    expect(buildFeedbackApplicationName("   ")).toBe("linux_xplorar");
  });

  it("includes x-api-key header when configured", () => {
    expect(buildFeedbackHeaders(undefined)).toEqual({
      "Content-Type": "application/json",
    });
    expect(buildFeedbackHeaders("   ")).toEqual({
      "Content-Type": "application/json",
    });
    expect(buildFeedbackHeaders("  secret-key-123  ")).toEqual({
      "Content-Type": "application/json",
      "x-api-key": "secret-key-123",
    });
  });
});
