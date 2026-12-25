$ErrorActionPreference = "Stop"

$SourceDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$TargetDir = Join-Path $env:USERPROFILE ".gemini\config\plugins\gflow"

Write-Host "Installing GFlow Studio plugin to $TargetDir..." -ForegroundColor Cyan

if ((Resolve-Path $SourceDir).Path -ne (Resolve-Path $TargetDir -ErrorAction SilentlyContinue).Path) {
  New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null
  $Exclude = @("node_modules", "data", ".git", "release", "update-tmp")
  Get-ChildItem -Path $SourceDir -Force | Where-Object { $Exclude -notcontains $_.Name } | ForEach-Object {
    Copy-Item -Path $_.FullName -Destination $TargetDir -Recurse -Force
  }
}

Push-Location (Join-Path $TargetDir "studio")
try {
  if (Test-Path "package-lock.json") {
    npm ci --omit=dev
  } else {
    npm install --omit=dev
  }
  if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
} finally {
  Pop-Location
}

Write-Host "GFlow Studio installed successfully! Restart or reload Antigravity to see GFlow Studio." -ForegroundColor Green
