export type FeedbackType = "bug" | "issue" | "feature" | "other";

export const FEEDBACK_TITLE_MAX = 250;
export const FEEDBACK_DESC_MAX = 1000;
export const FEEDBACK_APP_BASE_NAME = "linux_xplorar";

export function buildFeedbackApplicationName(platform: string): string {
  const normalized = platform
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return normalized ? `${FEEDBACK_APP_BASE_NAME}_${normalized}` : FEEDBACK_APP_BASE_NAME;
}

export interface FeedbackPayload {
  type: FeedbackType;
  title: string;
  description: string;
  screenshotUrl: string | null;
  appVersion: string;
  platform: string;
  applicationName: string;
}

export function validateFeedbackInput(
  title: string,
  description: string,
): string | null {
  const t = title.trim();
  const d = description.trim();
  if (!t) return "Title is required.";
  if (t.length > FEEDBACK_TITLE_MAX) {
    return `Title must be at most ${FEEDBACK_TITLE_MAX} characters.`;
  }
  if (!d) return "Description is required.";
  if (d.length > FEEDBACK_DESC_MAX) {
    return `Description must be at most ${FEEDBACK_DESC_MAX} characters.`;
  }
  return null;
}

export function extractUploadedUrl(body: unknown): string | null {
  if (typeof body === "string" && /^https?:\/\//i.test(body.trim())) {
    return body.trim();
  }
  if (!body || typeof body !== "object") return null;
  const rec = body as Record<string, unknown>;
  for (const key of ["url", "fileUrl", "secure_url", "link"]) {
    if (typeof rec[key] === "string" && (rec[key] as string).trim()) {
      return (rec[key] as string).trim();
    }
  }
  if (rec.data && typeof rec.data === "object") {
    return extractUploadedUrl(rec.data);
  }
  return null;
}

export async function uploadFeedbackScreenshot(
  file: File,
  uploadUrl = import.meta.env.VITE_MEDIA_UPLOAD_URL as string | undefined,
): Promise<string> {
  const url = uploadUrl?.trim();
  if (!url) {
    throw new Error(
      "Media upload URL (VITE_MEDIA_UPLOAD_URL) is not configured.",
    );
  }
  const form = new FormData();
  form.append("file", file);

  const res = await fetch(url, {
    method: "POST",
    body: form,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Screenshot upload failed (${res.status})${text ? `: ${text.slice(0, 120)}` : ""}`,
    );
  }

  const contentType = res.headers.get("content-type") ?? "";
  const data = contentType.includes("application/json")
    ? await res.json()
    : await res.text();
  const uploadedUrl = extractUploadedUrl(data);
  if (!uploadedUrl) {
    throw new Error(
      "Upload succeeded, but response did not include a file URL.",
    );
  }
  return uploadedUrl;
}

export function buildFeedbackHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const key = apiKey?.trim();
  if (key) {
    headers["x-api-key"] = key;
  }
  return headers;
}

export async function submitFeedback(
  payload: FeedbackPayload,
  apiUrl = import.meta.env.VITE_FEEDBACK_API_URL as string | undefined,
  apiKey = import.meta.env.VITE_FEEDBACK_API_KEY as string | undefined,
): Promise<void> {
  const url = apiUrl?.trim();
  if (!url) {
    throw new Error("Got an Issue? 404-[Setup]");
  }
  const res = await fetch(url, {
    method: "POST",
    headers: buildFeedbackHeaders(apiKey),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(
      `Failed to submit feedback (${res.status})${text ? `: ${text.slice(0, 120)}` : ""}`,
    );
  }
}
