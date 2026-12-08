#!/bin/sh
# @TITLE_COMMENT@ - a game made with Simple FPS Maker - Retro.
#
# To play on Linux, run:   sh @FILE_NAME@
# or make this file executable (chmod +x, or tick "Allow executing file as
# program" in its properties) and open it.
#
# It copies the game to ~/.local/share/simple-fps-maker-games/@GAME_ID_COMMENT@/,
# adds it to your applications menu, and opens it as an app window in Chromium,
# Google Chrome, Brave or Microsoft Edge (whichever is installed), with its own
# browser profile for saves. Without any of those it opens in your default
# web browser.
#
# Options:
#   --extract-only DIR   only write DIR/game.html and print its path
#   --print-command      only print the command that would open the game
#
# The game itself is stored at the end of this file, after the line
# __SFM_GAME_HTML__ (the last SFM_HTML_SIZE bytes).

SFM_INSTALLED=0
GAME_ID=@GAME_ID@
GAME_TITLE=@GAME_TITLE@
GAME_WIDTH=@GAME_WIDTH@
GAME_HEIGHT=@GAME_HEIGHT@
GAME_FULLSCREEN=@GAME_FULLSCREEN@
DESKTOP_NAME=@DESKTOP_NAME@
DESKTOP_COMMENT=@DESKTOP_COMMENT@
SFM_HTML_SIZE=@HTML_SIZE@
SFM_HTML_CKSUM=@HTML_CKSUM@

SELF=$0
DATA_HOME=${XDG_DATA_HOME:-$HOME/.local/share}
GAME_DIR=$DATA_HOME/simple-fps-maker-games/$GAME_ID
APPS_DIR=$DATA_HOME/applications
DESKTOP_FILE=$APPS_DIR/simple-fps-maker-$GAME_ID.desktop

say() {
  printf '%s\n' "$*"
}

fail() {
  say "$GAME_TITLE: $1" >&2
  # Started from a menu or a file manager there is no terminal: show a dialog.
  if [ ! -t 2 ]; then
    if command -v zenity >/dev/null 2>&1; then
      zenity --error --no-markup --title="$GAME_TITLE" --text="$1" >/dev/null 2>&1
    elif command -v kdialog >/dev/null 2>&1; then
      kdialog --title "$GAME_TITLE" --error "$1" >/dev/null 2>&1
    fi
  fi
  exit 1
}

has_payload() {
  [ "$SFM_INSTALLED" = 0 ] && [ -f "$SELF" ] && [ -r "$SELF" ]
}

# "<CRC> <size>" of standard input, as the POSIX cksum command computes it.
checksum() {
  set -- $(cksum)
  printf '%s %s' "$1" "$2"
}

# The game is the last SFM_HTML_SIZE bytes of this file.
payload() {
  tail -c "$SFM_HTML_SIZE" "$SELF"
}

# Writes the game to $1 and checks it is complete and undamaged.
extract_html() {
  payload > "$1" || return 1
  [ "$(checksum < "$1")" = "$SFM_HTML_CKSUM" ]
}

# True when files $1 and $2 both exist and hold the same bytes.
same_file() {
  [ -f "$1" ] && [ -f "$2" ] && [ "$(checksum < "$1")" = "$(checksum < "$2")" ]
}

