[CmdletBinding()]
param(
    [switch]$SkipWinget,
    [switch]$SkipNpm
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
Push-Location $RootDir

try {
    function Refresh-Path {
        $MachinePath = [System.Environment]::GetEnvironmentVariable("Path", "Machine")
        $UserPath = [System.Environment]::GetEnvironmentVariable("Path", "User")
        $CargoBin = Join-Path $env:USERPROFILE ".cargo\bin"
        $NsisDir = "${env:ProgramFiles(x86)}\NSIS"
        $env:Path = (@($CargoBin, $NsisDir, $UserPath, $MachinePath) | Where-Object { $_ }) -join ";"
    }

    function Install-WingetPackage {
        param(
            [string]$Id,
            [string]$Name,
            [string[]]$ExtraArgs = @()
        )
        Write-Host "==> Ensuring $Name ($Id) via winget"
        $Args = @("install", "--id", $Id, "-e", "--accept-package-agreements", "--accept-source-agreements") + $ExtraArgs
        & winget @Args
        # winget returns 0 on install, or non-zero if already installed/no upgrade; we verify commands below.
    }

    if (-not $SkipWinget) {
        if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
            throw "winget was not found. Install Node.js 22+, Rustup, VS 2022 C++ Build Tools, WebView2, and NSIS manually (see setups/windows/README.md)."
        }

        Install-WingetPackage -Id "OpenJS.NodeJS.LTS" -Name "Node.js LTS"
        Install-WingetPackage -Id "Rustlang.Rustup" -Name "Rustup"
        Install-WingetPackage -Id "Microsoft.EdgeWebView2Runtime" -Name "WebView2 Runtime"
        Install-WingetPackage -Id "NSIS.NSIS" -Name "NSIS"
        Install-WingetPackage -Id "Microsoft.VisualStudio.2022.BuildTools" -Name "Visual Studio 2022 C++ Build Tools" -ExtraArgs @(
            "--override", "--quiet --wait --norestart --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
        )
        Refresh-Path
    }

    foreach ($cmd in @("node", "npm", "rustup", "cargo")) {
        if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
            throw "Required command '$cmd' is not on PATH yet. Open a new PowerShell window and re-run."
        }
    }

    Write-Host "==> Ensuring Rust stable toolchain & x86_64-pc-windows-msvc target"
    & rustup toolchain install stable
    & rustup default stable
    & rustup target add x86_64-pc-windows-msvc

    if (-not $SkipNpm) {
        Write-Host "==> Installing frontend dependencies (npm ci)"
        & npm ci
        if ($LASTEXITCODE -ne 0) {
            throw "npm ci failed with exit code $LASTEXITCODE"
        }
    }

    Write-Host "==> Windows setup complete. Start dev mode with: powershell -NoProfile -ExecutionPolicy Bypass -File setups/windows/dev.ps1"
}
finally {
    Pop-Location
}
