import type { SshWorkspaceData } from "../types/vfs";
import { sanitizeWorkspaceData } from "./sshSyncMerge";

export interface CloudUser {
  id: string;
  name: string;
  email: string;
}

export interface CloudAuthResult {
  token: string | null;
  user: CloudUser | null;
  message?: string;
}

export interface CloudConfigResponse {
  workspace: SshWorkspaceData;
  updatedAt: string | null;
}

export class CloudUnauthorizedError extends Error {
  constructor(message = "Session expired. Please sign in again.") {
    super(message);
    this.name = "CloudUnauthorizedError";
  }
}

const TOKEN_STORAGE_KEY = "xolen.ssh.cloud.token.v1";
const LEGACY_TOKEN_STORAGE_KEY = "xplorar.ssh.cloud.token.v1";
const AUTO_SYNC_STORAGE_KEY = "xolen.ssh.cloud.autoSync.v1";
const LEGACY_AUTO_SYNC_STORAGE_KEY = "xplorar.ssh.cloud.autoSync.v1";

export function getStoredCloudToken(): string | null {
  try {
    const t =
      window.localStorage.getItem(TOKEN_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_TOKEN_STORAGE_KEY);
    return t && t.trim() ? t.trim() : null;
  } catch {
    return null;
  }
}

export function setStoredCloudToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_STORAGE_KEY, token.trim());
    window.localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function clearStoredCloudToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getStoredAutoSync(): boolean {
  try {
    const raw =
      window.localStorage.getItem(AUTO_SYNC_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_AUTO_SYNC_STORAGE_KEY);
    return raw === "true";
  } catch {
    return false;
  }
}

export function setStoredAutoSync(enabled: boolean): void {
  try {
    window.localStorage.setItem(AUTO_SYNC_STORAGE_KEY, enabled ? "true" : "false");
    window.localStorage.removeItem(LEGACY_AUTO_SYNC_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function getSshSyncApiBaseUrl(
  override = import.meta.env.VITE_SSH_SYNC_API_URL as string | undefined,
): string | null {
  const clean = override?.trim().replace(/\/+$/, "");
  return clean ? clean : null;
}

export function buildCloudHeaders(
  token?: string | null,
  apiKey = import.meta.env.VITE_SSH_SYNC_API_KEY as string | undefined,
): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const key = apiKey?.trim();
  if (key) {
    headers["x-api-key"] = key;
  }
  const t = token?.trim();
  if (t) {
    headers["Authorization"] = `Bearer ${t}`;
  }
  return headers;
}

export function extractAuthPayload(body: unknown): CloudAuthResult {
  if (!body || typeof body !== "object") {
    return { token: null, user: null };
  }
  const rec = body as Record<string, unknown>;
  const inner =
    rec.data && typeof rec.data === "object"
      ? (rec.data as Record<string, unknown>)
      : rec;

  const tokenRaw =
    inner.token ?? inner.accessToken ?? inner.access_token ?? rec.token ?? rec.accessToken;
  const token = typeof tokenRaw === "string" && tokenRaw.trim() ? tokenRaw.trim() : null;

  const userRaw = inner.user ?? rec.user ?? (inner.email ? inner : null);
  let user: CloudUser | null = null;
  if (userRaw && typeof userRaw === "object") {
    const u = userRaw as Record<string, unknown>;
    if (typeof u.email === "string" && u.email.trim()) {
      user = {
        id: String(u.id ?? u._id ?? u.email),
        name: typeof u.name === "string" && u.name.trim() ? u.name.trim() : u.email.split("@")[0],
        email: u.email.trim(),
      };
    }
  }

  const msg = typeof rec.message === "string" ? rec.message : undefined;
  return { token, user, message: msg };
}

export function extractConfigPayload(body: unknown): CloudConfigResponse {
  if (!body || typeof body !== "object") {
    return {
      workspace: { groups: [], identities: [], snippets: [], hosts: [] },
      updatedAt: null,
    };
  }
  const rec = body as Record<string, unknown>;
  const inner =
    rec.data && typeof rec.data === "object"
      ? (rec.data as Record<string, unknown>)
      : rec;

  const rawWorkspace =
    inner.workspace ?? inner.config ?? inner.configs ?? inner;
  const updatedAtRaw = inner.updatedAt ?? inner.updated_at ?? rec.updatedAt ?? null;

  return {
    workspace: sanitizeWorkspaceData(rawWorkspace),
    updatedAt: typeof updatedAtRaw === "string" ? updatedAtRaw : null,
  };
}

export function extractApiErrorMessage(body: unknown, status: number): string {
  if (body && typeof body === "object") {
    const rec = body as Record<string, unknown>;
    if (Array.isArray(rec.issues) && rec.issues.length > 0) {
      const messages = rec.issues
        .map((it) =>
          it && typeof it === "object" && typeof (it as Record<string, unknown>).message === "string"
            ? ((it as Record<string, unknown>).message as string)
            : null,
        )
        .filter((m): m is string => Boolean(m));
      if (messages.length > 0) return messages.join(" ");
    }
    if (typeof rec.error === "string" && rec.error.trim()) {
      return rec.error.trim();
    }
    if (typeof rec.message === "string" && rec.message.trim()) {
      return rec.message.trim();
    }
  }
  if (typeof body === "string" && body.trim()) {
    return body.trim().slice(0, 140);
  }
  return `Request failed (${status})`;
}

async function requestJson(
  path: string,
  init: RequestInit,
  token?: string | null,
): Promise<unknown> {
  const base = getSshSyncApiBaseUrl();
  if (!base) {
    throw new Error(
      "Cloud Sync API is not configured (set VITE_SSH_SYNC_API_URL in .env). Offline mode & JSON Export/Import remain available.",
    );
  }
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      ...buildCloudHeaders(token),
      ...(init.headers as Record<string, string> | undefined),
    },
  });

  if (res.status === 401) {
    const errBody = await res.json().catch(() => null);
    throw new CloudUnauthorizedError(extractApiErrorMessage(errBody, 401));
  }

  const contentType = res.headers.get("content-type") ?? "";
  const body = contentType.includes("application/json")
    ? await res.json().catch(() => null)
    : await res.text().catch(() => "");

  if (!res.ok) {
    throw new Error(extractApiErrorMessage(body, res.status));
  }

  return body;
}