install_game() {
  mkdir -p "$GAME_DIR" || fail "Could not create the folder $GAME_DIR."

  # The game, rewritten only when it changed.
  [ "$(payload | checksum)" = "$SFM_HTML_CKSUM" ] || fail "This file is damaged or incomplete. Please download it again."
  old_sum=
  if [ -f "$GAME_DIR/game.html" ]; then old_sum=$(checksum < "$GAME_DIR/game.html"); fi
  if [ "$SFM_HTML_CKSUM" != "$old_sum" ]; then
    if ! extract_html "$GAME_DIR/game.html.new"; then
      rm -f "$GAME_DIR/game.html.new"
      fail "This file is damaged or incomplete. Please download it again."
    fi
    mv -f "$GAME_DIR/game.html.new" "$GAME_DIR/game.html" || fail "Could not write $GAME_DIR/game.html."
  fi

  # A launcher that stays: this script without the game data at the end.
  awk '/^__SFM_/ { exit } $0 == "SFM_INSTALLED=0" { print "SFM_INSTALLED=1"; next } { print }' "$SELF" > "$GAME_DIR/launch.sh.new" &&
    mv -f "$GAME_DIR/launch.sh.new" "$GAME_DIR/launch.sh" &&
    chmod 755 "$GAME_DIR/launch.sh" || fail "Could not write $GAME_DIR/launch.sh."

  # The icon (stored as base64 text), if base64 is there to unpack it.
  if command -v base64 >/dev/null 2>&1; then
    awk '/^__SFM_ICON_END__$/ { exit } f { print } /^__SFM_ICON_BEGIN__$/ { f = 1 }' "$SELF" | base64 -d > "$GAME_DIR/icon.png.new" 2>/dev/null
    if [ -s "$GAME_DIR/icon.png.new" ]; then mv -f "$GAME_DIR/icon.png.new" "$GAME_DIR/icon.png"; fi
    rm -f "$GAME_DIR/icon.png.new"
  fi

  # A menu entry, so the game starts like any other app. Skipped for folder
  # names a .desktop file cannot hold safely.
  case $GAME_DIR in
    *[\"\`\$\\%]*) return 0 ;;
  esac
  mkdir -p "$APPS_DIR" || return 0
  {
    say '[Desktop Entry]'
    say 'Type=Application'
    say "Name=$DESKTOP_NAME"
    say "Comment=$DESKTOP_COMMENT"
    say "Exec=sh \"$GAME_DIR/launch.sh\""
    if [ -f "$GAME_DIR/icon.png" ]; then say "Icon=$GAME_DIR/icon.png"; fi
    say 'Terminal=false'
    say 'Categories=Game;ActionGame;'
  } > "$DESKTOP_FILE.new" || return 0
  if same_file "$DESKTOP_FILE.new" "$DESKTOP_FILE"; then
    rm -f "$DESKTOP_FILE.new"
  else
    mv -f "$DESKTOP_FILE.new" "$DESKTOP_FILE" && chmod 755 "$DESKTOP_FILE"
    if command -v update-desktop-database >/dev/null 2>&1; then
      update-desktop-database "$APPS_DIR" >/dev/null 2>&1
    fi
  fi
  return 0
}

# Finds a Chromium-based browser. Sets BROWSER (a program) or FLATPAK_APP, and
# RUN_DIR: a folder that browser may read. Snap and Flatpak browsers are
# sandboxed and cannot open hidden folders such as ~/.local, so for them the
# game is copied into the browser's own data folder.
pick_browser() {
  RUN_DIR=$GAME_DIR
  BROWSER=
  FLATPAK_APP=
  for name in chromium chromium-browser google-chrome google-chrome-stable brave-browser brave microsoft-edge microsoft-edge-stable; do
    found=$(command -v "$name" 2>/dev/null) || continue
    case $found in /snap/*) continue ;; esac
    if [ "$name" = chromium-browser ] && [ -x /snap/bin/chromium ]; then continue; fi
    BROWSER=$found
    return 0
  done
  for name in chromium brave; do
    if [ -x "/snap/bin/$name" ]; then
      BROWSER=/snap/bin/$name
      RUN_DIR=$HOME/snap/$name/common/simple-fps-maker-games/$GAME_ID
      return 0
    fi
  done
  if command -v flatpak >/dev/null 2>&1; then
    for app in org.chromium.Chromium com.google.Chrome com.brave.Browser com.microsoft.Edge; do
      if flatpak info "$app" >/dev/null 2>&1; then
        FLATPAK_APP=$app
        RUN_DIR=$HOME/.var/app/$app/data/simple-fps-maker-games/$GAME_ID
        return 0
      fi
    done
  fi
  return 1
}

file_url() {
  printf 'file://%s' "$1" | sed -e 's/%/%25/g' -e 's/ /%20/g' -e 's/#/%23/g' -e 's/?/%3F/g'
}

# Opens the game ($1 = run), or prints the command that would ($1 = print).
open_game() {
  mode=$1
  if pick_browser; then
    # The game's profile is never signed in or synced.
    set -- --app="$(file_url "$RUN_DIR/game.html")" --user-data-dir="$RUN_DIR/profile" --no-first-run \
      --no-default-browser-check --disable-features=msImplicitSignin --disable-sync \
      --autoplay-policy=no-user-gesture-required --window-size="$GAME_WIDTH,$GAME_HEIGHT"
    if [ "$GAME_FULLSCREEN" = 1 ]; then set -- "$@" --start-fullscreen; fi
    if [ -n "$FLATPAK_APP" ]; then set -- flatpak run "$FLATPAK_APP" "$@"; else set -- "$BROWSER" "$@"; fi
  elif command -v xdg-open >/dev/null 2>&1; then
    set -- xdg-open "$GAME_DIR/game.html"
  else
    fail "No web browser was found. Install Chromium or Google Chrome, or open $GAME_DIR/game.html in a web browser."
  fi

  if [ "$mode" = print ]; then
    SQ="'"
    for arg in "$@"; do
      printf "'%s' " "$(printf '%s' "$arg" | sed "s/$SQ/$SQ\"$SQ\"$SQ/g")"
    done
    printf '\n'
    return 0
  fi

  if [ "$RUN_DIR" != "$GAME_DIR" ] && ! same_file "$GAME_DIR/game.html" "$RUN_DIR/game.html"; then
    { mkdir -p "$RUN_DIR" && cp "$GAME_DIR/game.html" "$RUN_DIR/game.html.new" && mv -f "$RUN_DIR/game.html.new" "$RUN_DIR/game.html"; } ||
      fail "Could not copy the game to $RUN_DIR."
  fi
  # Detach, so closing a terminal does not close the game.
  if command -v setsid >/dev/null 2>&1; then
    setsid "$@" > /dev/null 2>&1 < /dev/null &
  else
    nohup "$@" > /dev/null 2>&1 < /dev/null &
  fi
}

case ${1:-} in
  --extract-only)
    [ -n "${2:-}" ] || fail "--extract-only needs a folder."
    has_payload || fail "This launcher has no game inside it."
    mkdir -p "$2" || fail "Could not create the folder $2."
    out=$(cd "$2" && pwd)/game.html
    extract_html "$out" || { rm -f "$out"; fail "This file is damaged or incomplete. Please download it again."; }
    say "$out"
    exit 0
    ;;
  --print-command)
    [ -n "${HOME:-}" ] || fail "HOME is not set."
    open_game print
    exit 0
    ;;
esac

[ -n "${HOME:-}" ] || fail "HOME is not set."
if [ "$SFM_INSTALLED" = 0 ]; then
  has_payload || fail "Cannot read this file ($SELF). Run it with: sh path/to/this-file.sh"
  install_game
fi
[ -f "$GAME_DIR/game.html" ] || fail "The game is not installed. Please run the game's .sh file again."
open_game run
exit 0
