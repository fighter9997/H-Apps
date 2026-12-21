#!/usr/bin/env bash
# Records the test machine's whole screen with ffmpeg, as a person would see it.
#   record.sh start OUT.mkv     start recording in the background
#   record.sh stop  OUT.mkv "label"   stop, then write OUT.mp4 with the label burnt in
# Linux records the Xvfb screen in $DISPLAY, Windows the desktop (gdigrab),
# macOS the main screen (avfoundation). If recording is not possible the
# reason is written to OUT.txt and the job goes on: the report says so.
set -u
cmd="$1"; out="$2"; label="${3:-}"
FF="${FFMPEG:-ffmpeg}"
pidf="$out.pid"
case "$cmd" in
  start)
    mkdir -p "$(dirname "$out")"
    case "$(uname -s)" in
      Linux) src=(-f x11grab -framerate 10 -video_size "${SCREEN_SIZE:-1366x768}" -i "${DISPLAY:-:99}") ;;
      Darwin)
        idx=$("$FF" -hide_banner -f avfoundation -list_devices true -i "" 2>&1 | sed -n 's/.*\[\([0-9]*\)\] Capture screen 0.*/\1/p' | head -1)
        src=(-f avfoundation -capture_cursor 1 -framerate 10 -i "${idx:-1}:none") ;;
      *) src=(-f gdigrab -framerate 10 -draw_mouse 1 -i desktop) ;;
    esac
    enc=(-c:v libx264 -preset ultrafast -crf 32 -pix_fmt yuv420p -f matroska "$out")
    case "$(uname -s)" in
      Linux|Darwin) "$FF" -hide_banner -loglevel error -y "${src[@]}" "${enc[@]}" </dev/null >"$out.log" 2>&1 & ;;
      # Windows has no Ctrl+C for a background process: ffmpeg reads "q" from a file instead,
      # so the video is closed properly and keeps its last seconds.
      *) : > "$out.ctl"; ( tail -f "$out.ctl" | { "$FF" -hide_banner -loglevel error -y "${src[@]}" "${enc[@]}" >"$out.log" 2>&1; touch "$out.done"; } ) & ;;
    esac
    echo $! > "$pidf"
    sleep 4
    if ! kill -0 "$(cat "$pidf")" 2>/dev/null; then
      echo "Screen recording could not start: $(tail -3 "$out.log")" | tee "$out.txt"
    else
      echo "Recording the screen to $out"
    fi
    ;;
  stop)
    if [ -f "$pidf" ]; then
      p=$(cat "$pidf")
      if [ "$(uname -s)" = Linux ] || [ "$(uname -s)" = Darwin ]; then
        kill -INT "$p" 2>/dev/null
        for i in $(seq 1 20); do kill -0 "$p" 2>/dev/null || break; sleep 1; done
      else
        printf 'q\n' >> "$out.ctl"
        for i in $(seq 1 20); do [ -f "$out.done" ] && break; sleep 1; done
        [ -f "$out.done" ] || taskkill //IM ffmpeg.exe //F >/dev/null 2>&1
        kill "$p" 2>/dev/null; taskkill //IM tail.exe //F >/dev/null 2>&1 || true
      fi
    fi
    [ -s "$out" ] || { echo "No screen recording was made." | tee -a "$out.txt"; exit 0; }
    mp4="${out%.mkv}.mp4"
    font=""
    for f in /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf /System/Library/Fonts/Supplemental/Arial.ttf /c/Windows/Fonts/arial.ttf C:/Windows/Fonts/arial.ttf; do [ -f "$f" ] && { font="$f"; break; }; done
    ok=0
    if [ -n "$label" ] && [ -n "$font" ]; then
      esc=$(printf '%s' "$label" | sed "s/[:'\\\\]/\\\\&/g")
      fontesc=$(printf '%s' "$font" | sed 's/:/\\:/g')
      "$FF" -hide_banner -loglevel error -y -i "$out" -vf "drawtext=fontfile='$fontesc':text='$esc':x=10:y=h-th-10:fontsize=16:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=6" \
        -c:v libx264 -preset veryfast -crf 30 -pix_fmt yuv420p -movflags +faststart "$mp4" && ok=1
    fi
    # Some ffmpeg builds (macOS ffmpeg-static) have no drawtext: draw the label as a picture and lay it on top.
    if [ $ok = 0 ] && [ -n "$label" ] && [ -n "$font" ] && python3 -c "import PIL" 2>/dev/null; then
      python3 - "$label" "$font" "$out.label.png" <<'PY' && "$FF" -hide_banner -loglevel error -y -i "$out" -i "$out.label.png" -filter_complex "[0:v][1:v]overlay=10:H-h-10" \
        -c:v libx264 -preset veryfast -crf 30 -pix_fmt yuv420p -movflags +faststart "$mp4" && ok=1
import sys
from PIL import Image, ImageDraw, ImageFont
text, font, out = sys.argv[1], sys.argv[2], sys.argv[3]
f = ImageFont.truetype(font, 16)
w, h = f.getbbox(text)[2] + 12, 28
im = Image.new("RGBA", (w, h), (0, 0, 0, 153))
ImageDraw.Draw(im).text((6, 5), text, font=f, fill=(255, 255, 255, 255))
im.save(out)
PY
    fi
    [ $ok = 1 ] || "$FF" -hide_banner -loglevel error -y -i "$out" -c copy -movflags +faststart "$mp4" || true
    [ -s "$mp4" ] && rm -f "$out" && echo "Video: $mp4 ($(du -h "$mp4" | cut -f1))"
    ;;
esac
