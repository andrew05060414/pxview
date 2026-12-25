#!/usr/bin/env sh
# Checks that a Release simulator build really runs on an iPhone or iPad.
#
#   scripts/ios-launch-check.sh path/to/PxViewR.app [output-dir]
#
# It creates its own simulator, starts the app, opens the test screens that
# need no login, and deletes the simulator again. It fails when the app
# crashes, when a test screen does not open or looks exactly like the one
# before, and when there is no screenshot to tell. Only the test app reports
# its screen: of the real app, only the process is checked. Screenshots, the
# app's log, crash reports and summary.txt end up in a new folder run-* in
# output-dir, so that nothing of an earlier run can pass for a result.
#
# PXVIEW_IOS_SIMULATOR="iPhone 15" picks another device type, and "iPad" the
# newest iPad there is. Without it, it is an iPhone.
# PXVIEW_IOS_LANDSCAPE=1 opens the test screens in landscape, on an iPad only:
# simctl cannot turn a simulator, so the test app allows nothing else.
# In portrait the page of detail_end fits on an iPad: it cannot scroll, looks
# like detail, and that check fails.
set -u

APP_PATH="${1:-}"
OUTPUT_DIR="${2:-ios-launch-check}"
SCREEN_TIMEOUT="${PXVIEW_IOS_SCREEN_TIMEOUT:-90}"
SETTLE_SECONDS="${PXVIEW_IOS_SETTLE_SECONDS:-6}"
CRASH_REPORT_TIMEOUT="${PXVIEW_IOS_CRASH_REPORT_TIMEOUT:-30}"

HELPER="$(CDPATH= cd -- "$(dirname "$0")" && pwd)/ios-launch-check.js"
CRASH_REPORTS="$HOME/Library/Logs/DiagnosticReports"
PROCESS_NAME="PxViewR"
TEST_BUNDLE_ID="com.utopia.pxviewr.exp"

device=""
log_pid=""
failures=0
previous_screenshot=""
home_end_flag=""
[ -n "${PXVIEW_IOS_LANDSCAPE:-}" ] && home_end_flag="--landscape"

say() {
  echo "$*"
  echo "$*" >>"$OUTPUT_DIR/summary.txt"
}

fail() {
  failures=$((failures + 1))
  say "FAIL  $*"
}

stop() {
  fail "$*"
  exit 1
}

# macOS has no timeout(1), and simctl sometimes hangs on CI machines.
with_timeout() {
  limit=$(($1 * 5))
  shift
  "$@" &
  command_pid=$!
  while kill -0 "$command_pid" 2>/dev/null; do
    if [ "$limit" -le 0 ]; then
      echo "Timed out: $*" >&2
      kill -9 "$command_pid" 2>/dev/null
      wait "$command_pid" 2>/dev/null
      return 124
    fi
    limit=$((limit - 1))
    sleep 0.2
  done
  wait "$command_pid"
}

new_crash_reports() {
  find "$CRASH_REPORTS" -name "$PROCESS_NAME*.ips" -newer "$1" 2>/dev/null
}

cleanup() {
  status=$?
  trap - EXIT INT TERM HUP
  [ -n "$log_pid" ] && kill "$log_pid" 2>/dev/null
  if [ -n "$device" ]; then
    if [ "$failures" -gt 0 ] || [ "$status" -ne 0 ]; then
      cp "$HOME/Library/Logs/CoreSimulator/CoreSimulator.log" "$OUTPUT_DIR/" 2>/dev/null
    fi
    with_timeout 60 xcrun simctl shutdown "$device" 2>/dev/null
    with_timeout 60 xcrun simctl delete "$device"
  fi
  rm -rf "$work_dir"
  exit "$status"
}

# These two print the reason of a failure, so that the CI log is enough.
print_crashes() {
  new_crash_reports "$1" | while IFS= read -r report; do
    cp "$report" "$OUTPUT_DIR/"
    node "$HELPER" crash-summary "$report"
  done
}

print_log_errors() {
  echo "--- last errors in app.log ---"
  grep -iE "exception|fatal|error" "$OUTPUT_DIR/app.log" | tail -n 30 | cut -c 1-1000
  echo "---"
}

