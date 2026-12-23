#!/usr/bin/env bash
# Smoke test of the built macOS app on a real Mac (GitHub runner).
# usage: smoke_macos.sh DMG MODEL WAV_EN WAV_AR OUT
set -u
DMG="$1"; MODEL="$2"; EN="$3"; AR="$4"; OUT="$5"
mkdir -p "$OUT"; fail=0
mnt=$(mktemp -d)
hdiutil attach "$DMG" -mountpoint "$mnt" -nobrowse -quiet || { echo "FAIL: dmg did not open"; exit 1; }
cp -R "$mnt/H! Voice.app" "$OUT/" && hdiutil detach "$mnt" -quiet
BIN="$OUT/H! Voice.app/Contents/MacOS/h-voice"
[ -x "$BIN" ] || { echo "FAIL: binary missing in app bundle"; exit 1; }
plutil -p "$OUT/H! Voice.app/Contents/Info.plist" | grep -E "NSMicrophoneUsageDescription|LSUIElement|CFBundleIdentifier"

st() { local n="$1"; shift; "$BIN" --self-test "$@" --out "$OUT/$n.json"; local c=$?; echo "$n (exit $c): $(cat "$OUT/$n.json")"; return $c; }
st info info || fail=1
st load-gpu load --model "$MODEL" || echo "GPU (Metal) load failed on this runner; CPU is used instead"
st load-cpu load --model "$MODEL" --cpu || fail=1
st en transcribe --model "$MODEL" --wav "$EN" --lang auto || fail=1
st ar transcribe --model "$MODEL" --wav "$AR" --lang auto || fail=1
grep -q '"language": "ar"' "$OUT/ar.json" || { echo "FAIL: Arabic not detected"; fail=1; }
if [ -x "$OUT/H! Voice.app/Contents/MacOS/hvoice-engine" ]; then
  echo "== engine for processors without AVX2 (Intel Mac)"
  H_VOICE_TEST_OLD_CPU=1 st en-old transcribe --model "$MODEL" --wav "$EN" --lang auto || fail=1
elif [ "$(uname -m)" = x86_64 ]; then
  echo "FAIL: the Intel Mac app has no engine for processors without AVX2"; fail=1
fi
st en-full transcribe --model "$MODEL" --wav "$EN" --lang auto --full-window || true
st ar-full transcribe --model "$MODEL" --wav "$AR" --lang auto --full-window || true

echo "== clipboard copy"
st clip paste --text "هلو شلونك Hello" --how clipboard --delay-ms 100 || fail=1
[ "$(pbpaste)" = "هلو شلونك Hello" ] && echo "clipboard ok" || { echo "FAIL: clipboard text differs: $(pbpaste)"; fail=1; }

echo "== start the app and keep it running 15 s"
"$BIN" > "$OUT/app.log" 2>&1 &
pid=$!
sleep 15
if kill -0 $pid 2>/dev/null; then echo "app running"; else echo "FAIL: app exited"; cat "$OUT/app.log"; fail=1; fi
screencapture -x "$OUT/screen.png" 2>/dev/null || true
kill $pid 2>/dev/null
exit $fail
