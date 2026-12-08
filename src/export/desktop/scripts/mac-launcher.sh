#!/bin/sh
# @TITLE_COMMENT@ - a game made with Simple FPS Maker - Retro.
#
# The program of the macOS app. It copies game.html from the app to
# ~/Library/Application Support/<game id>/ and opens it as an app window in
# Google Chrome, Microsoft Edge, Brave or Chromium (whichever is installed),
# with its own browser profile next to it for saves. Without any of those it
# opens the game in Safari. "--print-command" prints the command instead.

GAME_ID=@GAME_ID@
GAME_TITLE=@GAME_TITLE@
GAME_WIDTH=@GAME_WIDTH@
GAME_HEIGHT=@GAME_HEIGHT@
GAME_FULLSCREEN=@GAME_FULLSCREEN@

PRINT=0
for arg in "$@"; do
  if [ "$arg" = --print-command ]; then PRINT=1; fi
done

fail() {
  echo "$1" >&2
  if [ "$PRINT" = 0 ] && [ -x /usr/bin/osascript ]; then
    /usr/bin/osascript -e 'on run argv' -e 'display alert (item 1 of argv) message (item 2 of argv) as critical' -e 'end run' \
      "$GAME_TITLE could not be started." "$1" >/dev/null 2>&1
  fi
  exit 1
}

run() {
  if [ "$PRINT" = 1 ]; then
    for part in "$@"; do printf "'%s' " "$part"; done
    echo
    exit 0
  fi
  exec "$@"
}

[ -n "${HOME:-}" ] || fail "HOME is not set."
HERE=$(cd "$(dirname "$0")" && pwd -P) || fail "Could not find the game files."
SRC=$HERE/../Resources/game.html
DIR=$HOME/Library/Application\ Support/$GAME_ID
DEST=$DIR/game.html
[ -f "$SRC" ] || fail "The game file is missing from the app. Please download it again."

if [ "$PRINT" = 0 ]; then
  mkdir -p "$DIR" || fail "Could not create the folder $DIR."
  if ! cmp -s "$SRC" "$DEST"; then
    { cp "$SRC" "$DEST.new" && mv -f "$DEST.new" "$DEST"; } || fail "Could not copy the game to $DIR."
  fi
fi

URL=file://$(printf '%s' "$DEST" | sed -e 's/%/%25/g' -e 's/ /%20/g' -e 's/#/%23/g' -e 's/?/%3F/g')

for APP in "Google Chrome" "Microsoft Edge" "Brave Browser" "Chromium"; do
  for BASE in /Applications "$HOME/Applications"; do
    if [ -d "$BASE/$APP.app" ]; then
      # -n starts a separate browser for the game even if one is already open.
      # The game's profile is never signed in or synced.
      set -- open -na "$BASE/$APP.app" --args --app="$URL" --user-data-dir="$DIR/profile" \
        --no-first-run --no-default-browser-check --disable-features=msImplicitSignin --disable-sync \
        --autoplay-policy=no-user-gesture-required --window-size="$GAME_WIDTH,$GAME_HEIGHT"
      if [ "$GAME_FULLSCREEN" = 1 ]; then set -- "$@" --start-fullscreen; fi
      run "$@"
    fi
  done
done

# No Chromium-based browser: Safari, in a normal window.
run open -a Safari "$DEST"
