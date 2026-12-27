#!/usr/bin/env python3
"""Generate or update XOLEN's `latest.json` auto-update manifest with SHA-256 checksums.

Usage:
  python3 .github/scripts/update-release-manifest.py \\
    --version 1.2.3 \\
    --artifacts-dir ./release-assets \\
    --output ./latest.json \\
    --repo jihad-hossain1/linux_xplorar \\
    [--notes-file ./RELEASE_NOTES.md] \\
    [--existing ./existing-latest.json]
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
from pathlib import Path


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def classify_asset_keys(name: str) -> list[str]:
    lower = name.lower()
    keys: list[str] = []
    arch = "aarch64" if ("arm64" in lower or "aarch64" in lower) else "x86_64"

    if lower.endswith(".appimage"):
        keys.extend([f"linux-{arch}-appimage", "appimage", f"linux-{arch}"])
    elif lower.endswith(".deb"):
        keys.extend([f"linux-{arch}-deb", "deb"])
    elif lower.endswith(".rpm"):
        keys.extend([f"linux-{arch}-rpm", "rpm"])
    elif lower.endswith("portable.zip"):
        keys.extend([f"windows-{arch}-windows-portable", "windows-portable"])
    elif lower.endswith("setup-light.exe"):
        keys.extend([f"windows-{arch}-windows-installer", "windows-installer", f"windows-{arch}"])
    elif lower.endswith("-setup.exe"):
        keys.extend([f"windows-{arch}-windows-installer", "windows-installer"])
    elif lower.endswith(".msi"):
        keys.append(f"windows-{arch}-msi")
    elif lower.endswith(".apk") and "devsigned" not in lower:
        keys.extend([f"android-{arch}-android-apk", "android-apk", f"android-{arch}"])
    return keys


def main() -> int:
    parser = argparse.ArgumentParser(description="Build/merge XOLEN latest.json update manifest.")
    parser.add_argument("--version", required=True, help="Release version (with or without leading v).")
    parser.add_argument("--artifacts-dir", required=True, type=Path, help="Directory containing release binaries.")
    parser.add_argument("--output", required=True, type=Path, help="Path to write latest.json.")
    parser.add_argument("--repo", default="jihad-hossain1/linux_xplorar", help="GitHub owner/repo.")
    parser.add_argument("--notes-file", type=Path, default=None, help="Optional markdown release notes file.")
    parser.add_argument("--existing", type=Path, default=None, help="Optional existing latest.json to merge into.")
    args = parser.parse_args()

    version = args.version.strip().lstrip("vV")
    tag = f"v{version}"
    base_url = f"https://github.com/{args.repo}/releases/download/{tag}"

    platforms: dict[str, dict] = {}
    notes = ""
    if args.existing and args.existing.exists():
        prev = json.loads(args.existing.read_text(encoding="utf-8"))
        if prev.get("version") == version and isinstance(prev.get("platforms"), dict):
            platforms.update(prev["platforms"])
            notes = str(prev.get("notes", ""))

    if args.notes_file and args.notes_file.exists():
        notes = args.notes_file.read_text(encoding="utf-8").strip()

    if not args.artifacts_dir.is_dir():
        raise SystemExit(f"Artifacts directory does not exist: {args.artifacts_dir}")

    for path in sorted(args.artifacts_dir.iterdir()):
        if not path.is_file() or path.name == "latest.json":
            continue
        keys = classify_asset_keys(path.name)
        if not keys:
            continue
        sig_path = path.with_name(f"{path.name}.sig")
        signature = sig_path.read_text(encoding="utf-8").strip() if sig_path.exists() else None
        entry = {
            "name": path.name,
            "url": f"{base_url}/{path.name}",
            "size": path.stat().st_size,
            "sha256": sha256_file(path),
            "signature": signature,
        }
        for key in keys:
            # Prefer setup-light.exe over offline -setup.exe if both exist
            existing = platforms.get(key)
            if (
                existing
                and existing.get("name", "").lower().endswith("setup-light.exe")
                and path.name.lower().endswith("-setup.exe")
                and not path.name.lower().endswith("setup-light.exe")
            ):
                continue
            platforms[key] = entry

    manifest = {
        "version": version,
        "notes": notes,
        "published_at": dt.datetime.now(dt.timezone.utc).isoformat().replace("+00:00", "Z"),
        "release_url": f"https://github.com/{args.repo}/releases/tag/{tag}",
        "platforms": platforms,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {args.output} with {len(platforms)} platform key(s) for {tag}.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
