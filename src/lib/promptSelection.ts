/**
 * Returns `[start, end]` selection offsets for the filename stem before the last extension,
 * so typing immediately replaces the base name while preserving the extension.
 * Handles dotfiles (e.g. `.gitignore`), multi-dot names (e.g. `archive.tar.gz`), and plain names.
 */
export function getFilenameStemRange(name: string): [number, number] {
  if (!name) return [0, 0];
  const lastDot = name.lastIndexOf(".");
  if (lastDot <= 0) {
    return [0, name.length];
  }
  return [0, lastDot];
}
