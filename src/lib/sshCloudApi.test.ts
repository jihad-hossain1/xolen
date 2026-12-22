import { describe, expect, it } from "vitest";
import {
  buildCloudHeaders,
  extractApiErrorMessage,
  extractAuthPayload,
  extractConfigPayload,
  getSshSyncApiBaseUrl,
} from "./sshCloudApi";

describe("sshCloudApi helpers", () => {
  it("builds Authorization and optional x-api-key headers", () => {
    expect(buildCloudHeaders(null, undefined)).toEqual({
      "Content-Type": "application/json",
    });
    expect(buildCloudHeaders("tok-123", "key-456")).toEqual({
      "Content-Type": "application/json",
      Authorization: "Bearer tok-123",
      "x-api-key": "key-456",
    });
  });

  it("extracts token and user from flat or wrapped API responses", () => {
    expect(
      extractAuthPayload({
        data: {
          accessToken: "jwt-abc",
          user: { _id: "u1", name: "Jihad", email: "jihad@example.com" },
        },
      }),
    ).toEqual({
      token: "jwt-abc",
      user: { id: "u1", name: "Jihad", email: "jihad@example.com" },
      message: undefined,
    });

    expect(
      extractAuthPayload({
        id: "u2",
        email: "dev@example.com",
      }).user,
    ).toEqual({
      id: "u2",
      name: "dev",
      email: "dev@example.com",
    });
  });

  it("extracts workspace config payload and normalizes base URL", () => {
    expect(getSshSyncApiBaseUrl("https://sync.example.com///")).toBe(
      "https://sync.example.com",
    );
    expect(getSshSyncApiBaseUrl("   ")).toBeNull();

    const cfg = extractConfigPayload({
      data: {
        updatedAt: "2026-12-22T05:00:00Z",
        workspace: {
          hosts: [{ id: "h1", label: "Web", address: "10.0.0.1", port: 22 }],
        },
      },
    });
    expect(cfg.updatedAt).toBe("2026-12-22T05:00:00Z");
    expect(cfg.workspace.hosts).toHaveLength(1);
    expect(cfg.workspace.hosts[0].address).toBe("10.0.0.1");
  });

  it("extracts Zod validation issues and Hono error fields cleanly", () => {
    expect(
      extractApiErrorMessage(
        {
          error: "Validation failed",
          issues: [{ path: "password", message: "Password must be at least 6 characters." }],
        },
        400,
      ),
    ).toBe("Password must be at least 6 characters.");

    expect(extractApiErrorMessage({ error: "Invalid email or password." }, 401)).toBe(
      "Invalid email or password.",
    );
  });
});
