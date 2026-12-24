import { describe, expect, it } from "vitest";
import { formatCommitDiffAsMarkdown } from "../gitMarkdown";

const SAMPLE_SHOW = `commit f0c2afb74782e6d0e1b2871d3cec32086cd61a4d
Author: jihad <dev@example.com>
Date:   Thu Dec 3 12:20:50 2026 +0600

    feat: remove auto-mute functionality

---
 frontend/src/VideoPlayer.tsx | 4 ++--
 1 file changed, 2 insertions(+), 2 deletions(-)

diff --git a/frontend/src/VideoPlayer.tsx b/frontend/src/VideoPlayer.tsx
index 08c950d..e6f5a07 100644
--- a/frontend/src/VideoPlayer.tsx
+++ b/frontend/src/VideoPlayer.tsx
@@ -1,2 +1,2 @@
-const muted = true;
+const muted = false;
`;

describe("formatCommitDiffAsMarkdown", () => {
  it("formats commit header, stat summary, and diff blocks", () => {
    const md = formatCommitDiffAsMarkdown(SAMPLE_SHOW);
    expect(md).toContain("## `f0c2afb` — feat: remove auto-mute functionality");
    expect(md).toContain("- **Author:** jihad <dev@example.com>");
    expect(md).toContain("### Files Changed");
    expect(md).toContain("### `frontend/src/VideoPlayer.tsx`");
    expect(md).toContain("```diff");
    expect(md).toContain("+const muted = false;");
  });

  it("expands code fence length when diff contains triple backticks", () => {
    const raw = `commit abcdef123456
Author: dev <dev@example.com>
Date:   Thu Dec 3 12:20:50 2026 +0600

    docs: add snippet

diff --git a/README.md b/README.md
+++ b/README.md
@@ -1 +1 @@
+\`\`\`bash
`;
    const md = formatCommitDiffAsMarkdown(raw);
    expect(md).toContain("````diff");
  });
});
