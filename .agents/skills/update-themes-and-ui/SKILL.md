---
name: update-themes-and-ui
description: >-
  Use this skill when adding or editing themes, Settings options, Dual-Pane vs
  Single-Pane layout behavior, ContextMenu items/submenus, or toast/error
  notification UI in Linux Xplorar.
---

# Update Themes, Layout & UI Controls

## 1. Adding or Modifying a Theme

1. Add the `ThemeId` union member in `src/types/vfs.ts`.
2. Add metadata & 3 preview swatches `[background, surface, accent]` in `THEME_OPTIONS` inside `src/lib/themes.ts`.
3. Add a `:root[data-theme="<id>"]` block in `src/index.css` overriding:
   - `color-scheme` (`dark` or `light`)
   - `--color-zinc-950` through `--color-zinc-100`
   - `--color-amber-500` through `--color-amber-100`
   - `--scrollbar-track`, `--scrollbar-thumb`, `--scrollbar-thumb-hover`
4. If it is a **light** theme:
   - Add it to the `isLight` check in `applyThemeToDocument()` (`src/lib/themes.ts`).
   - Add `:root[data-theme="<id>"] .text-zinc-950 { color: #ffffff; }` and tuned `.hljs-*` overrides in `src/index.css`.
5. Update `src/lib/themes.test.ts` to cover the new theme ID.

## 2. Dual-Pane & Single-Pane Layout

- Always read `config.dual_pane ?? true`.
- Never destroy the hidden pane's state when toggling single-pane mode — keep both `panes.left` and `panes.right` inside `useXplorarStore`.
- In `CenterToolbar.tsx` and `ContextMenu.tsx`:
  - `dualPane === true`: Copy/Move operate pane-to-pane (`transferToOtherPane`), Swap is visible.
  - `dualPane === false`: Copy/Cut/Paste operate via clipboard, Swap is hidden.

## 3. Right-Click Context Menu (`src/components/pane/ContextMenu.tsx`)

- Keep the menu viewport-safe (`max-h-[calc(100vh-16px)] overflow-y-auto` + clamped `left`/`top` in `useLayoutEffect`).
- Group related actions with dividers and icons; place secondary choices in hover submenus (`Open with ▸`, `Mark ▸`).
- Always respect `isInArchive` (`entry.uri.startsWith("archive://")`) and hide local-only mutating actions inside archives.
- Close on `Escape` and outside `mousedown`.

## 4. Notifications & Errors

- Transient errors (opening a file, expanding a child folder/archive, copy/move/rename failure): call `pushToast("error", ...)` only — auto-dismisses after 4.5s with an `×` button.
- Inline `pane.error` banner: set **only** when `path === pane.rootPath`, and always keep its `×` dismiss button.

## 5. Verification

- Run `bash .agents/skills/verify-and-release/scripts/verify.sh`.
- Update `README.md` if adding/removing visible themes, shortcuts, or menu actions.
