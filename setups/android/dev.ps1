[CmdletBinding()]
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$TauriArgs
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
Push-Location $RootDir

try {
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

    if (-not (Test-Path (Join-Path $RootDir "node_modules"))) {
        & npm ci
        if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
    }

    if (-not (Test-Path (Join-Path $RootDir "src-tauri\gen\android"))) {
        & npx tauri android init --ci --skip-targets-install
        if ($LASTEXITCODE -ne 0) { throw "tauri android init failed" }
    }

    & npx tauri icon src-tauri/icons/icon.png
    if ($LASTEXITCODE -ne 0) { throw "tauri icon failed" }

    $PythonCmd = if (Get-Command python3 -ErrorAction SilentlyContinue) { "python3" } else { "python" }
    & $PythonCmd .github/scripts/configure-android.py src-tauri/gen/android
    if ($LASTEXITCODE -ne 0) { throw "configure-android.py failed" }

    Write-Host "==> Launching XOLEN on Android device/emulator"
    & npx tauri android dev @TauriArgs
    if ($LASTEXITCODE -ne 0) { throw "tauri android dev exited with code $LASTEXITCODE" }
}
finally {
    Pop-Location
}
