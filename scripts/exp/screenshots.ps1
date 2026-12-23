# Login-free screen checks for the side-by-side test app (com.utopia.pxviewr.exp).
#
#   # build + install (smoke-android.ps1 verifies the APK's applicationId first)
#   cd android; ./gradlew assembleRelease -PpxviewExp=true -PreactNativeArchitectures=x86_64
#   pwsh scripts/exp/smoke-android.ps1 -Device emulator-5570 -Apk android/app/build/outputs/apk/release/app-x86_64-release.apk
#   # page assertions + system file picker round trip (clears the .exp app's data)
#   pwsh scripts/exp/screenshots.ps1 -DeviceId emulator-5570 -PickerRoundTrip
#
# Never points at the production package; use a dedicated emulator, not a personal phone.
param(
    [string]$DeviceId = "127.0.0.1:16384",
    [string]$PackageName = "com.utopia.pxviewr.exp",
    [string]$OutputDir = "smoke-out",
    [string[]]$Pages = @("home", "search", "detail", "settings", "images_viewer", "backup", "collection_export"),
    # Also drive the real Android system file picker (DocumentsUI) from the backup page:
    # save, cancelled save, restore that must change settings, invalid restore, cancelled restore.
    [switch]$PickerRoundTrip
)

$ErrorActionPreference = "Stop"
. (Join-Path $PSScriptRoot "ExpDevice.ps1")

Assert-ExpPackageName -Package $PackageName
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

Write-Host "=== PXView Exp Automated Screenshots ===" -ForegroundColor Cyan
Write-Host "Target Device: $DeviceId" -ForegroundColor Yellow
Write-Host "Package Name:  $PackageName" -ForegroundColor Yellow
Write-Host "Output Dir:    $OutputDir" -ForegroundColor Yellow

if (-not (Test-Path $OutputDir)) {
    New-Item -ItemType Directory -Force -Path $OutputDir | Out-Null
}

$devList = adb devices
if ($devList -notmatch [regex]::Escape($DeviceId)) {
    Write-Host "Connecting to $DeviceId..."
    adb connect $DeviceId | Out-Null
}

$devState = (adb -s $DeviceId get-state 2>&1).Trim()
if ($devState -ne "device") {
    Write-Error "Device $DeviceId is not ready (state: $devState). Ensure the target emulator is running on $DeviceId."
    exit 1
}

$installed = (adb -s $DeviceId shell pm path $PackageName 2>$null) -join ""
if ($installed -notmatch "^package:") {
    Write-Error "$PackageName is not installed on $DeviceId. Install the .exp APK with smoke-android.ps1 -Apk first."
    exit 1
}

$hasFailure = $false
$summary = @()

