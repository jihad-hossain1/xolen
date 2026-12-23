[CmdletBinding()]
param(
    [string]$OutDir = "dist-android",
    [switch]$DebugBuild
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
Push-Location $RootDir

try {
    function Invoke-Checked {
        param([string]$Command, [string[]]$Arguments)
        & $Command @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "Command failed with exit code ${LASTEXITCODE}: $Command $($Arguments -join ' ')"
        }
    }

    $SdkRoot = $env:ANDROID_HOME
    if ([string]::IsNullOrWhiteSpace($SdkRoot)) { $SdkRoot = $env:ANDROID_SDK_ROOT }
    if ([string]::IsNullOrWhiteSpace($SdkRoot)) { $SdkRoot = Join-Path $env:LOCALAPPDATA "Android\Sdk" }
    if (-not (Test-Path $SdkRoot)) {
        throw "Android SDK not found at '$SdkRoot'. Run setups/android/setup.ps1 first."
    }

    $NdkPath = if ($env:NDK_HOME) { $env:NDK_HOME } else { Join-Path $SdkRoot "ndk\26.3.11579264" }
    $env:ANDROID_HOME = $SdkRoot
    $env:ANDROID_SDK_ROOT = $SdkRoot
    $env:NDK_HOME = $NdkPath
    $env:ANDROID_NDK_ROOT = $NdkPath
    $env:Path = "$(Join-Path $SdkRoot 'platform-tools');$env:Path"

    $BuildTools = Join-Path $SdkRoot "build-tools\34.0.0"
    $ZipAlign = Join-Path $BuildTools "zipalign.exe"
    $ApkSigner = Join-Path $BuildTools "apksigner.bat"
    if (-not (Test-Path $ZipAlign) -or -not (Test-Path $ApkSigner)) {
        throw "build-tools;34.0.0 (zipalign.exe/apksigner.bat) not found under $BuildTools."
    }

    if (-not (Test-Path (Join-Path $RootDir "node_modules"))) {
        Invoke-Checked "npm" @("ci")
    }
    if (-not (Test-Path (Join-Path $RootDir "src-tauri\gen\android"))) {
        Invoke-Checked "npx" @("tauri", "android", "init", "--ci", "--skip-targets-install")
    }

    Invoke-Checked "npx" @("tauri", "icon", "src-tauri/icons/icon.png")
    $PythonCmd = if (Get-Command python3 -ErrorAction SilentlyContinue) { "python3" } else { "python" }
    Invoke-Checked $PythonCmd @(".github/scripts/configure-android.py", "src-tauri/gen/android")

    $Pkg = Get-Content -Raw -Path (Join-Path $RootDir "package.json") | ConvertFrom-Json
    $Version = $Pkg.version.Trim()

    $ResolvedOutDir = if ([System.IO.Path]::IsPathRooted($OutDir)) { $OutDir } else { Join-Path $RootDir $OutDir }
    New-Item -ItemType Directory -Force -Path $ResolvedOutDir | Out-Null

    if ($DebugBuild) {
        Write-Host "==> Building Android debug APK (aarch64)"
        Invoke-Checked "npx" @("tauri", "android", "build", "--apk", "--debug", "--target", "aarch64")
        $RawApk = Get-ChildItem -Path (Join-Path $RootDir "src-tauri\gen\android\app\build\outputs\apk") -Recurse -Filter "*.apk" |
                  Sort-Object FullName | Select-Object -First 1
        if (-not $RawApk) { throw "No debug APK found." }
        $OutApk = Join-Path $ResolvedOutDir "xolen-v$Version-android-arm64-debug.apk"
        Copy-Item -Force -Path $RawApk.FullName -Destination $OutApk
        Write-Host "==> Created debug APK: $OutApk"
        return
    }

    Write-Host "==> Building Android release APK (aarch64)"
    Invoke-Checked "npx" @("tauri", "android", "build", "--apk", "--target", "aarch64")

    $RawApk = Get-ChildItem -Path (Join-Path $RootDir "src-tauri\gen\android\app\build\outputs\apk") -Recurse -Filter "*.apk" |
              Sort-Object FullName | Select-Object -First 1
    if (-not $RawApk) { throw "No release APK found." }

    $AlignedApk = Join-Path $env:TEMP "xolen-aligned-$([guid]::NewGuid()).apk"
    $TempKeystore = $null
    try {
        Invoke-Checked $ZipAlign @("-f", "-p", "4", $RawApk.FullName, $AlignedApk)

        if (-not [string]::IsNullOrWhiteSpace($env:ANDROID_KEYSTORE_PATH) -and (Test-Path $env:ANDROID_KEYSTORE_PATH)) {
            $OutApk = Join-Path $ResolvedOutDir "xolen-v$Version-android-arm64.apk"
            Invoke-Checked $ApkSigner @(
                "sign", "--v1-signing-enabled", "true", "--v2-signing-enabled", "true",
                "--ks", $env:ANDROID_KEYSTORE_PATH,
                "--ks-pass", "env:ANDROID_KEYSTORE_PASSWORD",
                "--ks-key-alias", $env:ANDROID_KEY_ALIAS,
                "--key-pass", "env:ANDROID_KEY_PASSWORD",
                "--out", $OutApk, $AlignedApk
            )
        } elseif (-not [string]::IsNullOrWhiteSpace($env:ANDROID_KEYSTORE_BASE64)) {
            $TempKeystore = Join-Path $env:TEMP "release-$([guid]::NewGuid()).keystore"
            [System.IO.File]::WriteAllBytes($TempKeystore, [System.Convert]::FromBase64String($env:ANDROID_KEYSTORE_BASE64))
            $OutApk = Join-Path $ResolvedOutDir "xolen-v$Version-android-arm64.apk"
            Invoke-Checked $ApkSigner @(
                "sign", "--v1-signing-enabled", "true", "--v2-signing-enabled", "true",
                "--ks", $TempKeystore,
                "--ks-pass", "env:ANDROID_KEYSTORE_PASSWORD",
                "--ks-key-alias", $env:ANDROID_KEY_ALIAS,
                "--key-pass", "env:ANDROID_KEY_PASSWORD",
                "--out", $OutApk, $AlignedApk
            )
        } else {
            $AndroidDotDir = Join-Path $env:USERPROFILE ".android"
            $DebugKs = Join-Path $AndroidDotDir "debug.keystore"
            if (-not (Test-Path $DebugKs)) {
                New-Item -ItemType Directory -Force -Path $AndroidDotDir | Out-Null
                Invoke-Checked "keytool" @(
                    "-genkeypair", "-v",
                    "-keystore", $DebugKs,
                    "-storepass", "android",
                    "-alias", "androiddebugkey",
                    "-keypass", "android",
                    "-keyalg", "RSA",
                    "-keysize", "2048",
                    "-validity", "10000",
                    "-dname", "CN=Android Debug,O=Android,C=US"
                )
            }
            $OutApk = Join-Path $ResolvedOutDir "xolen-v$Version-android-arm64-devsigned.apk"
            Invoke-Checked $ApkSigner @(
                "sign", "--v1-signing-enabled", "true", "--v2-signing-enabled", "true",
                "--ks", $DebugKs,
                "--ks-pass", "pass:android",
                "--ks-key-alias", "androiddebugkey",
                "--key-pass", "pass:android",
                "--out", $OutApk, $AlignedApk
            )
        }

        Invoke-Checked $ApkSigner @("verify", "--print-certs", $OutApk)
        Write-Host "==> Created signed APK: $OutApk"
    }
    finally {
        if (Test-Path $AlignedApk) { Remove-Item -Force $AlignedApk }
        if ($TempKeystore -and (Test-Path $TempKeystore)) { Remove-Item -Force $TempKeystore }
    }
}
finally {
    Pop-Location
}
