#!/bin/sh
# Makes a disk image (.dmg) of the game next to this file, with a shortcut to
# Applications so players can drag the game in.
#
# Run it on a Mac: double-click it (right-click > Open the first time), or run
#   sh "Make DMG.command"
# in Terminal. It uses hdiutil and ditto, which come with macOS.

cd "$(dirname "$0")" || exit 1
APP=@APP_NAME@
VOLUME=@VOLUME_NAME@
DMG=@DMG_NAME@

if [ "$(uname)" != Darwin ]; then
  echo "Please run this on a Mac: it uses hdiutil, which only macOS has."
  exit 1
fi
if [ ! -d "$APP" ]; then
  echo "Cannot find \"$APP\" next to this file. Unzip the whole download first."
  exit 1
fi

STAGE=$(mktemp -d "${TMPDIR:-/tmp}/sfm-dmg.XXXXXX") || exit 1
trap 'rm -rf "$STAGE"' EXIT
ditto "$APP" "$STAGE/$APP" || exit 1
ln -s /Applications "$STAGE/Applications" || exit 1
echo "Making $DMG ..."
hdiutil create -volname "$VOLUME" -srcfolder "$STAGE" -ov -format UDZO "$DMG" || exit 1
echo
echo "Done: $(pwd)/$DMG"
