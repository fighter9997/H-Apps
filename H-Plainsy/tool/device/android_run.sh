#!/usr/bin/env bash
# Runs inside the Android emulator step of device_tests.yaml: the whole app
# through flutter drive, then the release APK through adb, then a Pillow
# check of what landed in the gallery. Keeps going after a failure so every
# report is written, and fails at the end.
set -u
out=build/device-android
mkdir -p "$out"
status=0
adb wait-for-device
adb shell 'while [ "$(getprop sys.boot_completed)" != "1" ]; do sleep 1; done'

adb logcat -G 16M >/dev/null 2>&1 || true
# Open in Maps sends Plainsy to the background, where the test cannot go
# on. Every few seconds, when another app has the screen, keep a picture of
# it (so the maps screen is on record) and bring Plainsy back to the front.
# It waits until flutter drive has opened Plainsy itself: starting the app
# any earlier would start it without the test, and the test never connects.
(n=0; seen=0; while sleep 4; do
   focus=$(adb shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus || true)
   case "$focus" in
     *com.plainsy.app*) seen=1 ;;
     ""|*=null*) ;;
     *) [ "$seen" = 1 ] || continue
        n=$(( (n+1) % 20 ))
        adb exec-out screencap -p > "$out/watch-$(printf %02d $n).png" 2>/dev/null || true
        echo "watcher: bringing Plainsy back from: $focus"
        adb shell am start -a android.intent.action.MAIN \
          -c android.intent.category.LAUNCHER -n com.plainsy.app/.MainActivity >/dev/null 2>&1 || true ;;
   esac
 done) &
watcher=$!

timeout 1500 flutter drive --driver=test_driver/integration_test.dart \
  --target=integration_test/device_test.dart \
  --use-application-binary=build/app/outputs/flutter-apk/app-production-debug.apk \
  -d emulator-5554 2>&1 | tee "$out/drive.log"
[ "${PIPESTATUS[0]}" -eq 0 ] || status=1
kill "$watcher" 2>/dev/null || true
cp build/device/*.png "$out/" 2>/dev/null || true

python3 tool/device/android_check.py \
  build/app/outputs/flutter-apk/app-production-release.apk \
  build/device-fixtures "$out" || status=1
python3 tool/device/check_saved.py "$out" || status=1
exit $status
