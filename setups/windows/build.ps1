[CmdletBinding()]
param(
    [string]$OutDir = "dist-windows",
    [switch]$SkipTests,
    [switch]$PortableOnly
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
Push-Location $RootDir

try {
    function Assert-Command {
        param([string]$Name, [string]$Hint)
        if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
            throw "Required tool '$Name' was not found in PATH. $Hint"
        }
    }

    function Invoke-Checked {
        param([string]$Command, [string[]]$Arguments)
        & $Command @Arguments
        if ($LASTEXITCODE -ne 0) {
            throw "Command failed with exit code ${LASTEXITCODE}: $Command $($Arguments -join ' ')"
        }
    }

    Assert-Command "node" "Install Node.js 22+."
    Assert-Command "npm" "Install Node.js / npm."
    Assert-Command "cargo" "Install Rust via rustup (https://rustup.rs)."
    Assert-Command "rustup" "Install rustup (https://rustup.rs)."

    $Pkg = Get-Content -Raw -Path (Join-Path $RootDir "package.json") | ConvertFrom-Json
    $Version = $Pkg.version.Trim()
    if ([string]::IsNullOrWhiteSpace($Version)) {
        throw "Failed to read version from package.json"
    }

    Write-Host "==> Building Linux Xplorar v$Version for Windows (x86_64-pc-windows-msvc)"

    $InstalledTargets = & rustup target list --installed
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to query installed rustup targets."
    }
    if (-not ($InstalledTargets -contains "x86_64-pc-windows-msvc")) {
        Write-Host "==> Adding Rust target x86_64-pc-windows-msvc"
        Invoke-Checked "rustup" @("target", "add", "x86_64-pc-windows-msvc")
    }

    if (-not (Test-Path (Join-Path $RootDir "node_modules"))) {
        Write-Host "==> Installing frontend dependencies (npm ci)"
        Invoke-Checked "npm" @("ci")
    }

    if (-not $SkipTests) {
        Write-Host "==> Running frontend build & tests"
        Invoke-Checked "npm" @("run", "build")
        Invoke-Checked "npm" @("test")
        Write-Host "==> Running Rust core tests"
        Invoke-Checked "cargo" @("test", "-p", "xplorar-core")
    }

    $WindowsConf = Join-Path $RootDir "src-tauri\tauri.windows.conf.json"

    if ($PortableOnly) {
        Write-Host "==> Building optimized portable Windows executable"
        Invoke-Checked "npx" @("tauri", "build", "--target", "x86_64-pc-windows-msvc", "--no-bundle")
    } else {
        Write-Host "==> Building optimized Windows executable and offline MSI + NSIS installers (with bundled WebView2)"
        Invoke-Checked "npx" @("tauri", "build", "--target", "x86_64-pc-windows-msvc", "--bundles", "msi,nsis", "--config", $WindowsConf)
    }

    $CargoTargetDir = if (-not [string]::IsNullOrWhiteSpace($env:CARGO_TARGET_DIR)) {
        $env:CARGO_TARGET_DIR
    } else {
        Join-Path $RootDir "target"
    }
    $TargetReleaseDir = Join-Path $CargoTargetDir "x86_64-pc-windows-msvc\release"
    $ExePath = Join-Path $TargetReleaseDir "linux-xplorar.exe"
    if (-not (Test-Path $ExePath)) {
        throw "Expected built executable not found at $ExePath"
    }

    $ResolvedOutDir = if ([System.IO.Path]::IsPathRooted($OutDir)) {
        $OutDir
    } else {
        Join-Path $RootDir $OutDir
    }
    New-Item -ItemType Directory -Force -Path $ResolvedOutDir | Out-Null

    # Stage portable ZIP contents (executable + README.txt)
    $PortableStage = Join-Path $ResolvedOutDir "_portable_stage"
    if (Test-Path $PortableStage) {
        Remove-Item -Recurse -Force $PortableStage
    }
    New-Item -ItemType Directory -Force -Path $PortableStage | Out-Null
    Copy-Item -Force -Path $ExePath -Destination (Join-Path $PortableStage "linux-xplorar.exe")

    $ReadmeContent = @"
Linux Xplorar v$Version — Windows x64 Portable
===============================================

How to run:
  Double-click linux-xplorar.exe (no installation required).

Requirements:
  Microsoft Edge WebView2 Runtime (preinstalled on Windows 11 and updated Windows 10).
  If you are on an offline PC without WebView2, use the .msi installer instead —
  it bundles the offline WebView2 installer automatically.

Data & settings:
  Configuration and vault data are stored in your user profile (%APPDATA%\linux-xplorar).
"@
    Set-Content -Path (Join-Path $PortableStage "README.txt") -Value $ReadmeContent -Encoding UTF8

    $PortableZip = Join-Path $ResolvedOutDir "linux-xplorar-v$Version-windows-x64-portable.zip"
    if (Test-Path $PortableZip) {
        Remove-Item -Force $PortableZip
    }
    Compress-Archive -Path (Join-Path $PortableStage "*") -DestinationPath $PortableZip -CompressionLevel Optimal -Force
    Remove-Item -Recurse -Force $PortableStage
    Write-Host "==> Created portable archive: $PortableZip"

    if (-not $PortableOnly) {
        $MsiDir = Join-Path $TargetReleaseDir "bundle\msi"
        $MsiFile = Get-ChildItem -Path $MsiDir -Filter "*.msi" -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if (-not $MsiFile) {
            throw "MSI installer (*.msi) not found under $MsiDir"
        }
        $OutMsi = Join-Path $ResolvedOutDir "linux-xplorar-v$Version-windows-x64.msi"
        Copy-Item -Force -Path $MsiFile.FullName -Destination $OutMsi
        Write-Host "==> Created offline MSI installer: $OutMsi"

        $NsisDir = Join-Path $TargetReleaseDir "bundle\nsis"
        $SetupExe = Get-ChildItem -Path $NsisDir -Filter "*-setup.exe" -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if (-not $SetupExe) {
            throw "NSIS installer (*-setup.exe) not found under $NsisDir"
        }
        $OutSetupExe = Join-Path $ResolvedOutDir "linux-xplorar-v$Version-windows-x64-setup.exe"
        Copy-Item -Force -Path $SetupExe.FullName -Destination $OutSetupExe
        Write-Host "==> Created offline NSIS installer: $OutSetupExe"
    }

    Write-Host "==> Windows build complete."
}
finally {
    Pop-Location
}
