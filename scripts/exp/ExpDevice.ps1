# Shared helpers for the .exp test-app scripts (dot-source this file).
# Everything here refuses to act on the production package com.utopia.pxviewr.

$script:ExpProductionPackage = "com.utopia.pxviewr"

function Assert-ExpPackageName {
    param([Parameter(Mandatory)][string]$Package)
    if ($Package -eq $script:ExpProductionPackage -or -not $Package.EndsWith(".exp")) {
        throw "Safety guard: '$Package' is not a .exp test package; refusing to touch it."
    }
}

function Find-Aapt {
    $roots = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT) | Where-Object { $_ }
    foreach ($root in $roots) {
        $buildTools = Join-Path $root "build-tools"
        if (-not (Test-Path $buildTools)) { continue }
        $dirs = Get-ChildItem $buildTools -Directory | Sort-Object { [version]($_.Name -replace '[^0-9.].*$', '') } -Descending
        foreach ($dir in $dirs) {
            foreach ($name in @("aapt2.exe", "aapt.exe", "aapt2", "aapt")) {
                $candidate = Join-Path $dir.FullName $name
                if (Test-Path $candidate) { return $candidate }
            }
        }
    }
    $onPath = Get-Command aapt2, aapt -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($onPath) { return $onPath.Source }
    throw "aapt/aapt2 not found. Set ANDROID_HOME so the APK applicationId can be verified."
}

# Reads the applicationId baked into the APK and requires it to equal $Package exactly,
# so a mislabelled production APK can never be installed by these scripts.
function Assert-ExpApk {
    param(
        [Parameter(Mandatory)][string]$Apk,
        [Parameter(Mandatory)][string]$Package
    )
    Assert-ExpPackageName -Package $Package
    if (-not (Test-Path $Apk)) { throw "APK file not found: $Apk" }
    $aapt = Find-Aapt
    $badging = & $aapt dump badging $Apk 2>$null
    if ($LASTEXITCODE -ne 0) { throw "aapt could not read $Apk" }
    $line = $badging | Where-Object { $_ -match "^package: name='([^']+)'" } | Select-Object -First 1
    if (-not $line -or $line -notmatch "^package: name='([^']+)'") {
        throw "Could not read applicationId from $Apk"
    }
    $actual = $Matches[1]
    if ($actual -ne $Package) {
        throw "Safety guard: APK applicationId is '$actual', expected '$Package'; refusing to install."
    }
    return $actual
}

function Get-UiDump {
    param([Parameter(Mandatory)][string]$Device, [string]$SaveTo)
    $remote = "/sdcard/px-exp-ui.xml"
    for ($i = 0; $i -lt 3; $i++) {
        adb -s $Device shell uiautomator dump $remote 2>&1 | Out-Null
        $xml = (adb -s $Device shell cat $remote 2>$null) -join "`n"
        if ($xml -match "<hierarchy") {
            adb -s $Device shell rm -f $remote | Out-Null
            if ($SaveTo) { Set-Content -Path $SaveTo -Value $xml -Encoding UTF8 }
            return [xml]$xml
        }
        Start-Sleep -Milliseconds 700
    }
    # uiautomator needs an idle UI; screens with a never-ending animation cannot be dumped.
    return $null
}

function Find-UiNode {
    param([xml]$Dump, [Parameter(Mandatory)][string]$Pattern)
    if (-not $Dump) { return $null }
    $Dump.SelectNodes("//node") | Where-Object {
        ($_.text -and $_.text -match $Pattern) -or ($_.'content-desc' -and $_.'content-desc' -match $Pattern)
    } | Select-Object -First 1
}

function Find-UiNodeById {
    param([xml]$Dump, [Parameter(Mandatory)][string]$ResourceId, [string]$Class)
    if (-not $Dump) { return $null }
    $Dump.SelectNodes("//node") | Where-Object {
        $_.'resource-id' -eq $ResourceId -and (-not $Class -or $_.class -eq $Class)
    } | Select-Object -First 1
}

# Polls the UI until a node matching $Pattern appears; returns the node or $null.
function Wait-UiText {
    param(
        [Parameter(Mandatory)][string]$Device,
        [Parameter(Mandatory)][string]$Pattern,
        [int]$TimeoutSeconds = 15
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        $node = Find-UiNode -Dump (Get-UiDump -Device $Device) -Pattern $Pattern
        if ($node) { return $node }
        Start-Sleep -Milliseconds 800
    } while ((Get-Date) -lt $deadline)
    return $null
}

function Invoke-UiTap {
    param([Parameter(Mandatory)][string]$Device, [Parameter(Mandatory)]$Node)
    if ($Node.bounds -notmatch '\[(\d+),(\d+)\]\[(\d+),(\d+)\]') { throw "Node has no bounds" }
    $x = [int](([int]$Matches[1] + [int]$Matches[3]) / 2)
    $y = [int](([int]$Matches[2] + [int]$Matches[4]) / 2)
    adb -s $Device shell input tap $x $y | Out-Null
}

function Invoke-UiTapText {
    param(
        [Parameter(Mandatory)][string]$Device,
        [Parameter(Mandatory)][string]$Pattern,
        [int]$TimeoutSeconds = 15
    )
    $node = Wait-UiText -Device $Device -Pattern $Pattern -TimeoutSeconds $TimeoutSeconds
    if (-not $node) { throw "Timed out waiting for UI text /$Pattern/" }
    Invoke-UiTap -Device $Device -Node $node
}

function Get-ForegroundPackage {
    param([Parameter(Mandatory)][string]$Device)
    $out = (adb -s $Device shell dumpsys window 2>$null) -join "`n"
    if ($out -match 'mCurrentFocus=Window\{[^ ]+ [^ ]+ ([^/ }]+)') { return $Matches[1] }
    return ""
}

function Wait-ForegroundPackage {
    param(
        [Parameter(Mandatory)][string]$Device,
        [Parameter(Mandatory)][string]$Pattern,
        [int]$TimeoutSeconds = 15
    )
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        $pkg = Get-ForegroundPackage -Device $Device
        if ($pkg -match $Pattern) { return $pkg }
        Start-Sleep -Milliseconds 600
    } while ((Get-Date) -lt $deadline)
    return $null
}

function Save-Screenshot {
    param([Parameter(Mandatory)][string]$Device, [Parameter(Mandatory)][string]$Path)
    $remote = "/sdcard/px-exp-shot.png"
    adb -s $Device shell screencap -p $remote | Out-Null
    adb -s $Device pull $remote $Path 2>&1 | Out-Null
    adb -s $Device shell rm -f $remote | Out-Null
}
