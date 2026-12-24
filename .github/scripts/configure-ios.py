#!/usr/bin/env python3
"""Patch Tauri-generated iOS Info.plist for XOLEN (Files.app sharing + Local Network access)."""

import pathlib
import plistlib
import sys


def find_info_plists(apple_root: pathlib.Path) -> list[pathlib.Path]:
    candidates = sorted(apple_root.glob("*_iOS/Info.plist"))
    if not candidates:
        candidates = [
            p
            for p in sorted(apple_root.rglob("Info.plist"))
            if "DerivedData" not in p.parts and "build" not in p.parts
        ]
    return candidates


def patch_plist(plist_path: pathlib.Path) -> None:
    with plist_path.open("rb") as f:
        data = plistlib.load(f)

    changed = False
    desired = {
        "UIFileSharingEnabled": True,
        "LSSupportsOpeningDocumentsInPlace": True,
        "NSLocalNetworkUsageDescription": (
            "XOLEN uses your local network for SSH, SFTP, FTP, WebDAV, DLNA discovery, "
            "and the embedded LAN Web File Server."
        ),
        "NSBonjourServices": ["_http._tcp", "_ssh._tcp", "_sftp-ssh._tcp"],
    }

    for key, value in desired.items():
        if data.get(key) != value:
            data[key] = value
            changed = True

    if not changed:
        print(f"Info.plist already configured: {plist_path}")
        return

    with plist_path.open("wb") as f:
        plistlib.dump(data, f, fmt=plistlib.FMT_XML, sort_keys=True)
    print(f"Patched {plist_path}")


def main() -> None:
    apple_root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "src-tauri/gen/apple")
    if not apple_root.exists():
        raise SystemExit(f"Apple project directory not found at {apple_root}")
    plists = find_info_plists(apple_root)
    if not plists:
        raise SystemExit(f"No iOS Info.plist found under {apple_root}")
    for p in plists:
        patch_plist(p)


if __name__ == "__main__":
    main()
