#!/usr/bin/env bash
# Installs an APK on the running emulator, opens it, and waits for the sample
# game's line in the log (src/export/apk/apk.test.ts, SAMPLE_GAME): proof that
# the page loaded from the APK in a secure context with storage and WebRTC.
#
#   bash android-shell/ci/emulator-check.sh <apk> <app id> <activity class>
set -u
APK="$1"
PKG="$2"
ACTIVITY="$3"

adb install -r "$APK" || exit 1
adb logcat -c
adb shell am start -W -n "$PKG/$ACTIVITY" || exit 1
for _ in $(seq 1 120); do
  if adb logcat -d -s SFMGame:I | grep -q "SFM_APK_TEST"; then break; fi
  sleep 1
done
sleep 2
echo "---- the page's log"
adb logcat -d -s SFMGame:I
echo "---- the app on screen"
adb shell dumpsys activity activities | grep -E "ResumedActivity" || true
adb exec-out screencap -p > emulator-screen.png || true
adb logcat -d -s SFMGame:I | grep -q "SFM_APK_TEST ok"