# launch <bundle id> [arguments]: sets app_pid
launch() {
  app_pid=""
  probe_nonce=""
  touch "$launch_marker"
  for attempt in 1 2 3; do
    # an attempt that fails can still have opened the screen
    rm -f "$shown_screen_file" "$home_end_file" || {
      echo "cannot clear the previous route marker" >&2
      return 1
    }
    # prints "<bundle id>: <pid>"; a simulated app is a normal process here
    if [ "${2:-}" = -test_screen ] && [ "${3:-}" = home_end ]; then
      # A launch retry must not accept geometry from the terminated app.
      probe_nonce="$probe_seed$attempt"
      launched="$(with_timeout 90 xcrun simctl launch --terminate-running-process "$device" "$1" -test_screen "home_end@$probe_nonce")"
    else
      launched="$(with_timeout 90 xcrun simctl launch --terminate-running-process "$device" "$@")"
    fi
    app_pid="$(printf '%s\n' "$launched" | sed -n 's/^.*: \([0-9][0-9]*\)$/\1/p')"
    [ -n "$app_pid" ] && return 0
    echo "simctl launch failed (attempt $attempt)"
    sleep 5
  done
  return 1
}

# take_screenshot <file>: fails unless simctl wrote the file just now
take_screenshot() {
  rm -f "$1" &&
    with_timeout 60 xcrun simctl io "$device" screenshot --type=png "$1" >"$work_dir/screenshot.log" 2>&1 &&
    [ -f "$1" ] && [ ! -L "$1" ] && [ -s "$1" ] && return
  echo "simctl screenshot failed:"
  cat "$work_dir/screenshot.log"
  rm -rf "$1"
  return 1
}

is_alive() {
  kill -0 "$app_pid" 2>/dev/null
}

# check <name> <expected route, or empty> <bundle id> [arguments]
check() {
  name=$1
  expected=$2
  shift 2
  screenshot="$OUTPUT_DIR/$name.png"
  shown=""

  if ! launch "$@"; then
    fail "$name: simctl could not start the app"
    return
  fi

  if [ -n "$expected" ]; then
    waited=0
    while is_alive && [ "$waited" -lt "$SCREEN_TIMEOUT" ]; do
      shown="$(cat "$shown_screen_file" 2>/dev/null)"
      if [ "$shown" = "$expected" ]; then
        if [ "$name" != home_end ] ||
          node "$HELPER" check-home-end "$home_end_file" "$probe_nonce" ${home_end_flag:+"$home_end_flag"} >/dev/null 2>&1; then
          break
        fi
      fi
      sleep 1
      waited=$((waited + 1))
    done
  fi
  # a crash is often a little later than the first picture
  sleep "$SETTLE_SECONDS"

  # simctl is known to fail at this now and then
  captured=yes
  take_screenshot "$screenshot" || { sleep 2 && take_screenshot "$screenshot"; } || captured=""

  # after the screenshot: it shows the app only if that was still running
  if ! is_alive; then
    fail "$name: the app crashed"
    # macOS writes the report some seconds later
    waited=0
    while [ -z "$(new_crash_reports "$launch_marker")" ] && [ "$waited" -lt "$CRASH_REPORT_TIMEOUT" ]; do
      sleep 1
      waited=$((waited + 1))
    done
    print_crashes "$launch_marker"
    print_log_errors
    return
  fi
  # the same goes for the screen: the app may have left it again
  [ "$shown" = "$expected" ] && shown="$(cat "$shown_screen_file" 2>/dev/null)"

  if [ "$shown" != "$expected" ]; then
    fail "$name: expected the screen $expected, but the app shows '${shown:-nothing, it is stuck on the splash or loading screen}'"
    print_log_errors
  elif [ -z "$captured" ]; then
    fail "$name: no screenshot, simctl failed twice"
  elif [ "$name" = home_end ] &&
    { [ ! -f "$home_end_file" ] || [ -L "$home_end_file" ] ||
      ! cp "$home_end_file" "$OUTPUT_DIR/home_end.json"; }; then
    fail "$name: missing or unreadable geometry evidence"
  elif [ "$name" = home_end ] &&
    ! probe_summary="$(node "$HELPER" check-home-end "$OUTPUT_DIR/home_end.json" "$probe_nonce" ${home_end_flag:+"$home_end_flag"} 2>&1)"; then
    fail "$name: $probe_summary"
  elif [ -z "$expected" ]; then
    say "ok    $name: the process stayed alive (what it shows is not checked)"
  else
    compared=1
    if [ -n "$previous_screenshot" ]; then
      cmp -s "$previous_screenshot" "$screenshot"
      compared=$?
    fi
    case $compared in
      0) fail "$name: looks exactly like $previous_screenshot, probably nothing is drawn" ;;
      1)
        say "ok    $name: opened $shown"
        [ "$name" != home_end ] || say "home_end: $probe_summary"
        ;;
      *) fail "$name: cannot compare the screenshot with $previous_screenshot" ;;
    esac
  fi
  [ -n "$expected" ] && [ -n "$captured" ] && previous_screenshot="$screenshot"
}

