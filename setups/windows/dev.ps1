[CmdletBinding()]
param(
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$TauriArgs
)

$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path))
Push-Location $RootDir

try {
    foreach ($cmd in @("node", "npm", "cargo")) {
        if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
            throw "Required tool '$cmd' was not found. Run setups/windows/setup.ps1 first."
        }
    }

    if (-not (Test-Path (Join-Path $RootDir "node_modules"))) {
        Write-Host "==> Installing frontend dependencies (npm ci)"
        & npm ci
        if ($LASTEXITCODE -ne 0) {
            throw "npm ci failed with exit code $LASTEXITCODE"
        }
    }

    Write-Host "==> Launching Linux Xplorar in Tauri dev mode"
    & npx tauri dev @TauriArgs
    if ($LASTEXITCODE -ne 0) {
        throw "tauri dev exited with code $LASTEXITCODE"
    }
}
finally {
    Pop-Location
}
