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
    # Note: Tauri's generated manifest sets android:usesCleartextTraffic="${usesCleartextTraffic}",
    # which defaults to "false" in release builds — force it to "true" for both debug and release.
    def add_app_attr(match: re.Match) -> str:
        tag = match.group(0)
        if re.search(r'android:usesCleartextTraffic="[^"]*"', tag):
            tag = re.sub(
                r'android:usesCleartextTraffic="[^"]*"',
                'android:usesCleartextTraffic="true"',
                tag,
                count=1,
            )
        else:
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
    pkg_match = re.search(r"^package\s+([^\s]+)", text, flags=re.MULTILINE)
    if not pkg_match:
        print(f"Could not detect package in {kt_path}; skipping.")
        return
    pkg_name = pkg_match.group(1)

    desired = f"""package {pkg_name}

import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {{
  override fun onCreate(savedInstanceState: Bundle?) {{
    super.onCreate(savedInstanceState)
    // Keep WebView cleanly between status bar and navigation bar (no edge-to-edge overlap)
    WindowCompat.setDecorFitsSystemWindows(window, true)
    val isNight = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES
    val barColor = if (isNight) Color.parseColor("#18181b") else Color.parseColor("#f4f6f9")
    val insetsController = WindowCompat.getInsetsController(window, window.decorView)
    insetsController.isAppearanceLightStatusBars = !isNight
    insetsController.isAppearanceLightNavigationBars = !isNight
    @Suppress("DEPRECATION")
    window.statusBarColor = barColor
    @Suppress("DEPRECATION")
    window.navigationBarColor = barColor
    val content = findViewById<android.view.View>(android.R.id.content)
    content.setBackgroundColor(barColor)
    ViewCompat.setOnApplyWindowInsetsListener(content) {{ v, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      insets
    }}
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && !Environment.isExternalStorageManager()) {{
      try {{
        val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION).apply {{
          data = Uri.parse("package:$packageName")
        }}
        startActivity(intent)
      }} catch (_: Exception) {{
        startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
      }}
    }}
  }}
}}
"""
    if text == desired:
        print(f"MainActivity.kt already patched: {kt_path}")
        return
    kt_path.write_text(desired, encoding="utf-8")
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
