$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$package = Get-Content (Join-Path $root "package.json") -Raw | ConvertFrom-Json
$tauri = Get-Content (Join-Path $root "src-tauri\tauri.conf.json") -Raw | ConvertFrom-Json
$cargo = Get-Content (Join-Path $root "src-tauri\Cargo.toml") -Raw
$app = Get-Content (Join-Path $root "src\App.tsx") -Raw

$versionLine = [regex]::Match($cargo, '(?m)^version\s*=\s*"([^"]+)"')
if (-not $versionLine.Success) { throw "Cargo package version was not found." }
$cargoVersion = $versionLine.Groups[1].Value
$checks = [ordered]@{
  "package.json version matches Tauri" = ($package.version -eq $tauri.version)
  "package.json version matches Cargo" = ($package.version -eq $cargoVersion)
  "App UI version matches package" = $app.Contains("version`">$($package.version)</span>")
  "Windows icon exists" = (Test-Path (Join-Path $root "src-tauri\icons\icon.ico"))
  "Linux PNG icon exists" = (Test-Path (Join-Path $root "src-tauri\icons\128x128.png"))
  "macOS ICNS icon exists" = (Test-Path (Join-Path $root "src-tauri\icons\icon.icns"))
  "MIT license exists" = (Test-Path (Join-Path $root "LICENSE"))
  "CI workflow exists" = (Test-Path (Join-Path $root ".github\workflows\ci.yml"))
  "Release workflow exists" = (Test-Path (Join-Path $root ".github\workflows\release.yml"))
}
Write-Host "`nWirebench release verification" -ForegroundColor Cyan
foreach ($item in $checks.GetEnumerator()) {
  if ($item.Value) { Write-Host "[OK]   $($item.Key)" -ForegroundColor Green }
  else { Write-Host "[FAIL] $($item.Key)" -ForegroundColor Red }
}
if ($checks.Values -contains $false) { throw "Release verification failed." }
if (-not (Test-Path (Join-Path $root "bun.lock"))) {
  Write-Warning "bun.lock is not present yet. Run 'bun install' and commit bun.lock before publishing for reproducible installs."
}
if (-not (Test-Path (Join-Path $root "src-tauri\Cargo.lock"))) {
  Write-Warning "src-tauri\Cargo.lock is not present yet. Run 'cargo check --manifest-path src-tauri\Cargo.toml' and commit the generated lockfile."
}
Write-Host "`nMetadata and repository files are consistent." -ForegroundColor Green
