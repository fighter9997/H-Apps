#!/usr/bin/env bash
# End-to-end test on Linux: the real app, a real global shortcut, a virtual
# microphone playing a recording, and a separate app receiving the text.
# usage: e2e_linux.sh APP_BIN MODEL WAV "expected words" OUT_DIR
set -u
# The app's single-instance check (used by --toggle) talks over the session
# D-Bus, so the app and the second instance must share one session bus.
if [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then exec dbus-run-session -- bash "$0" "$@"; fi
APP="$1"; MODEL="$2"; WAV="$3"; EXPECT="$4"; OUT="$5"
mkdir -p "$OUT"
export DISPLAY=:99 XDG_CONFIG_HOME="$OUT/cfg" XDG_DATA_HOME="$OUT/data"
here="$(cd "$(dirname "$0")" && pwd)"

Xvfb :99 -screen 0 1280x800x24 >/dev/null 2>&1 &
sleep 2
pulseaudio -D --exit-idle-time=-1 2>/dev/null || true
sleep 1
pactl load-module module-null-sink sink_name=vmic >/dev/null
pactl set-default-sink vmic
pactl set-default-source vmic.monitor

mkdir -p "$XDG_CONFIG_HOME/app.h-apps.voice"
cat > "$XDG_CONFIG_HOME/app.h-apps.voice/settings.json" <<JSON
{"custom_model_path": "$MODEL", "restore_clipboard": false, "use_gpu": false, "ui_language": "en"}
JSON

python3 "$here/paste_target.py" "$OUT/box.txt" &
sleep 2
"$APP" --background > "$OUT/app.log" 2>&1 &
for i in $(seq 1 30); do grep -q "H! Voice ready" "$OUT/app.log" && break; sleep 1; done
grep -q "H! Voice ready" "$OUT/app.log" || { echo "app did not start"; cat "$OUT/app.log"; exit 1; }

focus_box() {
  local w; w=$(xdotool search --name paste-target | head -1)
  xdotool windowfocus --sync "$w" 2>/dev/null || true
  sleep 0.3
}
wait_text() {  # wait until the box has more text than before
  local before="$1"
  # The big model on a 4-core CI machine can take a few minutes per clip.
  for i in $(seq 1 480); do
    local now; now=$(wc -c < "$OUT/box.txt" 2>/dev/null || echo 0)
    [ "$now" -gt "$before" ] && return 0
    sleep 0.5
  done
  return 1
}
applog() { grep -v -E "^ALSA|dbus-daemon|AT-SPI|Jack|jack|Cannot connect" "$OUT/app.log" | tail -15; }
size() { wc -c < "$OUT/box.txt" 2>/dev/null || echo 0; }
fail=0

# This desktop shows no tray icons (nothing owns org.kde.StatusNotifierWatcher
# on the bus, as on GNOME without an extension). Started at login, the window
# must still come up, or the app runs with no way to reach it.
sleep 2
if xdotool search --onlyvisible --name '^H! Voice$' >/dev/null 2>&1; then
  echo "window shown on a desktop without a tray: ok"
else
  echo "FAIL: started with --background on a desktop without a tray, the window stayed hidden"; fail=1
fi

# The listening bar: 240x52 (GTK once showed it 240x200), and in the app's language.
# Called right after the shortcut: it reads the bar's size from the moment it first shows,
# then again once it is listening.
first_bar=""
watch_first_bar() {
  local i w g
  for i in $(seq 1 60); do
    for w in $(xdotool search --onlyvisible --name '^H! Voice$' 2>/dev/null); do
      g=$(xdotool getwindowgeometry "$w" | sed -n 's/.*Geometry: //p')
      case "$g" in 240x*) first_bar="$g"; return ;; esac
    done
    sleep 0.05
  done
}
check_bar() {
  local found=0 w g
  case "$first_bar" in
    240x52) echo "listening bar 240x52 from its first moment on screen: ok" ;;
    "") echo "FAIL: the listening bar did not show within 3 s"; fail=1 ;;
    *) echo "FAIL: the listening bar first showed $first_bar, not 240x52"; fail=1 ;;
  esac
  for w in $(xdotool search --onlyvisible --name '^H! Voice$' 2>/dev/null); do
    g=$(xdotool getwindowgeometry "$w" | sed -n 's/.*Geometry: //p')
    case "$g" in
      240x52) found=1; import -window "$w" "$OUT/bar.png" 2>/dev/null ;;
      240x*) echo "FAIL: the listening bar is $g, not 240x52"; fail=1 ;;
    esac
  done
  if [ $found = 1 ]; then echo "listening bar 240x52: ok"; else echo "FAIL: no 240x52 listening bar on screen"; fail=1; fi
  if grep -qE "h-voice: (starting|listening) .*\[en\]" "$OUT/app.log"; then echo "bar told the app is in English: ok"
  else echo "FAIL: the bar was not told the app's language (English)"; fail=1; fi
  if [ -f "$OUT/bar.png" ]; then
    echo "REC-BEGIN bar-en.png"; base64 < "$OUT/bar.png" | tr -d '\n' | fold -w 76 | sed 's/^/REC:/'; echo; echo "REC-END"
  fi
}

