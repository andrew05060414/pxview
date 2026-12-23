# Login-free screen checks for the side-by-side test app (com.utopia.pxviewr.exp).
#
#   # build + install (smoke-android.ps1 verifies the APK's applicationId first)
#   cd android; ./gradlew assembleRelease -PpxviewExp=true -PreactNativeArchitectures=x86_64
#   pwsh scripts/exp/smoke-android.ps1 -Device emulator-5570 -Apk android/app/build/outputs/apk/release/app-x86_64-release.apk
#   # page assertions + system file picker round trip (clears the .exp app's data)
#   pwsh scripts/exp/screenshots.ps1 -DeviceId emulator-5570 -PickerRoundTrip
#
# Runs only against the exact package com.utopia.pxviewr.exp on a dedicated AVD
# (see Assert-DedicatedEmulator in ExpDevice.ps1); real phones are refused.
# Each run works in its own folders and removes only the files it created:
#   device: /sdcard/Download/<runId>/ and /data/local/tmp/pxview-exp/<runId>/
#   local:  <OutputDir>/<runId>/
param(
    [string]$DeviceId = "emulator-5570",
    [string]$PackageName = "com.utopia.pxviewr.exp",
    [string]$OutputDir = "smoke-out",
    [string[]]$Pages = @("home", "search", "detail", "settings", "images_viewer", "backup", "collection_export"),
    # Also drive the real Android system file picker (DocumentsUI) from the backup page:
    # save, restore that must change settings, invalid restore, cancelled restore,
    # cancelled save, and a relaunch.
    [switch]$PickerRoundTrip
)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "ExpDevice.ps1")

try {
    Assert-ExpPackageName -Package $PackageName
    $avd = Assert-DedicatedEmulator -Device $DeviceId
} catch {
    Write-Host "$_" -ForegroundColor Red
    exit 2
}
# `pwsh -File ... -Pages a,b` passes one string; accept both forms.
$Pages = @($Pages | ForEach-Object { $_ -split ',' } | Where-Object { $_ })

# Text that must be on screen for each test entrance; a blank or wrong page fails.
# detail and images_viewer keep a loading animation running, so uiautomator never
# gets an idle UI there; they are checked by screenshot + crash/logcat only.
$PageMarkers = @{
    "home"              = "^Recommend$"
    "search"            = "ExpTest"
    "settings"          = "^Settings$"
    "backup"            = "Restore from Backup File"
    "collection_export" = "Bookmark Library"
}

$RunId = "pxexp-{0}-{1}" -f (Get-Date -Format "yyyyMMdd-HHmmss"), ([guid]::NewGuid().ToString("N").Substring(0, 6))
$OutputDir = Join-Path $OutputDir $RunId
New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null

Write-Host "=== PXView Exp Automated Screenshots ===" -ForegroundColor Cyan
Write-Host "Target Device: $DeviceId (AVD $avd)" -ForegroundColor Yellow
Write-Host "Package Name:  $PackageName" -ForegroundColor Yellow
Write-Host "Run Id:        $RunId" -ForegroundColor Yellow
Write-Host "Output Dir:    $OutputDir" -ForegroundColor Yellow

$installed = (adb -s $DeviceId shell pm path $PackageName 2>$null) -join ""
if ($installed -notmatch "^package:") {
    Write-Error "$PackageName is not installed on $DeviceId. Install the .exp APK with smoke-android.ps1 -Apk first."
    exit 1
}

$hasFailure = $false
$summary = @()

$script:PendingJsErrors = ""

# Clears logcat but keeps any crash / JS error lines already in it for the current check.
function Clear-DeviceLog {
    $errors = Get-JsErrors
    if ($errors) { $script:PendingJsErrors += $errors }
    adb -s $DeviceId logcat -c
}

function Start-TestScreen {
    param([string]$Screen)
    Clear-DeviceLog
    adb -s $DeviceId shell am force-stop $PackageName | Out-Null
    adb -s $DeviceId shell am start -W -n "$PackageName/com.utopia.pxviewr.MainActivity" --es test_screen $Screen | Out-Null
}

