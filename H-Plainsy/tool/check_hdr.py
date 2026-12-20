#!/usr/bin/env python3
"""Checks the HDR test output with an outside reader (Pillow).

Run after `flutter test test/core/gain_map_test.dart`. Pillow reads the
multi-picture index itself: it must list two images (the photo and the gain
map), the gain map must sit where the index says and decode, and the
cleaned photo must have no GPS. (Pillow opens Ultra HDR files as one image
on purpose, so the second image is read from the index here.)
"""
import io
import sys
from PIL import Image

ok = True
for name in ('ultra_hdr_source.jpg', 'ultra_hdr_clean.jpg', 'iso_clean.jpg'):
    with open(f'build/hdr/{name}', 'rb') as fh:
        data = fh.read()
    im = Image.open(io.BytesIO(data))
    im.load()
    mp = im._getmp() or {}
    entries = mp.get(0xB002, [])
    gps = im.getexif().get_ifd(0x8825)
    line = f'{name}: photo={im.size} mp_images={len(entries)} gps_tags={len(gps)}'
    if len(entries) != 2:
        ok = False
        print(line, '\n  FAIL: index does not list 2 images')
        continue
    # Offsets count from the index's TIFF header, which Pillow records.
    second = entries[1]
    if im.format == 'MPO':
        # Pillow opened it as a multi-picture file and placed the images.
        start = im._MpoImageFile__mpoffsets[1]
    else:
        start = second['DataOffset'] + im.info['mpoffset']
    size = second['Size']
    gain = None
    try:
        g = Image.open(io.BytesIO(data[start:start + size]))
        g.load()
        gain = (start, g.size)
    except Exception as e:
        print(f'  gain map read error: {e}')
    if 'clean' in name and start + size != len(data):
        ok = False
        print(f'  FAIL: {len(data) - start - size} bytes after the gain map')
    line += f' gain_map_at={gain[0] if gain else None} gain_map_size={gain[1] if gain else None}'
    print(line)
    if gain is None:
        ok = False
        print('  FAIL: gain map does not decode at the index offset')
    if 'clean' in name and gps:
        ok = False
        print('  FAIL: GPS left in the cleaned photo')
sys.exit(0 if ok else 1)
