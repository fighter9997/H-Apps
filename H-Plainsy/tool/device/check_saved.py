"""Checks the photos Plainsy saved into the emulator's gallery, with Pillow.

Each one must open, have no GPS and no camera serial. The Ultra HDR one
must still carry its gain map (a second image in its MPF index).

    python3 tool/device/check_saved.py <folder with saved-*.jpg>
"""
import io
import json
import pathlib
import sys

from PIL import Image

folder = pathlib.Path(sys.argv[1])
results = []


def check(name, ok, info=''):
    results.append({'step': name, 'ok': bool(ok), 'info': str(info)})
    print(('PASS ' if ok else 'FAIL ') + name + (f' | {info}' if info else ''))


files = sorted(folder.glob('saved-*'))
check('there are saved photos to check', files, [f.name for f in files])
for f in files:
    data = f.read_bytes()
    try:
        im = Image.open(io.BytesIO(data))
        im.load()
    except Exception as e:  # noqa: BLE001 - report any decode failure
        check(f'{f.name} opens', False, e)
        continue
    exif = im.getexif()
    gps = exif.get_ifd(0x8825)
    check(f'{f.name}: no GPS', not gps, dict(gps) if gps else '')
    sub = exif.get_ifd(0x8769)
    check(f'{f.name}: no camera serial', 0xA431 not in sub)
    if 'ultra_hdr' in f.name:
        mp = getattr(im, '_getmp', lambda: None)() or {}
        entries = mp.get(0xB002) or []
        check(f'{f.name}: still has its HDR gain map', len(entries) >= 2,
              f'{len(entries)} images in the MPF index')

(folder / 'saved-check.json').write_text(json.dumps(results, indent=1))
sys.exit(1 if not results or any(not r['ok'] for r in results) else 0)