function Get-JsErrors {
    $logcat = (adb -s $DeviceId logcat -d -s AndroidRuntime:E ReactNativeJS:E 2>&1) -join "`n"
    if ($logcat -match "FATAL EXCEPTION" -or $logcat -match "ReactNativeJS:E" -or $logcat -match "AndroidRuntime:E" -or $logcat -match "(?m)^E/(AndroidRuntime|ReactNativeJS)") {
        return $logcat
    }
    return ""
}

foreach ($page in $Pages) {
    Write-Host "`n--- Testing Screen: $page ---" -ForegroundColor Cyan
    Write-Host "Launching $PackageName for test_screen: $page"
    Start-TestScreen -Screen $page

    $marker = $PageMarkers[$page]
    $markerFound = $true
    if ($marker) {
        $node = Wait-UiText -Device $DeviceId -Pattern $marker -TimeoutSeconds 20
        $markerFound = [bool]$node
        if ($markerFound) {
            Write-Host "Page assertion passed: found /$marker/" -ForegroundColor Green
        } else {
            Write-Host "PAGE ASSERTION FAILED: /$marker/ not on screen for $page" -ForegroundColor Red
            $hasFailure = $true
        }
    } else {
        Write-Host "No page marker for $page (UI never idle); screenshot + crash checks only." -ForegroundColor Yellow
        Start-Sleep -Seconds 4
    }
    if ($marker) { Get-UiDump -Device $DeviceId -SaveTo (Join-Path $OutputDir "${page}-ui.xml") | Out-Null }

    $pidOutput = "$(adb -s $DeviceId shell pidof $PackageName 2>$null)".Trim()
    if (-not $pidOutput) {
        Write-Host "CRASH: Process $PackageName is not running for $page!" -ForegroundColor Red
        $hasFailure = $true
    }

    $localPath = Join-Path $OutputDir "${page}.png"
    Save-Screenshot -Device $DeviceId -Path $localPath
    if (-not (Test-Path $localPath)) {
        Write-Host "ERROR: Screenshot file was not saved to $localPath" -ForegroundColor Red
        $hasFailure = $true
    } else {
        Write-Host "Screenshot saved: $localPath ($((Get-Item $localPath).Length) bytes)" -ForegroundColor Green
    }

    $crashErrors = Get-JsErrors
    if ($crashErrors) {
        Write-Host "LOGCAT ERRORS DETECTED for ${page}:" -ForegroundColor Red
        Write-Host $crashErrors -ForegroundColor Red
        $hasFailure = $true
    } else {
        Write-Host "Logcat check clean (no AndroidRuntime:E or ReactNativeJS:E)." -ForegroundColor Green
    }

    $summary += [PSCustomObject]@{
        Check      = "page:$page"
        Status     = if ($pidOutput -and -not $crashErrors -and $markerFound) { "PASS" } else { "FAIL" }
        Detail     = $localPath
    }
}

# ---------------------------------------------------------------------------
# DocumentsUI round trip (backup page)
# ---------------------------------------------------------------------------
$DocumentsUi = "documentsui"
$Download = "/sdcard/Download"
$RunFolder = "$Download/$RunId"
$RemoteRunTmp = Get-RemoteTmpPath $RunId
# Every device path this run creates; cleanup removes exactly these, nothing else.
$script:CreatedFiles = [System.Collections.Generic.List[string]]::new()
$script:CreatedDirs = [System.Collections.Generic.List[string]]::new()

function Register-RemoteFile {
    param([Parameter(Mandatory)][string]$Path)
    if (-not $script:CreatedFiles.Contains($Path)) { $script:CreatedFiles.Add($Path) }
}

function Remove-RunFiles {
    foreach ($path in $script:CreatedFiles) {
        if (-not ($path.StartsWith("$RunFolder/") -or $path.StartsWith("$RemoteRunTmp/"))) {
            Write-Host "Cleanup skipped (outside this run's folders): $path" -ForegroundColor Yellow
            continue
        }
        adb -s $DeviceId shell rm -f "'$path'" | Out-Null
    }
    # rmdir (not rm -r): if anything unexpected is left in a run folder it stays and is reported.
    for ($i = $script:CreatedDirs.Count - 1; $i -ge 0; $i--) {
        $dir = $script:CreatedDirs[$i]
        $out = (adb -s $DeviceId shell rmdir "'$dir'" 2>&1) -join " "
        if ($out) { Write-Host "Cleanup left $dir in place: $out" -ForegroundColor Yellow }
    }
    adb -s $DeviceId shell content call --uri content://media/external/file --method scan_volume --arg external_primary 2>$null | Out-Null
}