echo "== 1. hold the shortcut while speaking"
focus_box; b=$(size)
xdotool keydown ctrl+shift+space
watch_first_bar
sleep 2.5
check_bar
paplay "$WAV"
sleep 0.6
xdotool keyup space; xdotool keyup shift ctrl
if wait_text "$b"; then echo "typed: $(cat "$OUT/box.txt")"; else echo "FAIL: nothing typed"; fail=1; applog; fi
focus_name=$(xdotool getwindowfocus getwindowname 2>/dev/null)
echo "focused window after typing: $focus_name"
[ "$focus_name" = "paste-target" ] || { echo "FAIL: focus moved away"; fail=1; }

echo "== 2. second instance with --toggle (for Wayland users)"
focus_box; b=$(size)
timeout 20 "$APP" --toggle; sleep 2.5
paplay "$WAV"; sleep 0.6
timeout 20 "$APP" --toggle
if wait_text "$b"; then echo "typed again"; else echo "FAIL: toggle typed nothing"; fail=1; fi

echo "== 3. quick tap = hands-free, second press stops"
focus_box; b=$(size)
xdotool key ctrl+shift+space; sleep 2.5
paplay "$WAV"; sleep 0.6
xdotool key ctrl+shift+space
if wait_text "$b"; then echo "typed hands-free"; else echo "FAIL: hands-free typed nothing"; fail=1; fi

echo "== 4. Esc cancels: nothing typed"
focus_box; b=$(size)
xdotool keydown ctrl+shift+space; sleep 2.5
paplay "$WAV"
xdotool key Escape
xdotool keyup space; xdotool keyup shift ctrl
sleep 6
[ "$(size)" -eq "$b" ] && echo "cancel ok" || { echo "FAIL: text typed after cancel"; fail=1; }

echo "== 5. silence: nothing typed (no invented text)"
focus_box; b=$(size)
xdotool keydown ctrl+shift+space; sleep 4
xdotool keyup space; xdotool keyup shift ctrl
sleep 8
[ "$(size)" -eq "$b" ] && echo "silence ok" || { echo "FAIL: text typed from silence: $(cat "$OUT/box.txt")"; fail=1; }

echo "== 6. the Arabic keyboard is on (as most people in Iraq have it)"
# The paste keys must still paste there; a stray letter instead would lose the text.
if setxkbmap -layout ara 2>/dev/null; then
  focus_box; b=$(size)
  xdotool keydown ctrl+shift+space
  sleep 2.5
  paplay "$WAV"
  sleep 0.6
  xdotool keyup space; xdotool keyup shift ctrl
  if wait_text "$b"; then
    sleep 1
    python3 - "$OUT/box.txt" "$b" "$EXPECT" <<'PY' || fail=1
import sys
new = open(sys.argv[1], "rb").read()[int(sys.argv[2]):].decode("utf-8", "replace").lower()
words = [w.strip().lower() for w in sys.argv[3].split(",") if w.strip()]
hit = [w for w in words if w in new]
print(f"typed with the Arabic keyboard on: [{new.strip()}], expected words: {len(hit)}/{len(words)}")
sys.exit(0 if hit else 1)
PY
  else echo "FAIL: nothing arrived with the Arabic keyboard on"; fail=1; applog; fi
  setxkbmap -layout us
else echo "FAIL: could not switch to the Arabic keyboard"; fail=1; fi

python3 - "$OUT/box.txt" "$EXPECT" <<'PY' || fail=1
import sys, re
box = open(sys.argv[1], encoding="utf-8").read().lower()
words = [w.strip().lower() for w in sys.argv[2].split(",") if w.strip()]
hit = [w for w in words if w in box]
print(f"expected words found: {len(hit)}/{len(words)} {hit}")
sys.exit(0 if len(hit) >= max(1, int(len(words) * 0.6)) else 1)
PY
pgrep -f "$APP" >/dev/null && echo "app still running" || { echo "FAIL: app exited"; fail=1; }
import -window root "$OUT/screen.png" 2>/dev/null || true
grep -v -E "^ALSA|dbus-daemon|AT-SPI|Jack|jack" "$OUT/app.log" | tail -20
exit $fail
