#!/usr/bin/env bash
# Проверяет готовые APK на эмуляторе: сценарий показа, чтение настоящего API, запуск release.
set -uo pipefail
APP=kz.mydoc.mobile.kotlin
mkdir -p report
adb root && adb wait-for-device
adb shell settings put global window_animation_scale 0
adb shell settings put global transition_animation_scale 0
adb shell settings put global animator_duration_scale 0

adb install -r app/build/outputs/apk/debug/app-debug.apk
adb install -r app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
status=0
for test in DemoFlowTest LiveApiReadOnlyTest; do
  adb shell am instrument -w -e class "com.example.$test" "$APP.test/androidx.test.runner.AndroidJUnitRunner" | tee "report/$test.txt"
  grep -q "^OK (" "report/$test.txt" || status=1
done
adb pull "/sdcard/Android/data/$APP/files/." report/ || true
adb uninstall "$APP.test"
adb uninstall "$APP"

adb install app/build/outputs/apk/release/app-release.apk
adb logcat -c
adb shell am start -W -n "$APP/com.example.MainActivity"
sleep 6
adb exec-out screencap -p > report/release-start.png
adb logcat -d -b crash > report/release-crash.txt
adb shell pidof "$APP" || { echo "release APK не запустился"; status=1; }
cat report/live.txt || true
exit $status