# .exp builds render ExpToastProbe: a 1 px node whose content-desc lists every
# snackbar message of the current app process ("PXEXP_TOASTS\n<msg>\n<msg>...").
# The visible bar is only up for ~500 ms; the probe keeps the full history.
$script:ToastMark = 0

function Get-AllToasts {
    $maxAttempts = 3
    for ($attempt = 1; $attempt -le $maxAttempts; $attempt++) {
        $dump = Get-UiDump -Device $DeviceId
        $probe = if ($dump) { $dump.SelectNodes("//node") | Where-Object { $_.'content-desc' -like "PXEXP_TOASTS*" } | Select-Object -First 1 }
        if ($probe) {
            return , @($probe.'content-desc' -split "`n" | Select-Object -Skip 1)
        }
        if ($attempt -lt $maxAttempts) { Start-Sleep -Milliseconds 250 }
    }
    throw "Toast probe not on screen after $maxAttempts attempts (is this an .exp build of this branch?)"
}

# Remembers how many messages the app has shown so far; Get-Toasts returns only newer ones.
function Set-ToastMark {
    $all = Get-AllToasts
    if ($null -eq $all) { throw "Toast probe not on screen (is this an .exp build of this branch?)" }
    $script:ToastMark = $all.Count
}

function Get-Toasts {
    $all = Get-AllToasts
    if ($null -eq $all) { throw "Toast probe returned no history" }
    if ($all.Count -lt $script:ToastMark) {
        throw "Toast probe history moved backwards from $script:ToastMark to $($all.Count)"
    }
    return @($all | Select-Object -Skip $script:ToastMark)
}

function Wait-Toast {
    param([Parameter(Mandatory)][string]$Pattern, [int]$TimeoutSeconds = 10)
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    do {
        $hit = Get-Toasts | Where-Object { $_ -match $Pattern } | Select-Object -First 1
        if ($hit) { return $hit }
        Start-Sleep -Milliseconds 400
    } while ((Get-Date) -lt $deadline)
    throw "No app message matching /$Pattern/ within ${TimeoutSeconds}s (got: $((Get-Toasts) -join ' | '))"
}

# The picker result reaches JS right after DocumentsUI closes; 4 s after the app is
# back in front, an unchanged message history means nothing was shown at all.
function Assert-NoToast {
    Start-Sleep -Seconds 4
    $toasts = @(Get-Toasts)
    if ($toasts) { throw "Unexpected app message(s): $($toasts -join ' | ')" }
}

# Sorted-key JSON so two backups compare by content, not by key order.
function ConvertTo-SortedValue {
    param($Value)
    if ($Value -is [System.Collections.IDictionary]) {
        [string[]]$keys = @($Value.Keys)
        [Array]::Sort($keys, [StringComparer]::Ordinal)
        $o = [ordered]@{}
        foreach ($k in $keys) { $o[$k] = ConvertTo-SortedValue $Value[$k] }
        return $o
    }
    if ($Value -is [System.Collections.IList]) {
        $list = [System.Collections.Generic.List[object]]::new()
        foreach ($item in $Value) { $list.Add((ConvertTo-SortedValue $item)) }
        return , $list.ToArray()
    }
    return $Value
}

function ConvertTo-CanonicalJson {
    param($Value)
    return (ConvertTo-Json -InputObject (ConvertTo-SortedValue $Value) -Depth 64 -Compress)
}

