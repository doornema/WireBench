$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$checks = [ordered]@{}

$icon = Join-Path $root "src-tauri\icons\icon.ico"
$checks["Tauri Windows icon"] = Test-Path $icon

$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$checks["Visual Studio Installer locator"] = Test-Path $vswhere

$vsPath = $null
if ($checks["Visual Studio Installer locator"]) {
    $vsPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
}
$checks["MSVC x64/x86 component"] = -not [string]::IsNullOrWhiteSpace($vsPath)

foreach ($tool in @("rustc", "cargo", "bun")) {
    $checks["$tool on PATH"] = [bool](Get-Command $tool -ErrorAction SilentlyContinue)
}
foreach ($tool in @("cl.exe", "link.exe", "rc.exe")) {
    $checks["$tool on PATH"] = [bool](Get-Command $tool -ErrorAction SilentlyContinue)
}

Write-Host "`nWirebench Windows build preflight" -ForegroundColor Cyan
foreach ($item in $checks.GetEnumerator()) {
    if ($item.Value) {
        Write-Host ("[OK]   " + $item.Key) -ForegroundColor Green
    } else {
        Write-Host ("[MISS] " + $item.Key) -ForegroundColor Yellow
    }
}

if (-not $checks["Tauri Windows icon"]) {
    throw "Missing src-tauri\icons\icon.ico. Re-extract the full Wirebench archive."
}
if (-not $checks["MSVC x64/x86 component"]) {
    throw "Install the MSVC x64/x86 component from Visual Studio Installer > Desktop development with C++."
}
if (-not ($checks["cl.exe on PATH"] -and $checks["link.exe on PATH"] -and $checks["rc.exe on PATH"])) {
    Write-Warning "Open Developer PowerShell for Visual Studio and run this script again. cl.exe, link.exe and rc.exe must be available."
}
if (-not ($checks["rustc on PATH"] -and $checks["cargo on PATH"] -and $checks["bun on PATH"])) {
    throw "Install/configure Rust and Bun before building."
}

Write-Host "`nPreflight passed. Build with: bun run tauri:build" -ForegroundColor Green
