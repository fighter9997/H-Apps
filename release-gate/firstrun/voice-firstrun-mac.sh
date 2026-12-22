#!/usr/bin/env bash
# H! Voice first run on macOS, through the real window: macOS has no WebDriver for the app's
# web view, so the Download button is pressed through the Accessibility API (System Events),
# the way a screen reader would. Progress is read from the model file growing on disk and
# from the window's texts. Hooks H_NET_CUT / H_NET_RESTORE cut the line at 20%.
# usage: voice-firstrun-mac.sh APP_BUNDLE REPORT.txt
set -u
app="$1"; out="$2"
CUT_S=${H_NET_CUT_S:-240}
dir="$HOME/Library/Application Support/app.h-apps.voice/models"
final="$dir/ggml-base-q5_1.bin"; part="$final.part"
SIZE=59707625   # ggml-base-q5_1.bin, bytes
say() { echo "$(date -u +%H:%M:%S) $*" | tee -a "$out"; }
ax() { osascript -e "tell application \"System Events\" to tell process \"H! Voice\"" -e "$1" -e "end tell" 2>&1; }
# Every text and button of the window, one per line.
texts() { ax 'set r to ""
repeat with e in (entire contents of window 1)
  try
    set n to name of e
    if n is missing value then set n to value of e
    if n is not missing value and n is not "" then set r to r & (role of e) & ": " & n & linefeed
  end try
end repeat
return r'; }
# The button of the model under test (WebKit gives the HTML id as AXDOMIdentifier),
# never another model's Download.
base_button() { ax 'repeat with e in (entire contents of window 1)
  try
    if role of e is "AXButton" and (value of attribute "AXDOMIdentifier" of e) is "btn-base" then return name of e
  end try
end repeat
return "none"'; }
press_download() { ax 'repeat with e in (entire contents of window 1)
  try
    if role of e is "AXButton" and (value of attribute "AXDOMIdentifier" of e) is "btn-base" then
      if name of e is "تنزيل" or name of e is "Download" then
        click e
        return "pressed"
      end if
      return "btn-base says " & (name of e)
    end if
  end try
end repeat
return "no button btn-base"'; }

# True once the model's button can be read (its name), not "none" or an error such as
# -1719 "Invalid index" while the window is still coming up.
seen() { base_button | grep -qxE "تنزيل|Download|إلغاء|Cancel|حذف|Remove"; }
# Apps opened with `open` don't get this shell's variables: pass the test's proxy on.
envargs=(); [ -n "${HTTPS_PROXY:-}" ] && envargs=(--env "HTTPS_PROXY=$HTTPS_PROXY" --env "https_proxy=$HTTPS_PROXY")
open ${envargs[@]+"${envargs[@]}"} "$app"
# A slow Mac (an older Intel one) can take a while to draw the window: wait for
# the model list up to two minutes, as a person would, before calling it broken.
t=""; waited=0
while [ $waited -lt 120 ]; do
  sleep 5; waited=$((waited + 5))
  pgrep -f "$app/Contents/MacOS/" >/dev/null || { say "FAIL: the app quit by itself ${waited} s after it was opened"; exit 1; }
  t=$(texts)
  # -25211 or "not allowed": no Accessibility for scripts here. (-1719 "Invalid index"
  # only means the window is not there yet: keep waiting.)
  echo "$t" | grep -qiE "not allowed|assistive access|-25211" && break
  seen && break
done
say "window ready after ${waited} s"
if echo "$t" | grep -qiE "not allowed|assistive access|-25211"; then
  say "NOT TESTED: this Mac does not let a script press buttons in other apps (Accessibility): $t"; exit 2
fi
say "window texts: $(echo "$t" | wc -l | tr -d ' ') lines"
if echo "$t" | grep -qiE "not managed|must call|panicked"; then say "FAIL: the window shows an internal error: $(echo "$t" | head -3 | tr '\n' ' ')"; exit 1; fi
if ! seen; then
  # WebKit can keep the page out of the Accessibility tree until a client asks for it.
  ax 'set value of attribute "AXEnhancedUserInterface" to true' >/dev/null
  ax 'set value of attribute "AXManualAccessibility" to true' >/dev/null
  sleep 5
fi
if seen; then
  r=$(press_download); say "$r"; [ "$r" = pressed ] || { say "FAIL: could not press Download ($r)"; exit 1; }
else
  # This Mac shows the window but none of its buttons to the Accessibility API (seen on
  # the Intel runner while the screen showed the model list). Open the app again with
  # H_VOICE_TEST_CLICK: the window then presses Download itself, and again (up to 3
  # times) when it stops with a message, as a person would. Everything else is the same.
  say "the window shows no buttons to the Accessibility API (it shows: $(echo "$t" | head -3 | tr '\n' '|')); the window presses Download itself (H_VOICE_TEST_CLICK)"
  osascript -e 'tell application "H! Voice" to quit' >/dev/null 2>&1; sleep 3; pkill -f "$app/Contents/MacOS/" 2>/dev/null; sleep 2
  open ${envargs[@]+"${envargs[@]}"} --env H_VOICE_TEST_CLICK=btn-base "$app"
  for i in $(seq 1 60); do [ -f "$part" ] || [ -f "$final" ] && break; sleep 2; done
  [ -f "$part" ] || [ -f "$final" ] || { say "FAIL: the download did not start after the window pressed Download"; exit 1; }
  say "pressed (by the window)"
fi
cut=0; restored=0; last=-1; lastChange=$(date +%s); tries=1; start=$(date +%s); msgs=""
while :; do
  now=$(date +%s)
  if [ -f "$final" ] && [ "$(stat -f %z "$final")" = "$SIZE" ]; then
    say "installed in $((now - start)) s"
    # On a slow line the model can't arrive this fast: then the line was not slowed
    # and the test proved nothing about a weak connection.
    if [ -n "${H_SLOW_MIN_S:-}" ] && [ $((now - start)) -lt "$H_SLOW_MIN_S" ]; then say "FAIL: done in $((now - start)) s, so the slow line was not applied (not a real test)"; exit 1; fi
    if [ -n "${H_NET_CUT:-}" ] && [ $cut = 0 ]; then say "FAIL: the line was never cut during the download (not a real test)"; exit 1; fi
    break
  fi
  got=0; [ -f "$part" ] && got=$(stat -f %z "$part")
  pct=$(( got * 100 / SIZE ))
  if [ "$got" != "$last" ]; then last=$got; lastChange=$now; fi
  if [ $cut = 0 ] && [ -n "${H_NET_CUT:-}" ] && [ $pct -ge 20 ]; then eval "$H_NET_CUT"; cut=$now; say "network cut at $pct%"; fi
  if [ $cut != 0 ] && [ $restored = 0 ] && [ $((now - cut)) -ge $CUT_S ]; then eval "$H_NET_RESTORE"; restored=1; lastChange=$now; say "network back"; fi
  t=$(texts)
  m=$(echo "$t" | grep -E "AXStaticText: .*(انقطع|توقف|ما گدر|stopped|dropped|connection|internet|النت)" | head -1)
  if [ -n "$m" ] && ! echo "$msgs" | grep -qF "$m"; then msgs="$msgs$m"$'\n'; say "message: $m"; lastChange=$now; fi
  # Stopped with a message and the button says Download again: a person presses it again.
  if [ -n "$m" ] && echo "$(base_button)" | grep -qE "^(تنزيل|Download)$"; then
    [ $tries -ge 3 ] && { say "FAIL: gave up after $tries tries"; exit 1; }
    if [ $cut != 0 ] && [ $restored = 0 ]; then sleep $(( CUT_S - (now - cut) > 0 ? CUT_S - (now - cut) : 0 )); eval "$H_NET_RESTORE"; restored=1; say "network back"; fi
    tries=$((tries + 1)); say "pressing Download again (try $tries): $(press_download)"; lastChange=$(date +%s)
  fi
  # While the line is dead on purpose no progress is expected; the 3 minutes count from when it comes back.
  if ! { [ $cut != 0 ] && [ $restored = 0 ]; } && [ $((now - lastChange)) -ge 180 ]; then say "FAIL: nothing moved for 3 minutes at $pct%"; exit 1; fi
  if [ $((now - start)) -ge 2400 ]; then say "FAIL: not done in 40 minutes (at $pct%)"; exit 1; fi
  sleep 3
done
if echo "$msgs" | grep -qiE "error sending request|reqwest|hyper|os error|status code"; then say "FAIL: a code error was shown"; exit 1; fi
say "tries: $tries"
exit 0
