#!/usr/bin/env bash
# A weak, cuttable internet line on macOS, for the hosts the apps download their models from.
# Only traffic to those hosts is slowed or cut (pf + dummynet), so the runner keeps its own link.
#   net-mac.sh on 8      8 Mbit/s each way and 150 ms round trip to the model hosts
#   net-mac.sh cut       nothing to or from the model hosts
#   net-mac.sh back      the slow line again
#   net-mac.sh off       normal internet
#   net-mac.sh measure   the real download speed from a model host, in Mbit/s
# Run as root.
set -eu
HOSTS="release-assets.githubusercontent.com objects.githubusercontent.com huggingface.co cas-bridge.xethub.hf.co cdn-lfs.hf.co cdn-lfs-us-1.hf.co"
anchor=com.apple/hgate
state=/tmp/h-net-mac
addrs() { for h in $HOSTS; do dig +short A "$h" | grep -E '^[0-9.]+$' || true; done | sort -u; }
load() { # $1: "slow" or "cut"
  local t; t=$(addrs | tr '\n' ' ')
  if [ "$1" = cut ]; then
    printf 'table <hmodel> persist { %s }\nblock drop quick proto { tcp udp } from any to <hmodel>\nblock drop quick proto { tcp udp } from <hmodel> to any\n' "$t"
  else
    printf 'table <hmodel> persist { %s }\ndummynet out quick proto tcp from any to <hmodel> pipe 1\ndummynet in quick proto tcp from <hmodel> to any pipe 1\n' "$t"
  fi | pfctl -q -a "$anchor" -f -
  echo "$1" > "$state"
}
case "$1" in
  on)
    dnctl pipe 1 config bw "${2}Mbit/s" delay 75
    pfctl -q -E 2>/dev/null || true
    load slow
    # CDN addresses change: keep adding the hosts' new addresses while the test runs.
    ( while [ -f "$state" ]; do sleep 10; [ -f "$state" ] && for ip in $(addrs); do pfctl -q -a "$anchor" -t hmodel -T add "$ip" 2>/dev/null || true; done; done ) >/dev/null 2>&1 &
    pfctl -a "$anchor" -s rules
    ;;
  cut) load cut ;;
  back) load slow ;;
  off)
    rm -f "$state"
    pfctl -q -a "$anchor" -F all 2>/dev/null || true
    dnctl -q flush 2>/dev/null || true
    ;;
  measure)
    bps=$(curl -sL -o /dev/null -w '%{speed_download}' --max-time 60 -r 0-4194303 \
      "https://github.com/fighter9997/H-Apps/releases/download/reframe-v1.0.0/H-Reframe-1.0.0-linux-x86_64.AppImage" || echo 0)
    awk -v b="$bps" 'BEGIN { printf "%.1f\n", b * 8 / 1000000 }'
    ;;
esac
