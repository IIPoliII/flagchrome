# Flagchrome local build script.
# Produces build/flagchrome-X.Y.Z.zip and build/flagchrome-X.Y.Z.crx using your local Chrome
# (or Brave / Edge — whichever is found first).
#
# Usage:
#   pwsh ./build.ps1
#
# On first run a fresh signing key is generated and saved as ./flagchrome.pem (gitignored).
# Subsequent runs reuse it so the extension ID stays the same.

$ErrorActionPreference = "Stop"
$root  = $PSScriptRoot
$build = Join-Path $root "build"
$stage = Join-Path $build "flagchrome"

# 1. Locate a Chromium browser
$browserPaths = @(
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
    "$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe",
    "${env:ProgramFiles(x86)}\BraveSoftware\Brave-Browser\Application\brave.exe",
    "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\Application\brave.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
)
$browser = $browserPaths | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $browser) {
    throw "No Chromium browser found. Install Chrome, Brave, or Edge."
}
Write-Host "Using browser: $browser" -ForegroundColor Cyan

# 2. Clean and stage runtime files
Remove-Item -Recurse -Force $build -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force -Path $stage | Out-Null

$files = @(
    "manifest.json", "background.js", "content.js", "offscreen.html", "offscreen.js",
    "defaultactions.json", "LICENSE.flagfox"
)
$dirs = @("src", "options", "popup", "icons", "ipdb", "_locales", "locales")

foreach ($f in $files) { Copy-Item (Join-Path $root $f) (Join-Path $stage $f) }
foreach ($d in $dirs)  { Copy-Item -Recurse (Join-Path $root $d) (Join-Path $stage $d) }

# Strip junk
Get-ChildItem $stage -Recurse -Include ".DS_Store", "Thumbs.db" | Remove-Item -Force

$version = (Get-Content (Join-Path $stage "manifest.json") | ConvertFrom-Json).version
Write-Host "Building Flagchrome v$version" -ForegroundColor Cyan

# 3. Build the .zip
$zipPath = Join-Path $build "flagchrome-$version.zip"
Compress-Archive -Path "$stage\*" -DestinationPath $zipPath -Force
Write-Host ("  zip: {0:N0} bytes" -f (Get-Item $zipPath).Length) -ForegroundColor Green

# 4. Build the .crx
$keyPath = Join-Path $root "flagchrome.pem"
$useExistingKey = Test-Path $keyPath
if ($useExistingKey) {
    & $browser --pack-extension="$stage" --pack-extension-key="$keyPath" --no-message-box | Out-Null
} else {
    & $browser --pack-extension="$stage" --no-message-box | Out-Null
}
Start-Sleep -Seconds 2

$crxSrc = Join-Path $build "flagchrome.crx"
$pemSrc = Join-Path $build "flagchrome.pem"

if (-not (Test-Path $crxSrc)) {
    throw "The browser did not produce a .crx. Check $stage for problems."
}

$crxDest = Join-Path $build "flagchrome-$version.crx"
Move-Item -Force $crxSrc $crxDest

if ((Test-Path $pemSrc) -and -not $useExistingKey) {
    Move-Item -Force $pemSrc $keyPath
    Write-Host "  Saved fresh signing key: $keyPath" -ForegroundColor Yellow
    Write-Host "  Keep this file — it's needed for future builds to keep the extension ID stable." -ForegroundColor Yellow
}

Write-Host ("  crx: {0:N0} bytes" -f (Get-Item $crxDest).Length) -ForegroundColor Green

# 5. Done
Write-Host ""
Write-Host "Build artifacts in: $build" -ForegroundColor Cyan
Get-ChildItem $build -File | Select-Object Name, Length | Format-Table
Write-Host "Install:" -ForegroundColor Cyan
Write-Host "  Brave/Opera: drag $crxDest into brave://extensions/ (Developer mode on)"
Write-Host "  Chrome:      unzip $zipPath, then chrome://extensions/ -> Load unpacked"
