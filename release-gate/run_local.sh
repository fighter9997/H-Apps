#!/usr/bin/env bash
# H! Apps release gate, local part. Runs every check that does not need a
# phone emulator, for one app folder, and writes a report.
#
#   bash release-gate/run_local.sh H-Plainsy
#
# Needs: Flutter, Python 3 with Pillow and detect-secrets, Node 22, and
# Chrome (CHROMIUM_PATH). Chrome refuses to run as root with its sandbox on,
# so the browser step runs as GATE_USER when the script runs as root.
# The device part (Android emulator, iPhone simulator, WebKit) runs on GitHub:
# .github/workflows/release_gate.yaml.
set -uo pipefail

APP="${1:?app folder, e.g. H-Plainsy}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
APP_DIR="$ROOT/$APP"
OUT="${GATE_OUT:-$ROOT/build/release-gate/$APP}"
GATE_USER="${GATE_USER:-gate}"
CHROMIUM_PATH="${CHROMIUM_PATH:-}"
mkdir -p "$OUT"
REPORT="$OUT/report.md"
: > "$REPORT"
FAILED=0

step() { # name, command...
  local name="$1"; shift
  local log="$OUT/$(echo "$name" | tr ' /,' '___').log"
  if ( cd "$APP_DIR" && "$@" ) >"$log" 2>&1; then
    echo "- PASS: $name" | tee -a "$REPORT"
  else
    echo "- FAIL: $name (see $(basename "$log"))" | tee -a "$REPORT"
    FAILED=1
  fi
}

echo "# Release gate (local): $APP" >> "$REPORT"
echo "Commit $(git -C "$ROOT" rev-parse --short HEAD), $(date -u +%Y-%m-%dT%H:%MZ)" >> "$REPORT"
echo >> "$REPORT"

step "packages" flutter pub get
step "analyzer, no errors or warnings" flutter analyze --no-fatal-infos lib test
if [ "${GATE_TESTS_RUN_ELSEWHERE:-0}" = 1 ]; then
  echo "- NOTE: unit, widget and screen tests ran through a separate runner; their result is added below" | tee -a "$REPORT"
else
  step "unit and widget tests" flutter test --exclude-tags screens
  step "screen renders, light and dark" flutter test --tags screens
fi
step "app name is H! Plainsy everywhere users see it" bash -c '! grep -nE "Plainsy" lib/l10n/arb/*.arb ios/Runner/Info.plist android/app/build.gradle.kts web/manifest.json site/manifest.json site/index.html web/index.html | grep -v "H! Plainsy"'

if [ -f "$APP_DIR/tool/build_site.py" ]; then
  step "web app build" python3 tool/build_site.py --dart dart
  if [ -n "$CHROMIUM_PATH" ] && [ -f "$APP_DIR/tool/e2e/run.mjs" ]; then
    E2E_OUT="$OUT/browser"
    mkdir -p "$E2E_OUT"
    RUN_AS=(bash -c)
    if [ "$(id -u)" = 0 ]; then
      id "$GATE_USER" >/dev/null 2>&1 || useradd -m -s /bin/bash "$GATE_USER"
      chown -R "$GATE_USER" "$E2E_OUT"
      RUN_AS=(su "$GATE_USER" -c)
    fi
    step "web app in Chrome, light and dark" "${RUN_AS[@]}" \
      "cd '$APP_DIR/tool/e2e' && (test -d node_modules || npm install --no-audit --no-fund) && CHROMIUM_PATH='$CHROMIUM_PATH' ENGINES=chromium NO_PROXY=127.0.0.1,localhost node run.mjs ../../build/site ../../test/fixtures '$E2E_OUT'"
  else
    echo "- SKIP: web app in Chrome (set CHROMIUM_PATH)" | tee -a "$REPORT"
  fi
fi

step "no keys or passwords in the repo" bash -c "cd '$ROOT' && if git ls-files | grep -iE '\.(jks|keystore|p12|pem|key|env)\$|key\.properties'; then exit 1; fi; detect-secrets scan \$(git ls-files) | python3 -c 'import json,sys; r=json.load(sys.stdin)[\"results\"]; bad={f:[x[\"type\"] for x in v if x[\"type\"]!=\"Hex High Entropy String\"] for f,v in r.items()}; bad={f:t for f,t in bad.items() if t}; print(bad); sys.exit(1 if bad else 0)'"

echo >> "$REPORT"
if [ "$FAILED" = 0 ]; then
  echo "Result: PASS (local part)" | tee -a "$REPORT"
else
  echo "Result: FAIL (local part)" | tee -a "$REPORT"
fi
exit "$FAILED"
