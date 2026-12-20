"""Drives the real Plainsy release APK on an Android emulator through adb.

Covers what only the phone can do: Share and Open with from other apps,
the maps button, saving into the real gallery, rotation, dark mode and a
cold start. Reads the screen with uiautomator (Flutter exposes its
semantics there). Writes screenshots and report.json to the output folder,
and exits 1 when a step failed.

    python3 tool/device/android_check.py <apk> <fixtures-dir> <out-dir>
"""
import json
import pathlib
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

APK, FIX, OUT = sys.argv[1], pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
OUT.mkdir(parents=True, exist_ok=True)
PKG = 'com.plainsy.app'
ACT = f'{PKG}/.MainActivity'
DIR = '/sdcard/Pictures/PlainsyTest'
results = []
shots = 0


def adb(*args, binary=False):
    r = subprocess.run(['adb', *args], capture_output=True,
                       text=not binary, timeout=120)
    return r.stdout


def sh(cmd):
    return adb('shell', cmd)


def step(name, ok, info=''):
    # A screen element found by find() counts as a pass even when it has no
    # child elements (ElementTree treats such an element as false).
    passed = ok is not None if isinstance(ok, ET.Element) else bool(ok)
    results.append({'step': name, 'ok': passed, 'info': str(info)[:400]})
    print(('PASS ' if passed else 'FAIL ') + name + (f' | {info}' if info else ''),
          flush=True)
    return passed


def shot(name):
    global shots
    shots += 1
    (OUT / f'adb-{shots:02d}-{name}.png').write_bytes(
        adb('exec-out', 'screencap', '-p', binary=True))


def nodes():
    for _ in range(3):
        sh('uiautomator dump /sdcard/ui.xml >/dev/null 2>&1')
        xml = adb('shell', 'cat', '/sdcard/ui.xml')
        try:
            found = list(ET.fromstring(xml).iter('node'))
        except ET.ParseError:
            time.sleep(1)
            continue
        # The app's text reaches the dump through Android's accessibility
        # layer, which the dump itself switches on; Flutter needs a moment
        # to answer. When Plainsy is on screen but shows no text, look again.
        app = [n for n in found if n.get('package') == PKG]
        if app and not any(label(n).strip() for n in app) and _ < 2:
            time.sleep(1.5)
            continue
        # A slow emulator can show "System UI isn't responding" over the
        # app. That is the emulator, not Plainsy: press Wait and look again.
        if any("isn't responding" in label(n) for n in found):
            wait = [n for n in found if (n.get('text') or '') == 'Wait']
            if wait:
                tap(wait[0])
                continue
        (OUT / 'last-screen.xml').write_text(xml)
        return found
    return []


def label(n):
    return (n.get('text') or '') + '\n' + (n.get('content-desc') or '')


def any_of(*looks):
    # An Element with no children is falsy, so never chain finds with `or`.
    for sub, timeout in looks:
        n = find(sub, timeout)
        if n is not None:
            return n
    return None


def find(sub, timeout=20, scroll=False):
    end = time.time() + timeout
    half = time.time() + timeout / 2
    seen = []
    while time.time() < end:
        seen = nodes()
        for n in seen:
            if sub in label(n):
                return n
        if scroll:
            # Scroll down for the first half of the wait, then back up.
            if time.time() < half:
                sh('input swipe 540 1500 540 1000 300')
            else:
                sh('input swipe 540 1000 540 1500 300')
        time.sleep(0.7)
    # Keep what the screen showed instead, so a miss can be explained.
    miss = OUT / 'find-misses.txt'
    with miss.open('a') as fh:
        fh.write(f'--- looked for {sub!r}; the screen showed:\n')
        fh.write('\n'.join(repr(label(n)) for n in seen if label(n).strip()) + '\n')
    return None


def tap(n):
    x1, y1, x2, y2 = map(int, re.findall(r'\d+', n.get('bounds')))
    sh(f'input tap {(x1 + x2) // 2} {(y1 + y2) // 2}')
    time.sleep(1)


def top_activity():
    return sh('dumpsys activity activities | '
              'grep -m1 -E "topResumedActivity|mResumedActivity"').strip()


def scan():
    sh('content call --uri content://media --method scan_volume '
       '--arg external_primary')
    time.sleep(2)


def media_rows(where=''):
    out = sh('content query --uri content://media/external/images/media '
             '--projection _id:_display_name:relative_path' + where)
    rows = []
    for line in out.splitlines():
        m = re.search(r'_id=(\d+), _display_name=(.*?), relative_path=(.*)$', line)
        if m:
            rows.append((m.group(1), m.group(2), m.group(3)))
    return rows


def share_image(name, mime='image/jpeg', action='SEND'):
    """Shares one photo to Plainsy from the test sender app."""
    # --activity-clear-task: Plainsy opens inside the sender's task, as it
    # does from a gallery; clearing that task lets the next share start.
    return sh(f'am start -S -W --activity-clear-task -n com.happs.sender/.Share --es name {name} '
              f'--es mime {mime} --es action {action}')


