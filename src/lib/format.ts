export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 100 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDate(ms: number | null): string {
  if (!ms) return "—";
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isWindowsDrivePath(path: string): boolean {
  return /^[A-Za-z]:([\\/]|$)/.test(path);
}

export function parentPath(path: string): string {
  if (!path || path === "/") return "/";
  if (isWindowsDrivePath(path)) {
    const sep = path.includes("\\") ? "\\" : "/";
    const driveRoot = `${path.slice(0, 2)}${sep}`;
    const trimmed = path.replace(/[\\/]+$/, "");
    if (trimmed.length <= 2) return driveRoot;
    const idx = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
    if (idx <= 2) return driveRoot;
    return trimmed.slice(0, idx);
  }
  if (path.startsWith("\\\\")) {
    const trimmed = path.replace(/\\+$/, "");
    const idx = trimmed.lastIndexOf("\\");
    return idx <= 1 ? path : trimmed.slice(0, idx);
  }
  const trimmed = path.endsWith("/") ? path.slice(0, -1) : path;
  const idx = trimmed.lastIndexOf("/");
  return idx <= 0 ? "/" : trimmed.slice(0, idx);
}

export function joinPath(base: string, name: string): string {
  if (base === "/") return `/${name}`;
  if (isWindowsDrivePath(base) || base.startsWith("\\\\")) {
    const sep = base.includes("\\") || !base.includes("/") ? "\\" : "/";
    if (/^[A-Za-z]:[\\/]?$/.test(base)) {
      return `${base.slice(0, 2)}${sep}${name}`;
    }
    return `${base.replace(/[\\/]+$/, "")}${sep}${name}`;
  }
  return `${base.replace(/\/+$/, "")}/${name}`;
}

export function pathBaseName(path: string): string {
  if (!path || path === "/") return "/";
  const trimmed = path.replace(/[\\/]+$/, "");
  if (!trimmed) return "/";
  if (/^[A-Za-z]:$/.test(trimmed)) return `${trimmed}\\`;
  const idx = Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"));
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

export interface PathBreadcrumb {
  label: string;
  path: string;
}

export function splitPathBreadcrumbs(path: string): PathBreadcrumb[] {
  if (!path || path === "/") return [{ label: "/", path: "/" }];

  if (isWindowsDrivePath(path)) {
    const sep = path.includes("\\") || !path.includes("/") ? "\\" : "/";
    const driveRoot = `${path.slice(0, 2)}${sep}`;
    const rest = path.slice(2).replace(/^[\\/]+|[\\/]+$/g, "");
    const crumbs: PathBreadcrumb[] = [{ label: driveRoot, path: driveRoot }];
    if (!rest) return crumbs;
    let acc = driveRoot;
    for (const part of rest.split(/[\\/]+/).filter(Boolean)) {
      acc = acc.endsWith(sep) ? `${acc}${part}` : `${acc}${sep}${part}`;
      crumbs.push({ label: part, path: acc });
    }
    return crumbs;
  }

  const parts = path.split("/").filter(Boolean);
  const crumbs: PathBreadcrumb[] = [{ label: "/", path: "/" }];
  let acc = "";
  for (const part of parts) {
    acc = `${acc}/${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}