# Every key/value in $Expected must be present in $Actual (arrays compared whole).
function Assert-Subset {
    param($Expected, $Actual, [string]$Path = "data")
    if ($Expected -is [System.Collections.IDictionary]) {
        if ($Actual -isnot [System.Collections.IDictionary]) { throw "$Path is not an object in the backup" }
        foreach ($k in $Expected.Keys) { Assert-Subset -Expected $Expected[$k] -Actual $Actual[$k] -Path "$Path.$k" }
        return
    }
    $e = ConvertTo-CanonicalJson $Expected
    $a = ConvertTo-CanonicalJson $Actual
    if ($e -ne $a) { throw "$Path is $a, expected $e" }
}

function Read-JsonFile {
    param([Parameter(Mandatory)][string]$Path)
    return (Get-Content $Path -Raw -Encoding UTF8 | ConvertFrom-Json -AsHashtable)
}

function Open-BackupPage {
    Start-TestScreen -Screen "backup"
    if (-not (Wait-UiText -Device $DeviceId -Pattern "Restore from Backup File" -TimeoutSeconds 20)) {
        throw "Backup page did not render"
    }
}

function Open-PickerFromBackup {
    param([ValidateSet("save", "restore")][string]$Mode)
    Set-ToastMark
    if ($Mode -eq "save") {
        Invoke-UiTapText -Device $DeviceId -Pattern "^Backup data$"
        Invoke-UiTapText -Device $DeviceId -Pattern "^OK$"
    } else {
        Invoke-UiTapText -Device $DeviceId -Pattern "^Restore from Backup File$"
    }
    if (-not (Wait-ForegroundPackage -Device $DeviceId -Pattern $DocumentsUi -TimeoutSeconds 15)) {
        throw "System file picker (DocumentsUI) did not open for $Mode"
    }
}

# Always navigates Downloads -> <runId>, so the picker never works in a folder
# that holds the user's own files, whatever folder DocumentsUI reopened.
function Enter-RunFolder {
    for ($attempt = 1; $attempt -le 3; $attempt++) {
        $dump = Get-UiDump -Device $DeviceId
        $drawerItem = { param($d) $d.SelectNodes("//node") | Where-Object { $_.text -eq "Downloads" -and $_.'resource-id' -eq "android:id/title" } | Select-Object -First 1 }
        if (-not (& $drawerItem $dump)) {
            $roots = Find-UiNode -Dump $dump -Pattern "^Show roots$"
            if (-not $roots) { throw "Picker has no 'Show roots' button" }
            Invoke-UiTap -Device $DeviceId -Node $roots
            Start-Sleep -Milliseconds 1000   # let the drawer finish sliding in
            $dump = Get-UiDump -Device $DeviceId
        }
        $downloads = & $drawerItem $dump
        if (-not $downloads) { continue }
        Invoke-UiTap -Device $DeviceId -Node $downloads
        Start-Sleep -Milliseconds 1000
        $folder = Wait-UiText -Device $DeviceId -Pattern ("^" + [regex]::Escape($RunId) + "$") -TimeoutSeconds 8
        if (-not $folder) { continue }
        Invoke-UiTap -Device $DeviceId -Node $folder
        $deadline = (Get-Date).AddSeconds(6)
        do {
            Start-Sleep -Milliseconds 600
            $crumb = (Get-UiDump -Device $DeviceId).SelectNodes("//node") | Where-Object {
                $_.'resource-id' -eq "com.google.android.documentsui:id/breadcrumb_text" -and $_.text -eq $RunId
            }
            if ($crumb) { return }
        } while ((Get-Date) -lt $deadline)
    }
    throw "Could not open Downloads/$RunId in the picker"
}

