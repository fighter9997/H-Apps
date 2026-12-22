#!/usr/bin/env bash
# Slows or cuts this Linux machine's internet in both directions, like a weak line.
#   net.sh on 8mbit     downloads and uploads limited to 8 Mbit/s, 150 ms round trip
#   net.sh cut          nothing goes in or out
#   net.sh back         the slow line again
#   net.sh off          normal internet
#   net.sh measure      prints the real download speed in Mbit/s
# Downloads are shaped through an ifb device: netem on the normal device only
# touches what leaves the machine, so on its own it does not slow a download.
# Run as root.
set -eu
dev=$(ip route get 1.1.1.1 | awk '{for (i = 1; i <= NF; i++) if ($i == "dev") { print $(i + 1); exit }}')
state=/tmp/h-net-rate
case "$1" in
  on)
    set -x
    rate="$2"
    modprobe ifb numifbs=1 2>/dev/null && modprobe sch_netem 2>/dev/null \
      || { apt-get install -y -qq "linux-modules-extra-$(uname -r)" >/dev/null && modprobe ifb numifbs=1 && modprobe sch_netem; }
    ip link show ifb0 >/dev/null 2>&1 || ip link add ifb0 type ifb
    ip link set ifb0 up
    # The machine may already have qdiscs of its own (mq, fq_codel, ingress): replace them.
    echo "qdiscs before: $(tc qdisc show dev "$dev" | tr '\n' ';')"
    # Incoming packets go through ifb0, where netem can hold them back. Some machines already
    # have a clsact qdisc (which also owns the ingress hook): then the filter goes on that.
    if tc qdisc show dev "$dev" | grep -q clsact; then parent=ffff:fff2; else
      tc qdisc del dev "$dev" ingress 2>/dev/null || true
      tc qdisc add dev "$dev" handle ffff: ingress; parent=ffff:
    fi
    tc filter add dev "$dev" parent $parent protocol all prio 1 matchall action mirred egress redirect dev ifb0 2>/dev/null \
      || tc filter add dev "$dev" parent $parent protocol all prio 1 u32 match u32 0 0 action mirred egress redirect dev ifb0
    tc qdisc replace dev ifb0 root netem rate "$rate" delay 75ms limit 10000
    tc qdisc replace dev "$dev" root netem rate "$rate" delay 75ms limit 10000
    tc qdisc show dev "$dev"; tc qdisc show dev ifb0
    echo "$rate" > "$state"
    ;;
  cut)
    tc qdisc change dev ifb0 root netem loss 100%
    tc qdisc change dev "$dev" root netem loss 100%
    ;;
  back)
    rate=$(cat "$state")
    tc qdisc change dev ifb0 root netem rate "$rate" delay 75ms limit 10000
    tc qdisc change dev "$dev" root netem rate "$rate" delay 75ms limit 10000
    ;;
  off)
    tc qdisc del dev "$dev" root 2>/dev/null || true
    tc filter del dev "$dev" parent ffff:fff2 prio 1 2>/dev/null || true
    tc qdisc del dev "$dev" ingress 2>/dev/null || true
    ip link del ifb0 2>/dev/null || true
    ;;
  measure)
    # The first 4 MB of a published H! file; speed_download is bytes per second.
    bps=$(curl -sL -o /dev/null -w '%{speed_download}' --max-time 60 -r 0-4194303 \
      "https://github.com/fighter9997/H-Apps/releases/download/reframe-v1.0.0/H-Reframe-1.0.0-linux-x86_64.AppImage" || echo 0)
    awk -v b="$bps" 'BEGIN { printf "%.1f\n", b * 8 / 1000000 }'
    ;;
esac
