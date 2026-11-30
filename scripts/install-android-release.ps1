Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = Split-Path $PSScriptRoot -Parent
$releaseDir = Join-Path $repoRoot 'android\app\build\outputs\apk\release'
$deviceAbi = ''
try {
  $rawAbi = & adb shell getprop ro.product.cpu.abi 2>$null
  $probeExit = if (Test-Path variable:LASTEXITCODE) { $LASTEXITCODE } else { 0 }
  if ($probeExit -eq 0 -and $null -ne $rawAbi) {
    $trimmedAbi = (($rawAbi | Out-String)).Trim()
    if ($trimmedAbi -match '^[A-Za-z0-9_-]+$') {
      $deviceAbi = $trimmedAbi
    }
  }
} catch {
  $deviceAbi = ''
}

$candidates = @()
if ($deviceAbi) {
  $candidates += "app-$deviceAbi-release.apk"
}
$candidates += @(
  'app-universal-release.apk',
  'app-release.apk'
)
$apkPath = $candidates |
  ForEach-Object { Join-Path $releaseDir $_ } |
  Where-Object { Test-Path $_ } |
  Select-Object -First 1

if (-not $apkPath) {
  throw "Release APK not found under $releaseDir"
}

adb install -r $apkPath
$exitCode = $LASTEXITCODE
if ($exitCode -ne 0) {
  exit $exitCode
}