if [ -z "$APP_PATH" ]; then
  echo "Usage: $0 path/to/PxViewR.app [output-dir]" >&2
  exit 2
fi
mkdir -p "$OUTPUT_DIR" || exit 1
output_root="$(CDPATH= cd -- "$OUTPUT_DIR" && pwd)" || exit 1
OUTPUT_DIR="$(mktemp -d "$output_root/run-XXXXXXXX")" || exit 1
# CI uploads this folder only.
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "evidence_dir=${OUTPUT_DIR##*/}" >>"$GITHUB_OUTPUT" || exit 1
fi
: >"$OUTPUT_DIR/summary.txt"
work_dir="$(mktemp -d)" || exit 1
probe_seed="$(basename "$work_dir" | tr -cd '[:alnum:]' | tr '[:upper:]' '[:lower:]')"
[ -n "$probe_seed" ] || exit 1
launch_marker="$work_dir/launched"
start_marker="$work_dir/started"
touch "$start_marker"
trap cleanup EXIT
trap 'exit 130' INT TERM HUP

[ -f "$APP_PATH/Info.plist" ] || stop "$APP_PATH is not a built app"
# Without it the app waits for a Metro server that does not exist.
[ -s "$APP_PATH/main.jsbundle" ] || stop "$APP_PATH has no main.jsbundle, build the Release configuration"
APP_BUNDLE_ID="$(plutil -extract CFBundleIdentifier raw -o - "$APP_PATH/Info.plist")" ||
  stop "cannot read the bundle id of $APP_PATH"

# The test screens work only under their own bundle id. Building the app a
# second time for that takes 15 minutes, and changing the id in a copy is
# enough: iOS and the app read it from Info.plist at run time only, and nothing
# in the app is tied to it (no entitlements, app groups, extensions or push).
# Info.plist is part of the signature, so sign again: frameworks first, since
# the signature of the app covers theirs. "-" needs no certificate, and the
# simulator accepts it. Without entitlements there is no keychain, exactly as
# in the CI build; the app uses it only for the optional PXRead reporter.
test_app="$work_dir/PxViewR.app"
cp -R "$APP_PATH" "$test_app"
plutil -replace CFBundleIdentifier -string "$TEST_BUNDLE_ID" "$test_app/Info.plist" ||
  stop "cannot change the bundle id"
if [ -n "${PXVIEW_IOS_LANDSCAPE:-}" ]; then
  plutil -replace "UISupportedInterfaceOrientations~ipad" \
    -json '["UIInterfaceOrientationLandscapeLeft","UIInterfaceOrientationLandscapeRight"]' \
    "$test_app/Info.plist" || stop "cannot change the orientations"