# Taps a node and screenshots on-device as fast as possible, into this run's
# private temp folder; the frames are kept locally as evidence of the message bar.
function Invoke-TapWithBurst {
    param([Parameter(Mandatory)]$Node, [Parameter(Mandatory)][string]$Name)
    if ($Node.bounds -notmatch '\[(\d+),(\d+)\]\[(\d+),(\d+)\]') { throw "Node has no bounds" }
    $x = [int](([int]$Matches[1] + [int]$Matches[3]) / 2)
    $y = [int](([int]$Matches[2] + [int]$Matches[4]) / 2)
    $frames = 1..10
    $remote = @($frames | ForEach-Object { "$RemoteRunTmp/burst-$Name-$_.png" })
    $remote | ForEach-Object { Register-RemoteFile $_ }
    $shots = ($remote | ForEach-Object { "screencap -p '$_'" }) -join "; "
    adb -s $DeviceId shell "input tap $x $y; $shots" | Out-Null
    $burstDir = Join-Path $OutputDir "burst-$Name"
    New-Item -ItemType Directory -Force -Path $burstDir | Out-Null
    for ($i = 0; $i -lt $remote.Count; $i++) {
        adb -s $DeviceId pull $remote[$i] (Join-Path $burstDir "$($frames[$i]).png") 2>&1 | Out-Null
        adb -s $DeviceId shell rm -f "'$($remote[$i])'" | Out-Null
    }
}

function Wait-AppBack {
    $pkg = Wait-ForegroundPackage -Device $DeviceId -Pattern ([regex]::Escape($PackageName)) -TimeoutSeconds 15
    if (-not $pkg) { throw "App did not return to the foreground" }
}

# Cancels the picker the way a user does: DocumentsUI reopens the last folder, so
# Back first walks up the folder stack; keep pressing until the app is in front.
function Exit-PickerWithBack {
    for ($i = 0; $i -lt 6; $i++) {
        adb -s $DeviceId shell input keyevent KEYCODE_BACK | Out-Null
        Start-Sleep -Milliseconds 900
        if ((Get-ForegroundPackage -Device $DeviceId) -match [regex]::Escape($PackageName)) { return }
    }
    throw "Back did not close the system file picker"
}

function Get-RemoteFileList {
    param([Parameter(Mandatory)][string]$Dir)
    @((adb -s $DeviceId shell ls -1 "'$Dir'" 2>$null) | ForEach-Object { $_.Trim() } | Where-Object { $_ })
}

function Add-Result {
    param([string]$Check, [bool]$Ok, [string]$Detail)
    $script:summary += [PSCustomObject]@{ Check = $Check; Status = if ($Ok) { "PASS" } else { "FAIL" }; Detail = $Detail }
    if (-not $Ok) { $script:hasFailure = $true }
    $color = if ($Ok) { "Green" } else { "Red" }
    Write-Host ("{0}: {1} {2}" -f $Check, $(if ($Ok) { "PASS" } else { "FAIL" }), $Detail) -ForegroundColor $color
}

function Invoke-Step {
    param([string]$Check, [scriptblock]$Body)
    Write-Host "`n--- Picker: $Check ---" -ForegroundColor Cyan
    adb -s $DeviceId logcat -c
    $script:PendingJsErrors = ""
    try {
        $detail = & $Body
        $errors = "$($script:PendingJsErrors)$(Get-JsErrors)"
        if ($errors) { throw "logcat errors: $errors" }
        Add-Result -Check $Check -Ok $true -Detail "$detail"
    } catch {
        Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-$Check-failure.png")
        Add-Result -Check $Check -Ok $false -Detail "$_"
        if ((Get-ForegroundPackage -Device $DeviceId) -match $DocumentsUi) {
            adb -s $DeviceId shell input keyevent KEYCODE_BACK | Out-Null
        }
    }
}