def main():
    start = int(time.time())
    adb('uninstall', PKG)
    out = adb('install', '-r', APK)
    if not step('install the release APK', 'Success' in out, out.strip()[-200:]):
        return
    adb('logcat', '-G', '16M')
    adb('logcat', '-c')
    sh('settings put global hide_error_dialogs 1')
    sh(f'am start -W -n {ACT}')
    step('opens on the photo tool', find('تنظيف الصور', 30))
    shot('home')

    # Put test photos in the gallery, as another app would see them.
    names = ['photo.jpg', 'ultra_hdr.jpg', 'plain.jpg', 'photo.png']
    sh(f'mkdir -p {DIR}')
    for n in names:
        adb('push', str(FIX / n), f'{DIR}/{n}')
    scan()
    ids = {name: i for i, name, path in media_rows()
           if name in names and 'PlainsyTest' in path}
    step('test photos are in the gallery', len(ids) == len(names), ids)
    # adb cannot hand photos to another app on Android 14 (the system drops
    # the grant), so a tiny test app shares them, as a gallery would: from
    # its own content provider, with a read grant (tool/device/sender).
    sender_apk = 'build/device-sender.apk'
    step('install the test sender app', 'Success' in adb('install', '-r', str(sender_apk)))
    # Opened once with nothing to share, it makes its own files folder.
    sh('am start -W -n com.happs.sender/.Share')
    time.sleep(1)
    sender_dir = '/sdcard/Android/data/com.happs.sender/files'
    for n in names:
        adb('push', str(FIX / n), f'{sender_dir}/{n}')
    uri = {n: n for n in ids}

    # Share from another app, one photo at a time (adb cannot send a list).
    # Each share from outside opens Plainsy with that photo.
    if 'photo.jpg' in uri:
        share_image(uri['photo.jpg'])
        step('Share: photo.jpg opens in Plainsy', find('photo.jpg', 25, scroll=True))
        shot('shared-photo')
        row = find('photo.jpg', 5, scroll=True)
        if row is not None:
            tap(row)
        step('details show the location from the shared photo',
             any_of(('33.31520', 15), ('مكان التقاط', 5), ('44.36610', 5)))
        shot('details-location')
        maps = find('فتح في الخرائط', 10, scroll=True)
        if step('maps button is there', maps):
            tap(maps)
            time.sleep(3)
            act = top_activity()
            if PKG in act:
                step('maps button: no maps app here, so the coordinates were copied',
                     find('تم نسخ الإحداثيات', 6), act)
            else:
                step('maps button opened a maps app', True, act)
                sh('input keyevent 4')
                time.sleep(2)
        shot('after-maps')
        sh('input keyevent 4')
        time.sleep(1.5)
    if 'photo.png' in uri:
        share_image(uri['photo.png'], 'image/png')
        step('Share: photo.png opens in Plainsy', find('photo.png', 25, scroll=True))
    # Open with (VIEW), as a file manager or gallery does.
    if 'plain.jpg' in uri:
        share_image(uri['plain.jpg'], action='VIEW')
        step('Open with: plain.jpg opens in Plainsy', find('plain.jpg', 25, scroll=True))
    if 'ultra_hdr.jpg' in uri:
        share_image(uri['ultra_hdr.jpg'])
        step('Share: ultra_hdr.jpg opens in Plainsy', find('ultra_hdr.jpg', 25, scroll=True))
    shot('shared-list')
    # What Android and Plainsy said about the shares, for the report.
    (OUT / 'share-log.txt').write_text(adb(
        'logcat', '-d', '-s', 'Plainsy:V', 'ActivityManager:W',
        'ActivityTaskManager:I', 'AndroidRuntime:E'))

    # Clean all, then save into the real gallery.
    clean = find('إزالة البيانات من', 15, scroll=True)
    if step('clean button is there', clean):
        tap(clean)
    save = find('حفظ في الصور', 240, scroll=True)
    if step('cleaning finishes', save):
        shot('cleaned')
        tap(save)
        step('saved to the gallery message', find('معرض الصور', 20))
        shot('saved')
    time.sleep(3)
    scan()
    saved = []
    for i, name, path in media_rows(f' --where "date_added>={start - 5}"'):
        if 'PlainsyTest' in path:
            continue
        data = adb('shell', 'content', 'read', '--uri',
                   f'content://media/external/images/media/{i}', binary=True)
        (OUT / f'saved-{name}').write_bytes(data)
        saved.append(f'saved-{name}')
    step('the cleaned Ultra HDR photo is in the gallery',
         any('ultra_hdr' in n for n in saved), saved)
    (OUT / 'saved.json').write_text(json.dumps(saved))

    # Share text from another app.
    sh("am start -W -a android.intent.action.SEND -t text/plain "
       "--es android.intent.extra.TEXT '**test**  text  with   spaces' "
       f"-n {ACT}")
    step('shared text is cleaned', find('النتيجة', 20))
    shot('shared-text')

    # Rotation and dark mode must not break the screen.
    sh('settings put system accelerometer_rotation 0')
    sh('settings put system user_rotation 1')
    time.sleep(3)
    shot('landscape')
    step('still running in landscape', PKG in top_activity())
    sh('settings put system user_rotation 0')
    sh('cmd uimode night yes')
    time.sleep(3)
    shot('dark')
    step('still running in dark mode', PKG in top_activity())
    sh('cmd uimode night no')

    # Cold start.
    sh(f'am force-stop {PKG}')
    sh(f'am start -W -n {ACT}')
    step('cold start opens again', find('تنظيف الصور', 30))

    log = adb('logcat', '-d', '-b', 'crash') + adb('logcat', '-d', '-s',
                                                    'ActivityManager:E')
    bad = [l for l in log.splitlines()
           if PKG in l and ('FATAL' in l or 'ANR' in l)]
    step('no crash or freeze in the system log', not bad, bad[:3])
    (OUT / 'logcat.txt').write_text(adb('logcat', '-d', '-t', '3000'))


try:
    main()
finally:
    (OUT / 'report.json').write_text(
        json.dumps(results, ensure_ascii=False, indent=1))
    failed = [r['step'] for r in results if not r['ok']]
    print(f'{len(results) - len(failed)}/{len(results)} passed', failed)
    sys.exit(1 if failed or not results else 0)
