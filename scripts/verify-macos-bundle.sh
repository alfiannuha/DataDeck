#!/usr/bin/env bash
#
# Verify a locally built macOS Tauri bundle before publishing.
#
# Fails (exit 1) if the app is not validly (ad-hoc) signed, the bundle has no
# _CodeSignature seal, the Go sidecar is unsigned or the wrong arch, the DMG is
# corrupt, or the updater signature is missing. This guards the
# "DataDeck is damaged and can't be opened" regression.
#
# Usage:
#   scripts/verify-macos-bundle.sh [BUNDLE_DIR]
#   # BUNDLE_DIR defaults to the aarch64 release bundle. Pass the
#   # <...>/release/bundle directory (parent of macos/ and dmg/).
set -euo pipefail

BUNDLE="${1:-frontend/src-tauri/target/aarch64-apple-darwin/release/bundle}"
APP="$BUNDLE/macos/DataDeck.app"
SIDECAR="$APP/Contents/MacOS/datadeck-backend"
MAINBIN="$APP/Contents/MacOS/datadeck"
UPD="$BUNDLE/macos/DataDeck.app.tar.gz"
DMG="$(ls "$BUNDLE"/dmg/*.dmg 2>/dev/null | head -1 || true)"

fail() { echo "FAIL: $*" >&2; exit 1; }
ok() { echo "ok:   $*"; }

[ -d "$APP" ] || fail "app not found: $APP"

# 1. Bundle must be signed (CodeResources seal present).
[ -f "$APP/Contents/_CodeSignature/CodeResources" ] \
  || fail "missing Contents/_CodeSignature/CodeResources — bundle was not codesigned (set bundle.macOS.signingIdentity \"-\")"
ok "_CodeSignature present"

# 2. Strict bundle signature verification.
codesign --verify --deep --strict --verbose=2 "$APP" >/dev/null 2>&1 \
  || fail "codesign --verify --deep --strict failed (would be reported as 'damaged')"
ok "codesign --verify --deep --strict"

# 3. Sidecar signed + arch matches the main executable.
[ -f "$SIDECAR" ] || fail "sidecar not found: $SIDECAR"
codesign --verify --strict "$SIDECAR" >/dev/null 2>&1 || fail "sidecar signature invalid: $SIDECAR"
APP_ARCHS="$(lipo -archs "$MAINBIN")"
SIDE_ARCHS="$(lipo -archs "$SIDECAR")"
[ "$APP_ARCHS" = "$SIDE_ARCHS" ] || fail "sidecar arch ($SIDE_ARCHS) != app arch ($APP_ARCHS)"
ok "sidecar signed, arch=$SIDE_ARCHS"

# 4. Updater bundle + signature (required for auto-update).
[ -f "$UPD" ] || fail "missing updater bundle: $UPD"
[ -f "$UPD.sig" ] || fail "missing updater signature: $UPD.sig (set TAURI_SIGNING_PRIVATE_KEY and rebuild)"
ok "updater bundle + signature present"

# 5. DMG integrity + checksums.
[ -n "$DMG" ] || fail "no DMG found in $BUNDLE/dmg"
hdiutil verify "$DMG" >/dev/null 2>&1 || fail "hdiutil verify failed: $DMG"
ok "DMG integrity: $(basename "$DMG")"
echo "--- SHA-256 ---"
shasum -a 256 "$DMG" "$UPD" "$UPD.sig"
echo "PASS: $APP is validly ad-hoc signed (PERSONAL / NOT NOTARIZED)."
