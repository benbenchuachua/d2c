#!/usr/bin/env bash
# Builds the two release files into dist/:
#   d2c-chrome-extension-v<version>.zip   upload this to the Chrome Web Store
#   D2C-mac-v<version>.zip                attach this to the GitHub release
# plus SHA256SUMS.txt for both.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist

# Chrome extension: only what Chrome needs. No dev pages, no store notes.
VERSION=$(python3 -c 'import json; print(json.load(open("chrome-extension/manifest.json"))["version"])')
CHROME_ZIP="dist/d2c-chrome-extension-v$VERSION.zip"
rm -f "$CHROME_ZIP"
(cd chrome-extension && zip -qr -X "../$CHROME_ZIP" manifest.json background.js overlay.js canvas.html canvas.js mic.html mic.js review.html review.js grant.html grant.js icons \
  -x '*.DS_Store')
echo "Chrome: $CHROME_ZIP"

# Mac app: universal build, zipped the way Finder does it so it unzips cleanly.
MAC_VERSION=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' mac-notch-app/Resources/Info.plist)
MAC_ZIP="dist/D2C-mac-v$MAC_VERSION.zip"
(cd mac-notch-app && ./scripts/build-app.sh universal >/dev/null)
rm -f "$MAC_ZIP"
ditto -c -k --sequesterRsrc --keepParent "mac-notch-app/build/Draw to Claude.app" "$MAC_ZIP"
echo "Mac:    $MAC_ZIP ($(lipo -archs "mac-notch-app/build/Draw to Claude.app/Contents/MacOS/DrawToClaude"))"

(cd dist && shasum -a 256 "$(basename "$CHROME_ZIP")" "$(basename "$MAC_ZIP")" > SHA256SUMS.txt)
cat dist/SHA256SUMS.txt
