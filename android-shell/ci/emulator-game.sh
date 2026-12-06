#!/usr/bin/env bash
# Installs a real exported game (.apk) on the running emulator, opens it, lets
# it run for a while, and fails if the app is not on screen or the page logged
# an uncaught error. Saves a screenshot (emulator-game.png) for a person to look at.
#
#   bash android-shell/ci/emulator-game.sh <apk> <app id> <activity class>
set -u
APK="$1"
PKG="$2"
ACTIVITY="$3"

adb install -r "$APK" || exit 1
adb logcat -c
adb shell am start -W -n "$PKG/$ACTIVITY" || exit 1
sleep 30
echo "---- the page's log"
adb logcat -d -s SFMGame:I | tee game-log.txt
echo "---- the app on screen"
adb shell dumpsys activity activities | grep -E "ResumedActivity" | tee resumed.txt || true
adb exec-out screencap -p > emulator-game.png || true
grep -q "$PKG/$ACTIVITY" resumed.txt || { echo "The game is not on screen."; exit 1; }
if grep -q "Uncaught" game-log.txt; then
  echo "The game logged an uncaught error."
  exit 1
fi
