# H! release gate

Every H! app goes through this gate before it is published. An app is
published only when every check passes and the owner says so.

## Part 1: local (any Linux machine)

    bash release-gate/run_local.sh H-Plainsy

Checks: packages, analyzer, unit and widget tests, screen renders in light
and dark, the app name users see, the web app build, the web app in Chrome
(light and dark, every step), and that no key or password is in the repo.
Writes `build/release-gate/<app>/report.md` and exits non-zero on any failure.
Set `CHROMIUM_PATH` to a Chrome binary for the browser check.

## Part 2: GitHub (real devices)

Actions > **H! release gate** > Run workflow > pick the app. It runs the app's
full CI (APK build, web in Chrome and Safari, iPhone build check) and its device
tests (real Android emulator: the whole app plus Share and Open with from outside; real iPhone simulator: the native app starts and keeps running, and the web app opens in Safari). The verdict job passes
only when all of them pass. Nothing is published: files go to draft releases.

## After both parts pass

1. Download the APKs from the draft release.
2. Sign them with the app's key from the private HAppSync repo (never here).
3. Verify the signature, then ask the owner. Publish only on their yes.
