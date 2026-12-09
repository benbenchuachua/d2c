#!/usr/bin/env bash
# Builds "Draw to Claude.app" into ./build. Needs Xcode or the Command Line Tools.
set -euo pipefail
cd "$(dirname "$0")/.."

# ./scripts/build-app.sh             this Mac's CPU only (fast, for development)
# ./scripts/build-app.sh universal   Apple silicon + Intel, for the download
CONFIG="release"
ARCHS=()
if [[ "${1:-}" == "universal" ]]; then ARCHS=(--arch arm64 --arch x86_64); elif [[ -n "${1:-}" ]]; then CONFIG="$1"; fi
APP="build/Draw to Claude.app"

swift build -c "$CONFIG" "${ARCHS[@]+"${ARCHS[@]}"}"
BIN="$(swift build -c "$CONFIG" "${ARCHS[@]+"${ARCHS[@]}"}" --show-bin-path)/DrawToClaude"

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$BIN" "$APP/Contents/MacOS/DrawToClaude"
cp Resources/Info.plist "$APP/Contents/Info.plist"

ICONSET="build/AppIcon.iconset"
rm -rf "$ICONSET"
swift scripts/make_icon.swift iconset "$ICONSET" >/dev/null
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"
rm -rf "$ICONSET"

# Ad-hoc signature so macOS can remember the Screen Recording / Accessibility
# grants. Rebuilding changes the signature, so you may need to grant them again.
# Hardened runtime: no DYLD_* injection or unsigned libraries riding on those
# grants. The only entitlement is the mic (speech), which the runtime blocks
# otherwise.
codesign --force --options runtime --entitlements scripts/DrawToClaude.entitlements --sign - "$APP"
codesign --verify --strict "$APP"

echo "Built $APP"