function Start-TestScreen {
    param([string]$Screen)
    adb -s $DeviceId logcat -c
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

function Open-BackupPage {
    Start-TestScreen -Screen "backup"
    if (-not (Wait-UiText -Device $DeviceId -Pattern "Restore from Backup File" -TimeoutSeconds 20)) {
        throw "Backup page did not render"
    }
}

function Open-PickerFromBackup {
    param([ValidateSet("save", "restore")][string]$Mode)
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

# DocumentsUI usually reopens the last folder; switch to Downloads only when $ExpectText is not visible.
function Select-DownloadsRoot {
    param([Parameter(Mandatory)][string]$ExpectText)
    if (Wait-UiText -Device $DeviceId -Pattern $ExpectText -TimeoutSeconds 4) { return }
    $roots = Find-UiNode -Dump (Get-UiDump -Device $DeviceId) -Pattern "Show roots"
    if ($roots) {
        Invoke-UiTap -Device $DeviceId -Node $roots
        Invoke-UiTapText -Device $DeviceId -Pattern "^Downloads$" -TimeoutSeconds 8
    }
    if (-not (Wait-UiText -Device $DeviceId -Pattern $ExpectText -TimeoutSeconds 8)) {
        throw "Picker is not showing /$ExpectText/ in Downloads"
    }
}

# Taps a node and screenshots on-device as fast as possible. The app's result
# message (PXSnackbar) is only up for ~500 ms, too short for uiautomator, so the
# frames that differ from the settled screen are kept as evidence of the message.
function Invoke-TapWithBurst {
    param([Parameter(Mandatory)]$Node, [Parameter(Mandatory)][string]$Name)
    if ($Node.bounds -notmatch '\[(\d+),(\d+)\]\[(\d+),(\d+)\]') { throw "Node has no bounds" }
    $x = [int](([int]$Matches[1] + [int]$Matches[3]) / 2)
    $y = [int](([int]$Matches[2] + [int]$Matches[4]) / 2)
    $frames = 1..14
    adb -s $DeviceId shell "rm -f /sdcard/px-burst-*.png; input tap $x $y; for i in $($frames -join ' '); do screencap -p /sdcard/px-burst-`$i.png; done" | Out-Null
    $burstDir = Join-Path $OutputDir "burst-$Name"
    New-Item -ItemType Directory -Force -Path $burstDir | Out-Null
    foreach ($i in $frames) { adb -s $DeviceId pull "/sdcard/px-burst-$i.png" (Join-Path $burstDir "$i.png") 2>&1 | Out-Null }
    adb -s $DeviceId shell "rm -f /sdcard/px-burst-*.png" | Out-Null
    $files = @($frames | ForEach-Object { Get-Item (Join-Path $burstDir "$_.png") -ErrorAction SilentlyContinue } | Where-Object { $_ })
    if (-not $files) { return 0 }
    $settled = $files[-1].Length
    # Frame 1 is usually still the closing picker; of the rest, the frame that differs
    # most from the settled screen is the one with the message bar on it.
    $transient = @($files | Select-Object -Skip 1 | Where-Object { $_.Length -ne $settled })
    if ($transient) {
        $best = $transient | Sort-Object { [Math]::Abs($_.Length - $settled) } -Descending | Select-Object -First 1
        Copy-Item $best.FullName (Join-Path $OutputDir "picker-$Name-message.png")
    }
    return $transient.Count
}

function Wait-AppBack {
    $pkg = Wait-ForegroundPackage -Device $DeviceId -Pattern ([regex]::Escape($PackageName)) -TimeoutSeconds 15
    if (-not $pkg) { throw "App did not return to the foreground" }
}

function Get-RemoteFileList {
    (adb -s $DeviceId shell ls -1 $Download 2>$null) | ForEach-Object { $_.Trim() } | Where-Object { $_ }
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
    try {
        $detail = & $Body
        $errors = Get-JsErrors
        if ($errors) { throw "logcat errors: $errors" }
        Add-Result -Check $Check -Ok $true -Detail "$detail"
    } catch {
        Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-$Check-failure.png")
        Add-Result -Check $Check -Ok $false -Detail "$_"
        adb -s $DeviceId shell input keyevent KEYCODE_BACK | Out-Null
    }
}

# Saves a backup through the system picker and returns the parsed file.
# -Fresh relaunches the app first; without it the save runs from the current
# backup page, so it reads the in-memory store as it is right now.
function Save-BackupAs {
    param([string]$FileName, [switch]$Fresh)
    if ($Fresh) { Open-BackupPage }
    Open-PickerFromBackup -Mode save
    $field = $null
    $deadline = (Get-Date).AddSeconds(10)
    while (-not $field -and (Get-Date) -lt $deadline) {
        $field = Find-UiNodeById -Dump (Get-UiDump -Device $DeviceId) -ResourceId "android:id/title" -Class "android.widget.EditText"
    }
    if (-not $field) { throw "Save picker has no file name field" }
    Select-DownloadsRoot -ExpectText "^Files in Downloads$|^Downloads$"
    $field = Find-UiNodeById -Dump (Get-UiDump -Device $DeviceId) -ResourceId "android:id/title" -Class "android.widget.EditText"
    Invoke-UiTap -Device $DeviceId -Node $field
    adb -s $DeviceId shell input keyevent KEYCODE_MOVE_END | Out-Null
    adb -s $DeviceId shell input keyevent (@("KEYCODE_DEL") * 60) | Out-Null
    adb -s $DeviceId shell input text $FileName | Out-Null
    $typed = Find-UiNodeById -Dump (Get-UiDump -Device $DeviceId) -ResourceId "android:id/title" -Class "android.widget.EditText"
    if (-not $typed -or $typed.text -ne $FileName) { throw "File name field shows '$($typed.text)', expected '$FileName'" }
    Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-save-$FileName.png")
    $save = Wait-UiText -Device $DeviceId -Pattern "^(SAVE|Save)$"
    if (-not $save) { throw "No SAVE button in the picker" }
    $script:lastMessageFrames = Invoke-TapWithBurst -Node $save -Name ([IO.Path]::GetFileNameWithoutExtension($FileName))
    Wait-AppBack
    $local = Join-Path $OutputDir $FileName
    adb -s $DeviceId pull "$Download/$FileName" $local 2>&1 | Out-Null
    if (-not (Test-Path $local)) { throw "$Download/$FileName was not written" }
    return (Get-Content $local -Raw -Encoding UTF8 | ConvertFrom-Json)
}

function Restore-FromFile {
    param([string]$FileName)
    Open-BackupPage
    Open-PickerFromBackup -Mode restore
    $pattern = "^" + [regex]::Escape($FileName) + "$"
    Select-DownloadsRoot -ExpectText $pattern
    Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-restore-$FileName.png")
    $file = Wait-UiText -Device $DeviceId -Pattern $pattern
    $script:lastMessageFrames = Invoke-TapWithBurst -Node $file -Name ([IO.Path]::GetFileNameWithoutExtension($FileName))
    Wait-AppBack
}

if ($PickerRoundTrip) {
    $stamp = Get-Date -Format "yyyyMMddHHmmss"
    $fixtureDir = Join-Path $PSScriptRoot "fixtures"
    $validName = "px1695-restore-$stamp.json"
    $invalidName = "px1695-invalid-$stamp.json"
    # Start from a clean .exp app state (default settings) and no leftover test files.
    adb -s $DeviceId shell pm clear $PackageName | Out-Null
    adb -s $DeviceId shell "rm -f /sdcard/Download/px1695-*.json" | Out-Null
    adb -s $DeviceId push (Join-Path $fixtureDir "restore-dark-theme.json") "$Download/$validName" | Out-Null
    adb -s $DeviceId push (Join-Path $fixtureDir "invalid-backup.json") "$Download/$invalidName" | Out-Null
    # Make the pushed files visible to DocumentsUI immediately.
    adb -s $DeviceId shell content call --uri content://media/external/file --method scan_volume --arg external_primary 2>$null | Out-Null

    Invoke-Step "save-backup" {
        $saved = Save-BackupAs -Fresh -FileName "px1695-save-$stamp.json"
        if (-not $saved.data -or -not $saved.appVersion) { throw "Saved backup lacks appVersion/data" }
        "saved $Download/px1695-save-$stamp.json with $(@($saved.data.PSObject.Properties).Count) data keys"
    }

    Invoke-Step "save-cancel" {
        $before = @(Get-RemoteFileList)
        Open-BackupPage
        Open-PickerFromBackup -Mode save
        adb -s $DeviceId shell input keyevent KEYCODE_BACK | Out-Null
        Wait-AppBack
        Start-Sleep -Seconds 2
        $dump = Get-UiDump -Device $DeviceId -SaveTo (Join-Path $OutputDir "picker-save-cancel-ui.xml")
        Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-save-cancel.png")
        if (Find-UiNode -Dump $dump -Pattern "Backup successfully|Backup operation failed") { throw "Cancelled save still showed a result message" }
        if (-not (Find-UiNode -Dump $dump -Pattern "Restore from Backup File")) { throw "Not back on the backup page after cancel" }
        $after = @(Get-RemoteFileList)
        $new = $after | Where-Object { $before -notcontains $_ }
        if ($new) { throw "Cancelled save created files: $($new -join ', ')" }
        "back on backup page, no message, no new file"
    }

    Invoke-Step "restore-cancel" {
        Open-BackupPage
        Open-PickerFromBackup -Mode restore
        adb -s $DeviceId shell input keyevent KEYCODE_BACK | Out-Null
        Wait-AppBack
        Start-Sleep -Seconds 2
        $dump = Get-UiDump -Device $DeviceId -SaveTo (Join-Path $OutputDir "picker-restore-cancel-ui.xml")
        Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-restore-cancel.png")
        if (Find-UiNode -Dump $dump -Pattern "restore successfully|Invalid backup file") { throw "Cancelled restore still showed a result message" }
        if (-not (Find-UiNode -Dump $dump -Pattern "Restore from Backup File")) { throw "Not back on the backup page after cancel" }
        "back on backup page, no message"
    }

    Invoke-Step "restore-invalid" {
        Restore-FromFile -FileName $invalidName
        $frames = $script:lastMessageFrames
        Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-restore-invalid.png")
        $check = Save-BackupAs -FileName "px1695-after-invalid-$stamp.json"
        if ($check.data.theme.name -eq "DARK") { throw "Invalid restore changed the theme" }
        if (@($check.data.highlightTags.items) -contains "PX1695TAG") { throw "Invalid restore changed highlightTags" }
        "app alive, settings unchanged (theme=$($check.data.theme.name)); message frames captured: $frames"
    }

    Invoke-Step "restore-valid" {
        Restore-FromFile -FileName $validName
        $frames = $script:lastMessageFrames
        Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-restore-valid.png")
        # Read the live store back out (no relaunch): proves the restore took effect in-app.
        $check = Save-BackupAs -FileName "px1695-after-restore-$stamp.json"
        if ($check.data.theme.name -ne "DARK") { throw "theme is '$($check.data.theme.name)', expected DARK" }
        if (@($check.data.highlightTags.items) -notcontains "PX1695TAG") { throw "highlightTags missing PX1695TAG" }
        if (@($check.data.searchHistory.items) -notcontains "px1695-query") { throw "searchHistory missing px1695-query" }
        Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-restore-valid-applied.png")
        "theme=DARK, highlightTags+searchHistory restored; message frames captured: $frames"
    }

    Invoke-Step "restore-survives-restart" {
        $check = Save-BackupAs -Fresh -FileName "px1695-after-restart-$stamp.json"
        Save-Screenshot -Device $DeviceId -Path (Join-Path $OutputDir "picker-after-restart.png")
        if ($check.data.theme.name -ne "DARK") { throw "after app restart theme is '$($check.data.theme.name)'" }
        if (@($check.data.highlightTags.items) -notcontains "PX1695TAG") { throw "after app restart highlightTags lost PX1695TAG" }
        "app force-stopped and relaunched; restored settings still present"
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