# Saves a backup into this run's folder through the system picker and returns
# its "data" object. -Fresh relaunches the app first; without it the save runs
# from the current backup page, so it reads the in-memory store as it is now.
function Save-BackupAs {
    param([Parameter(Mandatory)][string]$FileName, [switch]$Fresh)
    if ($Fresh) { Open-BackupPage }
    Open-PickerFromBackup -Mode save
    Enter-RunFolder
    $field = $null
    $deadline = (Get-Date).AddSeconds(10)
    while (-not $field -and (Get-Date) -lt $deadline) {
        $field = Find-UiNodeById -Dump (Get-UiDump -Device $DeviceId) -ResourceId "android:id/title" -Class "android.widget.EditText"
    }
    if (-not $field) { throw "Save picker has no file name field" }
    Invoke-UiTap -Device $DeviceId -Node $field
    adb -s $DeviceId shell input keyevent KEYCODE_MOVE_END | Out-Null
    adb -s $DeviceId shell input keyevent (@("KEYCODE_DEL") * 60) | Out-Null
    adb -s $DeviceId shell input text $FileName | Out-Null
    $typed = Find-UiNodeById -Dump (Get-UiDump -Device $DeviceId) -ResourceId "android:id/title" -Class "android.widget.EditText"
    if (-not $typed -or $typed.text -ne $FileName) { throw "File name field shows '$($typed.text)', expected '$FileName'" }
    Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-save-$FileName.png")
    $save = Wait-UiText -Device $DeviceId -Pattern "^(SAVE|Save)$"
    if (-not $save) { throw "No SAVE button in the picker" }
    Register-RemoteFile "$RunFolder/$FileName"
    Invoke-TapWithBurst -Node $save -Name ([IO.Path]::GetFileNameWithoutExtension($FileName))
    Wait-AppBack
    $toast = Wait-Toast -Pattern "^Backup successfully "
    if ($toast -notmatch [regex]::Escape($RunId) -or $toast -notmatch [regex]::Escape($FileName)) {
        throw "Save message does not point at $RunId/$FileName`: $toast"
    }
    $local = Join-Path $OutputDir $FileName
    adb -s $DeviceId pull "$RunFolder/$FileName" $local 2>&1 | Out-Null
    if (-not (Test-Path $local)) { throw "$RunFolder/$FileName was not written" }
    $backup = Read-JsonFile $local
    if (-not $backup.appVersion -or $backup.data -isnot [System.Collections.IDictionary]) { throw "$FileName lacks appVersion/data" }
    return $backup.data
}

function Restore-FromFile {
    param([Parameter(Mandatory)][string]$FileName)
    Open-BackupPage
    Open-PickerFromBackup -Mode restore
    Enter-RunFolder
    $pattern = "^" + [regex]::Escape($FileName) + "$"
    $file = Wait-UiText -Device $DeviceId -Pattern $pattern -TimeoutSeconds 8
    if (-not $file) { throw "Picker does not list $FileName in $RunFolder" }
    Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-restore-$FileName.png")
    Invoke-TapWithBurst -Node $file -Name ([IO.Path]::GetFileNameWithoutExtension($FileName))
    Wait-AppBack
}

