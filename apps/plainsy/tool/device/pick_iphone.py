"""Prints the UDID of a plain iPhone simulator on the newest iOS.

Reads `xcrun simctl list devices available -j` from stdin.
"""
import json
import sys

devices = json.load(sys.stdin)['devices']
runtimes = sorted(
    (k for k in devices if '.iOS-' in k),
    key=lambda k: [int(x) for x in k.split('iOS-')[1].split('-')],
)
for runtime in reversed(runtimes):
    for d in devices[runtime]:
        name = d['name']
        if name.startswith('iPhone') and not any(
                w in name for w in ('Pro', 'Plus', 'Max', 'SE', 'Air', 'mini')):
            print(d['udid'])
            sys.exit(0)
for runtime in reversed(runtimes):
    for d in devices[runtime]:
        if d['name'].startswith('iPhone'):
            print(d['udid'])
            sys.exit(0)
sys.exit('no iPhone simulator found')
