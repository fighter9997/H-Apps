# H! release checklist / قائمة فحص قبل أي إصدار

Every H! app must pass **all** of this before a release is published. One
failed line means no release. A line that could not be run is written as
"not tested" in the report, never as passed.

كل تطبيق H! لازم يعبر كل البنود قبل النشر. بند واحد فاشل = ماكو إصدار. البند
اللي ما انفحص ينكتب «ما انفحص»، مو «نجح».

How it runs: **Actions > H! first run > Run workflow** (`.github/workflows/firstrun.yaml`).
It installs the app from the real installer (the published release, or one
built from the branch) on fresh Windows, macOS (Apple silicon and Intel) and
Linux machines and runs `test/e2e/firstrun.spec.js` of the app against the
installed app. The release gate (`release_gate.yaml`) runs it too.

## 1. Install like a new user / تنصيب مثل مستخدم جديد

- [ ] Download the installer from the release page, not a build folder.
- [ ] Windows: the `.exe` installs silently into a folder with Arabic letters and spaces (`C:\برامج تجربة\...`) and the app starts from there.
- [ ] macOS: the `.dmg` opens, the app is copied to Applications and starts. (Gatekeeper's "Open Anyway" needs a person: checked by hand, or written as not tested.)
- [ ] Linux: the AppImage starts with a double-click on a fresh Ubuntu 24.04 **without** extra packages. Fresh Ubuntu has no `libfuse2`, so the AppImage is built with the static runtime (`"toolsets": { "appimage": "1.0.3" }` in the electron-builder config).
- [ ] The app starts on the first try with no settings, no models and no cache (a fresh profile).
- [ ] The second start works too and remembers the settings.

## 2. Weak computer / حاسبة ضعيفة

- [ ] No graphics card: runs with `--disable-gpu` (software drawing). The CI machines have no real GPU.
- [ ] Two CPU cores (Windows: CPU affinity; Linux: `taskset` and a CPU quota).
- [ ] 2 GB of memory for the app (Linux: a memory limit on the app's process group). The app must not be killed.
- [ ] Small screen: 1366×768.
- [ ] The window shows within 20 seconds and is never blank (checked on a real screenshot of the window, not on the page code).
- [ ] The window never freezes: the longest pause of the window is under 2.5 seconds, during the whole job. When it does, the gate prints when each long pause came and how far the work was (`release-gate/firstrun/watch.js`). A freeze is a fail even when a rerun passes: report both, with both videos.
- [ ] Old processors without AVX or AVX2 (the gate's "Old processors" job): each app's engine works, and H! Voice turns the 11 s JFK recording into the right text in a time near the last release (a slowdown fails, as one did when every pause cut the audio into pieces).

## 3. Arabic names / أسماء عربية

- [ ] Arabic user profile: Windows AppData and Temp, and Linux HOME, point to a folder named `حسين تجربة` (with a space).
- [ ] Arabic file and folder names in every input and output.
- [ ] H! Voice: pasting works with the **Arabic keyboard layout on**: the text arrives in the target box and the clipboard holds what it held before (Windows: `tools/ci/smoke_windows.ps1` with layout 00000401; Linux: `tools/ci/e2e_linux.sh` step 6 with `setxkbmap -layout ara`). **Manual on macOS**: it needs the Accessibility permission, which a CI Mac can't grant, so it is checked by hand on a real Mac before each release.
- [ ] Burned-in Arabic captions that start with an English word (a brand name) read right to left, with end punctuation on the left (H! Clip, H! Reframe).

## 4. Internet (apps that download something) / الإنترنت

- [ ] Slow internet in **both** directions (Linux: 8 Mbit/s with 150 ms round trip, `release-gate/firstrun/net.sh`, which runs the app in its own network namespace so only the app's line is slowed). The speed is measured from inside that namespace and the measured number goes in the report: shaping only what leaves the machine does not slow a download.
- [ ] The connection is cut in the middle for 4 minutes, then comes back (Linux: `net.sh cut`; Windows: a firewall rule that blocks the app itself). The app either goes on by itself, or shows a clear message with a retry button. It never sits at the same number forever.
- [ ] The download can be cancelled, and starting again does not start from zero when the file is big.
- [ ] A broken or changed file is never used (checksum).
- [ ] H! Voice: the line is cut for **4 minutes** in the middle of the model download and comes back; the download goes on by itself and finishes (Windows: `release-gate/firstrun/slowproxy.py` at 2 Mbit/s with `H_NET_CUT_S=240`; Linux: `net.sh cut`). **Manual on macOS** until the Mac gate can drive the download screen (Accessibility).
- [ ] H! Voice: pressing **another model's Download while one is downloading** does not stop the running one; the other buttons are off and say one at a time (Linux gate: `release-gate/firstrun/voice-firstrun.mjs` checks the other buttons are off after the reload below).
- [ ] H! Voice: the window **reloaded mid-download** (F5, or a WebView2 restart) still shows the download with its Cancel button, and no second download of the same file can start (Linux gate: `voice-firstrun.mjs`, `H_RELOAD_AT=10`). F5 and Ctrl+R (Cmd+R) do nothing in the window.
- [ ] H! Voice: with the microphone **blocked** (privacy setting off), the bar says to allow it in Settings instead of "Didn't hear anything" (unit test `a_blocked_microphone_is_told_apart_from_a_quiet_room`; checked by hand on a Mac and a Windows PC). The macOS CI checks the app has the microphone text and, if it is signed with the hardened runtime, the microphone entitlement.
- [ ] A captive-portal or block page (HTML with 200) answering a resumed download leaves what is on disk untouched; a full disk stops at once with a "free up space" message (H! Clip: `test/unit/download-hostile.test.js`; H! Voice: `crates/fetch/src/tests.rs`, also a wrong range answer, a range past the end and a redirect loop).

## 5. The main job, for real / الشغل الأساسي

- [ ] A big real file (Reframe: a 5-minute 1080p video; Twins: hundreds of 12 MP photos with a few broken ones; Clip: real speech with the real engine and the real model; Voice: the real model download).
- [ ] Progress is honest: inside one step it only goes forward (a count may start again only when the screen names a new step or a new file), it moves at least every 3 minutes, and it reaches the end.
- [ ] Cancel works in the middle and leaves no half files.
- [ ] A broken input file gives a clear message in the app's language, not a code error, and the app keeps working.
- [ ] The job finishes and the result is checked (file count, size, length, or the text).
- [ ] H! Clip: on **real speech** (FLEURS readings, Arabic and English, `test/integration/engine.test.js`), no clip edge is inside sound: each start and end sits at a quiet dip of the video's own audio, within 0.15 s of the words as timed and never past a word's middle; every exported clip starts and ends in quiet. Runs on every H! Clip push (`clip.yaml`).
- [ ] H! Voice: the listening bar is **240×52 from its first frame** on every system, shows the app's language (English mode too), and the dots sit after the Arabic words (`tools/ci/e2e_linux.sh` checks the first frame on Linux).
- [ ] H! Voice: a **two-minute dictation with a knock or a cough** near the microphone keeps its end (Linux smoke: `tools/ci/long_dictation.py` makes a 110 s English and Arabic recording and checks the whole text, the start and the end; runs on every H! Voice push).

## 6. Video of the real test / فيديو الفحص الحقيقي

- [ ] The screen of the test machine is recorded for the whole run (install, first start, the main job, the stop, the end), with ffmpeg on the machine itself: Windows `gdigrab`, Linux `x11grab` on the test screen, macOS `avfoundation`.
- [ ] Not edited, only cut at the start and end. No happy-path rerun: the video is of the same run as the report.
- [ ] Each video says which machine and which conditions (system, cores, memory limit, GPU off, network speed and cut).
- [ ] The videos go with the report to the owner. A system whose video could not be recorded says so.

## 7. Report / التقرير

- [ ] Every app and system gets one line: passed, failed, or not tested (with the reason).
- [ ] The watchdog numbers (longest pause, start time) are kept as a CI artifact.
- [ ] Nothing is published until the owner says yes. The owner publishes the release.
