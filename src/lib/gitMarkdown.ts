function fenceForContent(content: string): string {
  const matches = content.match(/`{3,}/g);
  const maxLen = matches ? Math.max(...matches.map((m) => m.length)) : 2;
  return "`".repeat(Math.max(3, maxLen + 1));
}

function parseDiffFilePath(headerLine: string): string {
  const match = headerLine.match(/^diff --git a\/(.+?) b\/(.+)$/);
  return match ? match[2] : headerLine.replace(/^diff --git\s*/, "").trim();
}

/**
 * Convert raw `git show --stat --patch <hash>` output into structured Markdown
 * with syntax-highlighted fenced `diff` blocks per file.
 */
export function formatCommitDiffAsMarkdown(raw: string): string {
  const normalized = raw.replace(/\r\n/g, "\n").trim();
  if (!normalized) return "";

  const diffStart = normalized.search(/^diff --git /m);
  const headerPart = diffStart >= 0 ? normalized.slice(0, diffStart).trimEnd() : normalized;
  const diffsPart = diffStart >= 0 ? normalized.slice(diffStart) : "";

  const out: string[] = [];

  if (headerPart) {
    const lines = headerPart.split("\n");
    let commitHash = "";
    let author = "";
    let date = "";
    let i = 0;

    while (i < lines.length && lines[i].trim() !== "") {
      const line = lines[i];
      if (line.startsWith("commit ")) {
        commitHash = line.slice("commit ".length).trim().split(/\s+/)[0];
      } else if (line.startsWith("Author:")) {
        author = line.slice("Author:".length).trim();
      } else if (line.startsWith("Date:")) {
        date = line.slice("Date:".length).trim();
      }
      i += 1;
    }

    const rest = lines.slice(i).join("\n").trim();
    const statSep = rest.lastIndexOf("\n---\n");
    const messageBody = statSep >= 0 ? rest.slice(0, statSep).trim() : rest;
    const statBlock = statSep >= 0 ? rest.slice(statSep + 5).trim() : "";

    const msgLines = messageBody
      .split("\n")
      .map((l) => l.replace(/^ {4}/, ""));
    const subject = msgLines[0]?.trim() ?? "";
    const extraBody = msgLines.slice(1).join("\n").trim();

    if (commitHash || subject) {
      const shortHash = commitHash ? `\`${commitHash.slice(0, 7)}\`` : "";
      const heading = [shortHash, subject].filter(Boolean).join(" — ");
      out.push(`## ${heading}`);
    }

    const meta: string[] = [];
    if (author) meta.push(`- **Author:** ${author}`);
    if (date) meta.push(`- **Date:** ${date}`);
    if (commitHash) meta.push(`- **Commit:** \`${commitHash}\``);
    if (meta.length > 0) out.push(meta.join("\n"));

    if (extraBody) {
      out.push(extraBody);
    }

    if (statBlock) {
      const fence = fenceForContent(statBlock);
      out.push(`### Files Changed\n\n${fence}text\n${statBlock}\n${fence}`);
    }
  }

  if (diffsPart) {
    const sections = diffsPart
      .split(/(?=^diff --git )/m)
      .map((s) => s.trimEnd())
      .filter(Boolean);

    for (const section of sections) {
      const firstLine = section.split("\n", 1)[0] ?? "";
      const filePath = parseDiffFilePath(firstLine);
      const fence = fenceForContent(section);
      out.push(`### \`${filePath}\`\n\n${fence}diff\n${section}\n${fence}`);
    }
  }

  return out.join("\n\n");
}
