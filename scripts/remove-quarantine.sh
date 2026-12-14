#!/usr/bin/env bash
#
# Remove the macOS quarantine attribute from a single DataDeck.app so a
# PERSONAL, ad-hoc-signed (not notarized) build can be launched.
#
# This does NOT disable Gatekeeper or SIP globally. It only clears the
# com.apple.quarantine xattr on the exact bundle you point it at.
#
# Only run this AFTER you:
#   1. Downloaded DataDeck from the intended official GitHub Release.
#   2. Verified the DMG/zip SHA-256 against the published checksums.
#   3. Confirmed the path is the DataDeck app you intend to run.
#
# Usage: scripts/remove-quarantine.sh "/Applications/DataDeck.app"
set -euo pipefail

APP="${1:-}"
if [ -z "$APP" ]; then
  echo "usage: $0 \"/Applications/DataDeck.app\"" >&2
  exit 2
fi

# Resolve symlinks/trailing slash but keep the path explicit (no guessing).
if [ ! -d "$APP" ]; then
  echo "error: not a directory: $APP" >&2
  exit 2
fi

# Confirm this is actually DataDeck and not some other app the user mistyped.
PLIST="$APP/Contents/Info.plist"
if [ "$(basename "$APP")" != "DataDeck.app" ] || [ ! -f "$PLIST" ]; then
  echo "error: $APP does not look like DataDeck.app (expected a DataDeck.app bundle)" >&2
  exit 2
fi
BUNDLE_ID="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$PLIST" 2>/dev/null || true)"
if [ "$BUNDLE_ID" != "io.datadeck.desktop" ]; then
  echo "error: bundle identifier is '$BUNDLE_ID', expected 'io.datadeck.desktop'" >&2
  exit 2
fi

echo "This will remove the quarantine attribute from:"
echo "  $APP"
echo
echo "Only do this for a build you downloaded from the official DataDeck"
echo "release and whose SHA-256 you verified. This app is ad-hoc signed and"
echo "NOT notarized by Apple; removing quarantine does not make it trusted."
echo
printf "Type 'yes' to continue: "
read -r CONFIRM
if [ "$CONFIRM" != "yes" ]; then
  echo "aborted"
  exit 1
fi

xattr -dr com.apple.quarantine "$APP"
echo "done: quarantine cleared on $APP"
