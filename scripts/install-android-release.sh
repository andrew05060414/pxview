#!/usr/bin/env sh
set -eu

REPO_ROOT="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
RELEASE_DIR="$REPO_ROOT/android/app/build/outputs/apk/release"
DEVICE_ABI=""
if RAW_ABI="$(adb shell getprop ro.product.cpu.abi 2>/dev/null)"; then
  DEVICE_ABI="$(printf '%s' "$RAW_ABI" | tr -d '[:space:]')"
fi
case "$DEVICE_ABI" in
  ''|*[!A-Za-z0-9_-]*)
    DEVICE_ABI=""
    ;;
esac

APK_PATH=""
if [ -n "$DEVICE_ABI" ] && [ -f "$RELEASE_DIR/app-$DEVICE_ABI-release.apk" ]; then
  APK_PATH="$RELEASE_DIR/app-$DEVICE_ABI-release.apk"
else
  for candidate in app-universal-release.apk app-release.apk; do
    if [ -f "$RELEASE_DIR/$candidate" ]; then
      APK_PATH="$RELEASE_DIR/$candidate"
      break
    fi
  done
fi

if [ -z "$APK_PATH" ]; then
  echo "Release APK not found under $RELEASE_DIR" >&2
  exit 1
fi

adb install -r "$APK_PATH"
