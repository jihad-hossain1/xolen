---
name: add-builtin-viewer
description: >-
  Use this skill when adding, modifying, or removing a built-in file viewer or
  media player (Markdown, Text, Hex, Image, PDF, SQLite, Video, Audio) inside
  Linux Xplorar's ViewerModal.
---

# Add or Modify a Built-in File Viewer

## Checklist

1. **Extend `ViewerKind`** in `src/types/vfs.ts`.
2. **Update detection** in `src/store/useViewerStore.ts`:
   - Add file extensions to the appropriate `Set` and return the new `ViewerKind` from `detectViewerKind(entry)`.
3. **Create the viewer component** in `src/components/viewers/<Name>Viewer.tsx`:
   - Handle both local URIs (`file://`) and archive URIs (`archive://`). If read/write isn't supported for archives, show a clear `Read-only` badge and disable Save.
   - Use `ipc.readText` / `ipc.readHexChunk` / `ipc.readBase64` for archive-safe reads, and `ipc.assetUrl(entry.path)` for local media/image streaming.
   - Use Tailwind theme tokens (`zinc-*`, `amber-*`) and CSS variables from `src/index.css` so all 7 themes (including light themes) stay legible.
   - Avoid `dangerouslySetInnerHTML` for untrusted file content — prefer safe React renderers (like `react-markdown`).
   - Support `Escape` dismissal (already handled by `ViewerModal.tsx`).
4. **Register in `ViewerModal.tsx`**:
   - Render the component for its `kind`.
   - Add a header switcher button when relevant (e.g., Markdown ↔ Text ↔ Hex).
5. **Register in `ContextMenu.tsx`**:
   - Add an entry inside the **Open with ▸ Built-in Viewers** submenu so users can force-open files with the viewer regardless of extension.
6. **Add tests & verify**:
   - Put pure parsing/formatting helpers in `src/lib/<viewer>.ts` with unit tests in `src/lib/<viewer>.test.ts`.
   - Update `README.md` under **Built-in Viewers & Media Players**.
   - Run `bash .agents/skills/verify-and-release/scripts/verify.sh`.
