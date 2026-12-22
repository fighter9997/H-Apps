#!/usr/bin/env bash
# A weak, cuttable internet line for the app under test, on Linux.
# The app runs in its own network namespace "h", joined to the machine by a veth pair;
# the line is shaped on both ends of that pair, so downloads and uploads are both slowed,
# and the runner's own connection to GitHub is never touched.
#   net.sh on 8mbit     make the namespace: 8 Mbit/s each way, 150 ms round trip
#   net.sh cut          nothing goes in or out of the namespace
#   net.sh back         the slow line again
#   net.sh off          remove the namespace
#   net.sh measure      prints the real download speed inside the namespace, in Mbit/s
# Run the app with:  sudo ip netns exec h runuser -u runner -- ...
# Run as root. Works from inside the namespace too (the test's cut and restore hooks).
set -eu
host="nsenter --net=/proc/1/ns/net"
ns="ip netns exec h"
state=/tmp/h-net-rate
shape() { # $1: netem arguments
  $host tc qdisc replace dev h0 root netem $1
  $ns tc qdisc replace dev h1 root netem $1
}
case "$1" in
  on)
    set -x
    rate="$2"
    dev=$($host ip route get 1.1.1.1 | awk '{for (i = 1; i <= NF; i++) if ($i == "dev") { print $(i + 1); exit }}')
    modprobe sch_netem 2>/dev/null || { apt-get install -y -qq "linux-modules-extra-$(uname -r)" >/dev/null && modprobe sch_netem; }
    ip netns add h
    $host ip link add h0 type veth peer name h1
    $host ip link set h1 netns h
    $host ip addr add 10.77.0.1/24 dev h0
    $host ip link set h0 up
    $ns ip addr add 10.77.0.2/24 dev h1
    $ns ip link set h1 up
    $ns ip link set lo up
    $ns ip route add default via 10.77.0.1
    $host sysctl -qw net.ipv4.ip_forward=1
    $host iptables -t nat -A POSTROUTING -s 10.77.0.0/24 -o "$dev" -j MASQUERADE
    # Docker on the runner sets FORWARD to drop: let this pair through first.
    $host iptables -I FORWARD 1 -i h0 -j ACCEPT
    $host iptables -I FORWARD 1 -o h0 -j ACCEPT
    mkdir -p /etc/netns/h
    printf 'nameserver 1.1.1.1\nnameserver 8.8.8.8\n' > /etc/netns/h/resolv.conf
    shape "rate $rate delay 75ms limit 10000"
    $host tc qdisc show dev h0; $ns tc qdisc show dev h1
    echo "$rate" > "$state"
    # The namespace must reach the internet, or nothing was tested.
    $ns curl -sS -o /dev/null --max-time 30 https://github.com
    ;;
  cut)
    shape "loss 100%"
    ;;
  back)
    shape "rate $(cat "$state") delay 75ms limit 10000"
    ;;
  off)
    $host iptables -t nat -S POSTROUTING | grep -- '-s 10.77.0.0/24' | sed 's/^-A/-D/' | while read -r r; do $host iptables -t nat $r; done
    $host iptables -D FORWARD -i h0 -j ACCEPT 2>/dev/null || true
    $host iptables -D FORWARD -o h0 -j ACCEPT 2>/dev/null || true
    ip netns del h 2>/dev/null || true
    $host ip link del h0 2>/dev/null || true
    rm -rf /etc/netns/h
    ;;
  measure)
    # The first 4 MB of a published H! file; speed_download is bytes per second.
    bps=$($ns curl -sL -o /dev/null -w '%{speed_download}' --max-time 60 -r 0-4194303 \
      "https://github.com/fighter9997/H-Apps/releases/download/reframe-v1.0.0/H-Reframe-1.0.0-linux-x86_64.AppImage" || echo 0)
    awk -v b="$bps" 'BEGIN { printf "%.1f\n", b * 8 / 1000000 }'
    ;;
esac
