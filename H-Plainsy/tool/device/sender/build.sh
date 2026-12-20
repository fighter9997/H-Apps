#!/usr/bin/env bash
# Builds the test sender APK with the Android SDK's own tools (no Gradle).
# Usage: bash tool/device/sender/build.sh OUT.apk
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
out=$(realpath -m "$1")
sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:?}}
bt="$sdk/build-tools/$(ls "$sdk/build-tools" | sort -V | tail -1)"
jar="$sdk/platforms/$(ls "$sdk/platforms" | sort -V | tail -1)/android.jar"
work=$(mktemp -d)
"$bt/aapt2" link --manifest "$here/AndroidManifest.xml" -I "$jar" \
  --min-sdk-version 24 --target-sdk-version 34 -o "$work/base.apk"
mkdir -p "$work/classes" "$work/dex"
javac --release 11 -classpath "$jar" -d "$work/classes" "$here"/src/com/happs/sender/*.java
"$bt/d8" --lib "$jar" --min-api 24 --output "$work/dex" $(find "$work/classes" -name '*.class')
(cd "$work/dex" && zip -q "$work/base.apk" classes.dex)
"$bt/zipalign" -f 4 "$work/base.apk" "$work/aligned.apk"
keytool -genkeypair -keystore "$work/test.jks" -storepass testsender -keypass testsender \
  -alias t -keyalg RSA -keysize 2048 -validity 1 -dname "CN=test" >/dev/null 2>&1
"$bt/apksigner" sign --ks "$work/test.jks" --ks-pass pass:testsender --out "$out" "$work/aligned.apk"
echo "built $out"