fi
xattr -cr "$test_app"
for framework in "$test_app"/Frameworks/*; do
  [ -e "$framework" ] || continue
  codesign --force --sign - --timestamp=none "$framework" || stop "cannot sign $framework"
done
codesign --force --sign - --timestamp=none "$test_app" || stop "cannot sign the test app"

# prints "<device type> <runtime>"
with_timeout 180 xcrun simctl list -j >"$work_dir/simulators.json" || stop "simctl does not work"
xcode_version="$(with_timeout 30 xcodebuild -version)" || stop "cannot read Xcode version"
[ -n "$xcode_version" ] || stop "empty Xcode version"
say "Xcode: $xcode_version"
sdk_version="$(with_timeout 30 xcrun --sdk iphonesimulator --show-sdk-version)" ||
  stop "cannot read the simulator SDK version"
[ -n "$sdk_version" ] || stop "empty simulator SDK version"
say "Selected simulator SDK: $sdk_version"
app_sdk="$(plutil -extract DTSDKName raw -o - "$APP_PATH/Info.plist" 2>/dev/null)" || app_sdk=""
app_sdk_build="$(plutil -extract DTSDKBuild raw -o - "$APP_PATH/Info.plist" 2>/dev/null)" || app_sdk_build=""
say "Built app SDK: ${app_sdk:-not recorded} (build ${app_sdk_build:-not recorded})"
simulator="$(node "$HELPER" pick-simulator "$work_dir/simulators.json" "$sdk_version")" ||
  stop "no usable ${PXVIEW_IOS_SIMULATOR:-iPhone} simulator"
say "Simulator: $simulator"
say "Simulator runtime: ${simulator#* }"
device="$(with_timeout 120 xcrun simctl create "PxViewR launch check" "${simulator% *}" "${simulator#* }")" ||
  stop "cannot create a simulator"

# The first start of a new simulator takes minutes on a CI machine.
with_timeout 600 xcrun simctl bootstatus "$device" -b || stop "the simulator did not start"
# always the same clock and battery, so that screenshots can be compared
with_timeout 60 xcrun simctl status_bar "$device" override --time 9:41 --batteryState charged --batteryLevel 100
xcrun simctl spawn "$device" log stream --level info --style compact \
  --predicate "process == \"$PROCESS_NAME\"" >"$OUTPUT_DIR/app.log" 2>&1 &
log_pid=$!

for app in "$APP_PATH" "$test_app"; do
  with_timeout 180 xcrun simctl install "$device" "$app" ||
    with_timeout 180 xcrun simctl install "$device" "$app" ||
    stop "cannot install $app"
done
container="$(xcrun simctl get_app_container "$device" "$TEST_BUNDLE_ID" data)" ||
  stop "cannot find the data of the test app"
# written by reportShownScreen() in src/common/helpers/expTestHarness.js
shown_screen_file="$container/Library/Caches/exp-shown-screen.txt"
home_end_file="$container/Library/Caches/exp-home-end.json"

check app "" "$APP_BUNDLE_ID"
# Before the test screens: they log a mock user in, and the app remembers it.
check login Auth "$TEST_BUNDLE_ID"
check home Main/Recommended "$TEST_BUNDLE_ID" -test_screen home
check home_end Main/Recommended "$TEST_BUNDLE_ID" -test_screen home_end
check trending Main/Trending "$TEST_BUNDLE_ID" -test_screen trending
check ranking_preview Main/RankingPreview "$TEST_BUNDLE_ID" -test_screen ranking_preview
check new_works Main/NewWorks "$TEST_BUNDLE_ID" -test_screen new_works
check my_page Main/MyPageTab "$TEST_BUNDLE_ID" -test_screen my_page
check search SearchResult "$TEST_BUNDLE_ID" -test_screen search
check detail Detail "$TEST_BUNDLE_ID" -test_screen detail
check detail_end Detail "$TEST_BUNDLE_ID" -test_screen detail_end
check novel_detail NovelDetail "$TEST_BUNDLE_ID" -test_screen novel_detail
check novel_reader NovelReader "$TEST_BUNDLE_ID" -test_screen novel_reader
check images_viewer ImagesViewer "$TEST_BUNDLE_ID" -test_screen images_viewer
check ranking_end Ranking "$TEST_BUNDLE_ID" -test_screen ranking_end
check ranking_dark Ranking "$TEST_BUNDLE_ID" -test_screen ranking_dark
check settings Settings "$TEST_BUNDLE_ID" -test_screen settings
check settings_dark Settings "$TEST_BUNDLE_ID" -test_screen settings_dark
check search_settings TrendingSearchSettings "$TEST_BUNDLE_ID" -test_screen search_settings
check backup Backup "$TEST_BUNDLE_ID" -test_screen backup

# e.g. a crash while the next screen was started
if [ "$failures" -eq 0 ] && [ -n "$(new_crash_reports "$start_marker")" ]; then
  fail "the app crashed between two checks"
  print_crashes "$start_marker"
fi

if [ "$failures" -gt 0 ]; then
  say "$failures failed, see $OUTPUT_DIR"
  exit 1
fi
say "Real app: the process stayed alive, what it shows was not checked"
say "Test app: opened every screen listed above, no two in a row look the same"
