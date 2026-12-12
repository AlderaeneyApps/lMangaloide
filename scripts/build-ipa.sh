#!/bin/bash
# Builds ios/App/output/lMangaloide.ipa with Xcode's command line tools (macOS only).
#
#   npm run build:ipa                          unsigned, to be signed by a sideloading tool
#   IOS_TEAM_ID=XXXXXXXXXX npm run build:ipa   signed with that Apple developer team
#
# A signed build is for registered test devices unless IOS_EXPORT_METHOD says
# otherwise: debugging (the default), release-testing or app-store-connect.
set -euo pipefail

NAME=lMangaloide
TEAM="${IOS_TEAM_ID:-}"
METHOD="${IOS_EXPORT_METHOD:-debugging}"

if ! xcodebuild -version; then
  echo "xcodebuild isn't available. Install Xcode on a Mac, then run: npm run fix-xcode" >&2
  exit 1
fi

cd "$(dirname "$0")/.."
npm run remove:sql:wasm
npm run build
npx cap sync ios

cd ios/App
OUTPUT="$PWD/output"
ARCHIVE="$OUTPUT/$NAME.xcarchive"
rm -rf "$OUTPUT"
mkdir -p "$OUTPUT"

archive() {
  xcodebuild archive -project App.xcodeproj -scheme App -configuration Release \
    -destination generic/platform=iOS -archivePath "$ARCHIVE" "$@"
}

if [ -n "$TEAM" ]; then
  archive -allowProvisioningUpdates DEVELOPMENT_TEAM="$TEAM"

  cat > "$OUTPUT/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>destination</key>
	<string>export</string>
	<key>method</key>
	<string>$METHOD</string>
	<key>signingStyle</key>
	<string>automatic</string>
	<key>teamID</key>
	<string>$TEAM</string>
</dict>
</plist>
PLIST
  xcodebuild -exportArchive -allowProvisioningUpdates -archivePath "$ARCHIVE" \
    -exportPath "$OUTPUT/export" -exportOptionsPlist "$OUTPUT/ExportOptions.plist"
  # Xcode names it after the scheme.
  mv "$OUTPUT"/export/*.ipa "$OUTPUT/$NAME.ipa"
  KIND="signed by team $TEAM"
else
  archive CODE_SIGNING_ALLOWED=NO

  # An .ipa is a zip with the app inside a Payload folder.
  mkdir "$OUTPUT/Payload"
  cp -R "$ARCHIVE"/Products/Applications/*.app "$OUTPUT/Payload/"
  (cd "$OUTPUT" && zip -qry "$NAME.ipa" Payload)
  rm -rf "$OUTPUT/Payload"
  KIND="unsigned: it must be signed before it can be installed"
fi

echo
echo "Built $OUTPUT/$NAME.ipa ($KIND)"