export async function cloudLogin(
  email: string,
  password: string,
): Promise<CloudAuthResult> {
  const body = await requestJson("/api/ssh/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: email.trim(), password }),
  });
  return extractAuthPayload(body);
}

export async function cloudRegister(
  name: string,
  email: string,
  password: string,
): Promise<CloudAuthResult> {
  const body = await requestJson("/api/ssh/auth/register", {
    method: "POST",
    body: JSON.stringify({ name: name.trim(), email: email.trim(), password }),
  });
  return extractAuthPayload(body);
}

export async function cloudForgotPassword(email: string): Promise<string> {
  const body = await requestJson("/api/ssh/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email: email.trim() }),
  });
  if (
    body &&
    typeof body === "object" &&
    typeof (body as Record<string, unknown>).message === "string"
  ) {
    return (body as Record<string, unknown>).message as string;
  }
  return "Password reset instructions sent if the account exists.";
}

export async function cloudFetchMe(token: string): Promise<CloudUser> {
  const body = await requestJson("/api/ssh/auth/me", { method: "GET" }, token);
  const { user } = extractAuthPayload(body);
  if (!user) {
    throw new CloudUnauthorizedError("Invalid session response from /me API.");
  }
  return user;
}

export async function cloudFetchConfigs(token: string): Promise<CloudConfigResponse> {
  const body = await requestJson("/api/ssh/configs", { method: "GET" }, token);
  return extractConfigPayload(body);
}

export async function cloudSaveConfigs(
  token: string,
  workspace: SshWorkspaceData,
): Promise<CloudConfigResponse> {
  const body = await requestJson(
    "/api/ssh/configs",
    {
      method: "PUT",
      body: JSON.stringify({ workspace }),
    },
    token,
  );
  return extractConfigPayload(body);
}
