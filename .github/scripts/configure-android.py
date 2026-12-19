#!/usr/bin/env python3
"""Patch Tauri-generated AndroidManifest.xml and MainActivity.kt for Linux Xplorar."""

import pathlib
import re
import sys

PERMISSIONS = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    '<uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />',
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
    '<uses-permission android:name="android.permission.MANAGE_EXTERNAL_STORAGE" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_VIDEO" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_AUDIO" />',
]


def patch_manifest(manifest_path: pathlib.Path) -> None:
    text = manifest_path.read_text(encoding="utf-8")

    # Add missing permissions right before <application
    missing = [p for p in PERMISSIONS if re.search(r'android:name="([^"]+)"', p).group(1) not in text]
    if missing:
        block = "\n    ".join(missing) + "\n\n    "
        text = text.replace("<application", block + "<application", 1)

    # Enable cleartext HTTP (for LAN Web Server, FTP, local WebDAV) & legacy external storage
    def add_app_attr(match: re.Match) -> str:
        tag = match.group(0)
        if "android:usesCleartextTraffic=" not in tag:
            tag = tag[:-1] + ' android:usesCleartextTraffic="true">'
        if "android:requestLegacyExternalStorage=" not in tag:
            tag = tag[:-1] + ' android:requestLegacyExternalStorage="true">'
        return tag

    text = re.sub(r"<application\b[^>]*>", add_app_attr, text, count=1)
    manifest_path.write_text(text, encoding="utf-8")
    print(f"Patched {manifest_path}")


def patch_main_activity(android_root: pathlib.Path) -> None:
    candidates = list(android_root.glob("app/src/main/java/**/MainActivity.kt"))
    if not candidates:
        print("MainActivity.kt not found; skipping permission prompt injection.")
        return

    kt_path = candidates[0]
    text = kt_path.read_text(encoding="utf-8")
    if "ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION" in text:
        print(f"MainActivity.kt already patched: {kt_path}")
        return

    imports = (
        "import android.content.Intent\n"
        "import android.net.Uri\n"
        "import android.os.Build\n"
        "import android.os.Bundle\n"
        "import android.os.Environment\n"
        "import android.provider.Settings\n"
    )
    text = re.sub(r"(package\s+[^\n]+\n)", r"\1\n" + imports + "\n", text, count=1)

    on_create = """
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !Environment.isExternalStorageManager()) {
      try {
        val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION).apply {
          data = Uri.parse("package:$packageName")
        }
        startActivity(intent)
      } catch (_: Exception) {
        startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
      }
    }
  }
"""
    # Replace empty class body or append inside class body
    if re.search(r"class\s+MainActivity\s*:\s*TauriActivity\(\)\s*\{\s*\}", text):
        text = re.sub(
            r"class\s+MainActivity\s*:\s*TauriActivity\(\)\s*\{\s*\}",
            "class MainActivity : TauriActivity() {\n" + on_create + "}",
            text,
            count=1,
        )
    elif re.search(r"class\s+MainActivity\s*:\s*TauriActivity\(\)", text) and "override fun onCreate" not in text:
        text = text.replace(
            "class MainActivity : TauriActivity()",
            "class MainActivity : TauriActivity() {\n" + on_create + "}",
            1,
        )

    kt_path.write_text(text, encoding="utf-8")
    print(f"Patched {kt_path}")


def main() -> None:
    android_root = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "src-tauri/gen/android")
    manifest = android_root / "app" / "src" / "main" / "AndroidManifest.xml"
    if not manifest.exists():
        raise SystemExit(f"AndroidManifest.xml not found at {manifest}")
    patch_manifest(manifest)
    patch_main_activity(android_root)


if __name__ == "__main__":
    main()
