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
[ "$#" -le 1 ] || { echo "usage: $0 [output.ipa]" >&2; exit 2; }
OUTPUT="${1-PxViewR-unsigned.ipa}"
case "${OUTPUT##*/}" in
  ?*.ipa) ;;
  *) echo "error: output must name an .ipa file" >&2; exit 2 ;;
esac
case "$OUTPUT" in
  /*) ;;
  *) OUTPUT="$PWD/$OUTPUT" ;;
esac

# Resolve the output parent once; it must already exist.
PARENT="$(CDPATH= cd -P -- "$(dirname "$OUTPUT")" && pwd -P)"
OUTPUT="$PARENT/${OUTPUT##*/}"
valid_destination() {
  if [ -L "$OUTPUT" ] || { [ -e "$OUTPUT" ] && [ ! -f "$OUTPUT" ]; }; then
    echo "error: refusing a link or non-regular IPA destination: $OUTPUT" >&2
    return 1
  fi
}
valid_destination

WORK_DIR="$(mktemp -d)"
STAGE=""
cleanup() {
  rm -rf "$WORK_DIR"
  [ -z "$STAGE" ] || rm -rf "$STAGE"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
# The final rename must stay on the same filesystem as the destination.
STAGE="$(mktemp -d "$PARENT/.pxview-ipa.XXXXXXXX")"
ARCHIVE="$WORK_DIR/PxViewR.xcarchive"
APP="$ARCHIVE/Products/Applications/PxViewR.app"

cd "$REPO_ROOT/ios"
"${XCODEBUILD:-xcodebuild}" \
  -workspace PxViewR.xcworkspace \
  -scheme PxViewR \
  -configuration Release \
  -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  -derivedDataPath "$WORK_DIR/DerivedData" \
  -archivePath "$ARCHIVE" \
  ARCHS=arm64 \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  CODE_SIGN_IDENTITY="" \
  archive

# xcodebuild can succeed without these, and the app would close at once.
for file in PxViewR Info.plist main.jsbundle; do
  if [ ! -f "$APP/$file" ] || [ ! -s "$APP/$file" ]; then
    echo "error: $file is missing in $APP" >&2
    exit 1
  fi
done

mkdir "$WORK_DIR/Payload"
cp -R "$APP" "$WORK_DIR/Payload/"
cd "$WORK_DIR"
zip -qry "$STAGE/package.ipa" Payload
# Check the completed candidate before touching an existing good IPA.
unzip -tq "$STAGE/package.ipa" >/dev/null
valid_destination
# Unlike mv, rename never treats a directory destination as a container.
node -e 'require("node:fs").renameSync(process.argv[1], process.argv[2])' "$STAGE/package.ipa" "$OUTPUT"
echo "Unsigned app: $OUTPUT"
