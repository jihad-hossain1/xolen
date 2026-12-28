/**
 * Normalizes a typed or pasted directory path:
 * - trims surrounding whitespace
 * - strips matching surrounding single or double quotes
 * - strips a leading `file://` URI prefix
 * - expands `~` or `~/...` / `~\...` using `homeDir`
 * - removes redundant trailing slashes (preserving root `/` and drive roots like `C:\`)
 */
export function normalizeEnteredPath(raw: string, homeDir: string): string {
  let s = raw.trim();
  if (!s) return "";

  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }

  if (s.startsWith("file://")) {
    s = s.slice("file://".length);
    // Strip leading slash before Windows drive letter (e.g. file:///C:/Users -> C:/Users)
    if (/^\/[A-Za-z]:[\\/]/.test(s)) {
      s = s.slice(1);
    }
    try {
      s = decodeURIComponent(s);
    } catch {
      // Keep raw decoded string if percent-encoding is malformed
    }
  }

  const cleanHome = homeDir.replace(/[\\/]+$/, "");
  if (s === "~" && cleanHome) {
    return cleanHome;
  }
  if ((s.startsWith("~/") || s.startsWith("~\\")) && cleanHome) {
    const sep = cleanHome.includes("\\") ? "\\" : "/";
    const rest = s.slice(2).replace(/[\\/]+/g, sep);
    s = `${cleanHome}${sep}${rest}`;
  }

  // Preserve POSIX root `/`
  if (s === "/") return "/";
  // Preserve Windows drive root like `C:\` or `C:/`
  if (/^[A-Za-z]:[\\/]$/.test(s)) {
    return `${s[0]}:\\`;
  }
  // If user typed just `C:` expand to `C:\`
  if (/^[A-Za-z]:$/.test(s)) {
    return `${s[0]}:\\`;
  }

  return s.replace(/[\\/]+$/, "");
}

/**
 * Splits a partially typed path into `{ parentDir, prefix }` for live subfolder autocomplete.
 */
export function splitForPathAutocomplete(
  raw: string,
  homeDir: string,
): { parentDir: string; prefix: string } | null {
  const expanded = normalizeEnteredPath(raw, homeDir);
  if (!expanded) return null;

  const endsWithSep = /[\\/]\s*$/.test(raw.trim().replace(/^["']|["']$/g, ""));
  if (endsWithSep) {
    return { parentDir: expanded, prefix: "" };
  }

  const lastSlash = Math.max(expanded.lastIndexOf("/"), expanded.lastIndexOf("\\"));
  if (lastSlash < 0) return null;

  if (lastSlash === 0) {
    return {
      parentDir: "/",
      prefix: expanded.slice(1).toLowerCase(),
    };
  }

  const before = expanded.slice(0, lastSlash);
  const parentDir = /^[A-Za-z]:$/.test(before) ? `${before}\\` : before;
  return {
    parentDir,
    prefix: expanded.slice(lastSlash + 1).toLowerCase(),
  };
}
