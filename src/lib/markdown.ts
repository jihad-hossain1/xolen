export interface TocHeading {
  level: number;
  text: string;
  id: string;
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[`*_~[\]()]/g, "")
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-") || "section";
}

export function extractMarkdownHeadings(markdown: string): TocHeading[] {
  const headings: TocHeading[] = [];
  const counts = new Map<string, number>();
  let inCodeFence = false;

  for (const rawLine of markdown.replace(/\r\n/g, "\n").split("\n")) {
    const trimmed = rawLine.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inCodeFence = !inCodeFence;
      continue;
    }
    if (inCodeFence) continue;

    const match = trimmed.match(/^(#{1,4})\s+(.+?)\s*#*$/);
    if (!match) continue;

    const level = match[1].length;
    const text = match[2].replace(/[`*_~]/g, "").trim();
    if (!text) continue;

    const baseId = slugifyHeading(text);
    const seen = counts.get(baseId) ?? 0;
    counts.set(baseId, seen + 1);
    const id = seen === 0 ? baseId : `${baseId}-${seen}`;
    headings.push({ level, text, id });
  }

  return headings;
}

export function computeReadingStats(markdown: string): { words: number; minutes: number } {
  const cleaned = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_~`[\]()!-]/g, " ")
    .trim();
  if (!cleaned) return { words: 0, minutes: 0 };
  const words = cleaned.split(/\s+/).filter(Boolean).length;
  const minutes = Math.max(1, Math.ceil(words / 200));
  return { words, minutes };
}

export function resolveRelativePosixPath(baseFilePath: string, href: string): string {
  const cleanHref = href.split("#")[0].split("?")[0];
  if (!cleanHref) return baseFilePath;
  if (cleanHref.startsWith("/")) return normalizePosixSegments(cleanHref);
  const baseDir = baseFilePath.slice(0, Math.max(0, baseFilePath.lastIndexOf("/")));
  return normalizePosixSegments(`${baseDir}/${cleanHref}`);
}

function normalizePosixSegments(raw: string): string {
  const isAbs = raw.startsWith("/");
  const stack: string[] = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  const joined = stack.join("/");
  return isAbs ? `/${joined}` : joined;
}

export function isExternalUrl(url: string): boolean {
  return /^(https?:|mailto:|tel:|data:)/i.test(url.trim());
}