if ($PickerRoundTrip) {
    $fixtureDir = Join-Path $PSScriptRoot "fixtures"
    $validName = "restore-valid.json"
    $invalidName = "restore-invalid.json"
    $fixture = Read-JsonFile (Join-Path $fixtureDir "restore-dark-theme.json")
    $snapshots = @{}

    try {
        # Fresh .exp app state (default settings). Safe: exact test package on a dedicated AVD.
        adb -s $DeviceId shell pm clear $PackageName | Out-Null
        foreach ($dir in @($RemoteRunTmp, $RunFolder)) {
            adb -s $DeviceId shell mkdir -p "'$dir'" | Out-Null
            $script:CreatedDirs.Add($dir)
        }
        foreach ($pair in @(@("restore-dark-theme.json", $validName), @("invalid-backup.json", $invalidName))) {
            Register-RemoteFile "$RunFolder/$($pair[1])"
            adb -s $DeviceId push (Join-Path $fixtureDir $pair[0]) "$RunFolder/$($pair[1])" | Out-Null
        }
        # Make the pushed files visible to DocumentsUI immediately.
        adb -s $DeviceId shell content call --uri content://media/external/file --method scan_volume --arg external_primary 2>$null | Out-Null

        Invoke-Step "save-backup" {
            $data = Save-BackupAs -Fresh -FileName "baseline.json"
            $missing = @("readingSettings", "saveImageSettings", "initialScreenSettings", "likeButtonSettings",
                "trendingSearchSettings", "highlightTags", "muteSettings", "muteTags", "muteUsers",
                "novelSettings", "novelRankingSettings", "theme", "searchHistory") | Where-Object { -not $data.Contains($_) }
            if ($missing) { throw "Backup lacks keys: $($missing -join ', ')" }
            $snapshots.baseline = ConvertTo-CanonicalJson $data
            "saved $RunFolder/baseline.json with all 13 data keys; message 'Backup successfully <uri>' logged"
        }

        Invoke-Step "restore-valid" {
            Restore-FromFile -FileName $validName
            Wait-Toast -Pattern "^Backup restore successfully$" | Out-Null
            Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-restore-valid-applied.png")
            # Read the live store back out (no relaunch): proves the restore took effect in-app.
            $data = Save-BackupAs -FileName "after-restore.json"
            Assert-Subset -Expected $fixture.data -Actual $data
            $snapshots.restored = ConvertTo-CanonicalJson $data
            if ($snapshots.restored -eq $snapshots.baseline) { throw "Settings identical to the default baseline after restore" }
            "message 'Backup restore successfully'; theme, highlightTags, muteTags, searchHistory equal the fixture"
        }

        if (-not $snapshots.restored) { throw "restore-valid failed; later checks need its non-default settings" }

        Invoke-Step "restore-invalid" {
            Restore-FromFile -FileName $invalidName
            Wait-Toast -Pattern "^Invalid backup file format$" | Out-Null
            $ok = Get-Toasts | Where-Object { $_ -match "restore successfully" }
            if ($ok) { throw "Invalid file also reported success" }
            Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-restore-invalid.png")
            $after = ConvertTo-CanonicalJson (Save-BackupAs -FileName "after-invalid.json")
            if ($after -ne $snapshots.restored) { throw "Settings changed after an invalid restore" }
            "message 'Invalid backup file format'; all 13 settings slices identical to before"
        }

        Invoke-Step "restore-cancel" {
            Open-BackupPage
            Open-PickerFromBackup -Mode restore
            Exit-PickerWithBack
            Assert-NoToast
            Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-restore-cancel.png")
            if (-not (Wait-UiText -Device $DeviceId -Pattern "Restore from Backup File" -TimeoutSeconds 5)) { throw "Not back on the backup page after cancel" }
            $after = ConvertTo-CanonicalJson (Save-BackupAs -FileName "after-restore-cancel.json")
            if ($after -ne $snapshots.restored) { throw "Settings changed after a cancelled restore" }
            "no app message logged; all settings identical to before"
        }

        Invoke-Step "save-cancel" {
            $beforeRun = Get-RemoteFileList $RunFolder
            $beforeDownload = Get-RemoteFileList $Download
            Open-BackupPage
            Open-PickerFromBackup -Mode save
            Exit-PickerWithBack
            Assert-NoToast
            Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-save-cancel.png")
            if (-not (Wait-UiText -Device $DeviceId -Pattern "Restore from Backup File" -TimeoutSeconds 5)) { throw "Not back on the backup page after cancel" }
            $newRun = Get-RemoteFileList $RunFolder | Where-Object { $beforeRun -notcontains $_ }
            $newDownload = Get-RemoteFileList $Download | Where-Object { $beforeDownload -notcontains $_ }
            if ($newRun -or $newDownload) { throw "Cancelled save created files: $(@($newRun) + @($newDownload) -join ', ')" }
            "no app message logged; no new file in Download or $RunId"
        }

        Invoke-Step "restore-survives-restart" {
            $after = ConvertTo-CanonicalJson (Save-BackupAs -Fresh -FileName "after-restart.json")
            if ($after -ne $snapshots.restored) { throw "Settings differ after force-stop + relaunch" }
            "app force-stopped and relaunched; all settings identical to the restored state"
        }
    } catch {
        Add-Result -Check "picker-round-trip" -Ok $false -Detail "$_"
    } finally {
        Remove-RunFiles
        $left = @(Get-RemoteFileList $RunFolder)
        Add-Result -Check "cleanup" -Ok (-not $left) -Detail $(if ($left) { "left in ${RunFolder}: $($left -join ', ')" } else { "removed only this run's $($script:CreatedFiles.Count) files and $($script:CreatedDirs.Count) folders" })
    }
}

Write-Host "`n=== Final Results ===" -ForegroundColor Cyan
$summary | Format-Table -AutoSize -Wrap

if ($hasFailure) {
    Write-Host "One or more checks failed." -ForegroundColor Red
    exit 1
} else {
    Write-Host "All checks passed." -ForegroundColor Green
    exit 0
}
