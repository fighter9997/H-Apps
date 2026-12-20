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

timeout 1500 flutter drive --driver=test_driver/integration_test.dart \
  --target=integration_test/device_test.dart \
  --use-application-binary=build/app/outputs/flutter-apk/app-production-debug.apk \
  -d emulator-5554 2>&1 | tee "$out/drive.log"
[ "${PIPESTATUS[0]}" -eq 0 ] || status=1
cp build/device/*.png "$out/" 2>/dev/null || true

python3 tool/device/android_check.py \
  build/app/outputs/flutter-apk/app-production-release.apk \
  build/device-fixtures "$out" || status=1
python3 tool/device/check_saved.py "$out" || status=1
exit $status
