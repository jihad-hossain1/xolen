[CmdletBinding()]
param(
    [switch]$AllTargets,
    [switch]$SkipNpm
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

    if (-not (Get-Command java -ErrorAction SilentlyContinue)) {
        if (Get-Command winget -ErrorAction SilentlyContinue) {
            Write-Host "==> Installing Eclipse Temurin JDK 17 via winget"
            & winget install --id EclipseAdoptium.Temurin.17.JDK -e --accept-package-agreements --accept-source-agreements
        } else {
            throw "Java 17 (JDK) was not found. Install Temurin JDK 17 and re-run."
        }
    }

    $PythonCmd = if (Get-Command python3 -ErrorAction SilentlyContinue) { "python3" }
                 elseif (Get-Command python -ErrorAction SilentlyContinue) { "python" }
                 else { $null }
    if (-not $PythonCmd) {
        if (Get-Command winget -ErrorAction SilentlyContinue) {
            Write-Host "==> Installing Python 3 via winget"
            & winget install --id Python.Python.3.12 -e --accept-package-agreements --accept-source-agreements
            $PythonCmd = "python"
        } else {
            throw "Python 3 is required for .github/scripts/configure-android.py."
        }
    }

    foreach ($cmd in @("node", "npm", "rustup", "cargo")) {
        if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
            throw "Required command '$cmd' not found. Run setups/windows/setup.ps1 first."
        }
    }

    Write-Host "==> Installing Android Rust targets"
    Invoke-Checked "rustup" @("toolchain", "install", "stable")
    Invoke-Checked "rustup" @("target", "add", "aarch64-linux-android")
    if ($AllTargets) {
        Invoke-Checked "rustup" @("target", "add", "armv7-linux-androideabi", "x86_64-linux-android", "i686-linux-android")
    }

    $SdkRoot = $env:ANDROID_HOME
    if ([string]::IsNullOrWhiteSpace($SdkRoot)) { $SdkRoot = $env:ANDROID_SDK_ROOT }
    if ([string]::IsNullOrWhiteSpace($SdkRoot)) {
        $DefaultSdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
        if (Test-Path $DefaultSdk) { $SdkRoot = $DefaultSdk }
    }
    if ([string]::IsNullOrWhiteSpace($SdkRoot) -or -not (Test-Path $SdkRoot)) {
        throw "Android SDK not found. Install Android Studio (or Command-line Tools) at $env:LOCALAPPDATA\Android\Sdk or set ANDROID_HOME."
    }

    $SdkManager = Get-ChildItem -Path (Join-Path $SdkRoot "cmdline-tools") -Recurse -Filter "sdkmanager.bat" -ErrorAction SilentlyContinue |
                  Sort-Object FullName | Select-Object -Last 1
    if (-not $SdkManager) {
        throw "sdkmanager.bat not found under $SdkRoot\cmdline-tools. Install Android SDK Command-line Tools in Android Studio."
    }

    Write-Host "==> Installing Android SDK 34, build-tools;34.0.0, platform-tools, and NDK 26.3.11579264"
    $YesInput = ("y`n" * 20)
    $YesInput | & $SdkManager.FullName --licenses | Out-Null
    Invoke-Checked $SdkManager.FullName @("--install", "platform-tools", "build-tools;34.0.0", "platforms;android-34", "ndk;26.3.11579264")

    $NdkPath = Join-Path $SdkRoot "ndk\26.3.11579264"
    $env:ANDROID_HOME = $SdkRoot
    $env:ANDROID_SDK_ROOT = $SdkRoot
    $env:NDK_HOME = $NdkPath
    $env:ANDROID_NDK_ROOT = $NdkPath

    if (-not $SkipNpm) {
        Write-Host "==> Installing frontend dependencies (npm ci)"
        Invoke-Checked "npm" @("ci")
    }

    if (-not (Test-Path (Join-Path $RootDir "src-tauri\gen\android"))) {
        Write-Host "==> Initializing Tauri Android project"
        Invoke-Checked "npx" @("tauri", "android", "init", "--ci", "--skip-targets-install")
    }

    Write-Host "==> Generating Android launcher icons from src-tauri/icons/icon.png"
    Invoke-Checked "npx" @("tauri", "icon", "src-tauri/icons/icon.png")

    Write-Host "==> Patching AndroidManifest.xml and MainActivity.kt"
    Invoke-Checked $PythonCmd @(".github/scripts/configure-android.py", "src-tauri/gen/android")

    Write-Host ""
    Write-Host "==> Android setup complete!"
    Write-Host "Recommended environment variables:"
    Write-Host "  ANDROID_HOME=$SdkRoot"
    Write-Host "  NDK_HOME=$NdkPath"
}
finally {
    Pop-Location
}
