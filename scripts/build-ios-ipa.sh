#!/usr/bin/env sh
# Builds an unsigned .ipa for a real iPhone or iPad.
#
#   scripts/build-ios-ipa.sh [output.ipa]
#
# Run `npm ci` and `pod install` first. iOS installs signed apps only, so the
# tool that installs the file has to sign it with an Apple ID, for example
# Sideloadly or AltStore.
set -eu

REPO_ROOT="$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)"
OUTPUT="${1:-PxViewR-unsigned.ipa}"
case "$OUTPUT" in
  /*) ;;
  *) OUTPUT="$PWD/$OUTPUT" ;;
esac

ARCHIVE="$REPO_ROOT/ios/build-device/PxViewR.xcarchive"
APP="$ARCHIVE/Products/Applications/PxViewR.app"

rm -rf "$ARCHIVE"
# Not -r: this fails when the name is that of a folder.
rm -f "$OUTPUT"
cd "$REPO_ROOT/ios"
"${XCODEBUILD:-xcodebuild}" \
  -workspace PxViewR.xcworkspace \
  -scheme PxViewR \
  -configuration Release \
  -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  -derivedDataPath build-device \
  -archivePath "$ARCHIVE" \
  ARCHS=arm64 \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  archive

# xcodebuild can succeed without these, and the app would close at once.
for file in PxViewR Info.plist main.jsbundle; do
  if [ ! -s "$APP/$file" ]; then
    echo "error: $file is missing in $APP" >&2
    exit 1
  fi
done

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
mkdir "$WORK_DIR/Payload"
cp -R "$APP" "$WORK_DIR/Payload/"
cd "$WORK_DIR"
zip -qry "$OUTPUT" Payload
echo "Unsigned app: $OUTPUT"
