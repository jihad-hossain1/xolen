#!/usr/bin/env python3
"""Patch Tauri-generated AndroidManifest.xml and MainActivity.kt for XOLEN."""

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
    '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
    '<uses-permission android:name="android.permission.REQUEST_DELETE_PACKAGES" />',
    '<uses-permission android:name="android.permission.QUERY_ALL_PACKAGES" />',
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

    # Ensure soft keyboard resizes the WebView so bottom toolbars (e.g. AndroidTerminalDock) stay above the keyboard
    def add_activity_attr(match: re.Match) -> str:
        tag = match.group(0)
        if re.search(r'android:windowSoftInputMode="[^"]*"', tag):
            tag = re.sub(
                r'android:windowSoftInputMode="[^"]*"',
                'android:windowSoftInputMode="adjustResize"',
                tag,
                count=1,
            )
        else:
            tag = tag[:-1] + ' android:windowSoftInputMode="adjustResize">'
        return tag

    text = re.sub(r"<activity\b[^>]*>", add_activity_attr, text, count=1)
    manifest_path.write_text(text, encoding="utf-8")
    print(f"Patched {manifest_path}")


def patch_file_paths(android_root: pathlib.Path) -> None:
    fp_path = android_root / "app" / "src" / "main" / "res" / "xml" / "file_paths.xml"
    if not fp_path.exists():
        return
    text = fp_path.read_text(encoding="utf-8")
    if "<root-path" in text:
        print(f"file_paths.xml already patched: {fp_path}")
        return
    text = text.replace(
        "</paths>",
        '  <root-path name="root_files" path="." />\n</paths>',
        1,
    )
    fp_path.write_text(text, encoding="utf-8")
    print(f"Patched {fp_path}")


def patch_proguard(android_root: pathlib.Path) -> None:
    pg_path = android_root / "app" / "proguard-rules.pro"
    if not pg_path.exists():
        return
    rule = (
        "\n# Keep JS bridge methods for Android APK installer\n"
        "-keepattributes JavascriptInterface\n"
        "-keepclassmembers class * {\n"
        "    @android.webkit.JavascriptInterface <methods>;\n"
        "}\n"
    )
    text = pg_path.read_text(encoding="utf-8")
    if "@android.webkit.JavascriptInterface" in text:
        print(f"proguard-rules.pro already patched: {pg_path}")
        return
    pg_path.write_text(text + rule, encoding="utf-8")
    print(f"Patched {pg_path}")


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
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class XolenAndroidBridge(private val activity: MainActivity) {{
  @JavascriptInterface
  fun installApk(path: String): String {{
    return try {{
      val file = File(path)
      if (!file.exists()) {{
        return "File not found: $path"
      }}
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !activity.packageManager.canRequestPackageInstalls()) {{
        activity.runOnUiThread {{
          val permIntent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {{
            data = Uri.parse("package:${{activity.packageName}}")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          }}
          activity.startActivity(permIntent)
        }}
        return "permission_required"
      }}
      val uri = FileProvider.getUriForFile(activity, "${{activity.packageName}}.fileprovider", file)
      activity.runOnUiThread {{
        val installIntent = Intent(Intent.ACTION_VIEW).apply {{
          setDataAndType(uri, "application/vnd.android.package-archive")
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }}
        activity.startActivity(installIntent)
      }}
      ""
    }} catch (e: Exception) {{
      e.message ?: "Failed to launch APK installer"
    }}
  }}

  @JavascriptInterface
  fun listInstalledApps(includeSystem: Boolean): String {{
    return try {{
      val pm = activity.packageManager
      val arr = JSONArray()
      @Suppress("DEPRECATION")
      val pkgs = pm.getInstalledPackages(0)
      for (pkg in pkgs) {{
        val appInfo = pkg.applicationInfo ?: continue
        val isSys = (appInfo.flags and ApplicationInfo.FLAG_SYSTEM) != 0
        if (!includeSystem && isSys) continue
        val label = pm.getApplicationLabel(appInfo)?.toString()?.trim()
        val obj = JSONObject()
        obj.put("id", pkg.packageName)
        obj.put("name", if (!label.isNullOrEmpty()) label else pkg.packageName)
        obj.put("version", pkg.versionName ?: "")
        obj.put("path", appInfo.sourceDir ?: "")
        obj.put("comment", pkg.packageName)
        obj.put("is_system", isSys)
        arr.put(obj)
      }}
      arr.toString()
    }} catch (e: Exception) {{
      "[]"
    }}
  }}

  @JavascriptInterface
  fun launchApp(packageName: String): String {{
    return try {{
      val intent = activity.packageManager.getLaunchIntentForPackage(packageName)
        ?: return "No launchable activity for $packageName"
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      activity.runOnUiThread {{
        activity.startActivity(intent)
      }}
      ""
    }} catch (e: Exception) {{
      e.message ?: "Failed to launch $packageName"
    }}
  }}

  @JavascriptInterface
  fun uninstallApp(packageName: String): String {{
    return try {{
      val intent = Intent(Intent.ACTION_DELETE, Uri.parse("package:$packageName")).apply {{
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      }}
      activity.runOnUiThread {{
        activity.startActivity(intent)
      }}
      ""
    }} catch (e: Exception) {{
      e.message ?: "Failed to open uninstall dialog for $packageName"
    }}
  }}
}}

class MainActivity : TauriActivity() {{
  override fun onWebViewCreate(webView: WebView) {{
    super.onWebViewCreate(webView)
    webView.addJavascriptInterface(XolenAndroidBridge(this), "XolenAndroid")
  }}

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
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime())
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
    patch_file_paths(android_root)
    patch_proguard(android_root)
    patch_main_activity(android_root)


if __name__ == "__main__":
    main()
