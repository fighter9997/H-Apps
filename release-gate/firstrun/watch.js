'use strict';
// First-run watchdog for the H! Electron apps, used by each app's
// test/e2e/firstrun.spec.js. It watches what a person would see on a weak PC:
// - the window must not be blank (a real screenshot from the app, not the DOM);
// - the window must not freeze: the renderer's event loop is sampled every
//   100 ms and the longest gap is recorded; the main process is checked with
//   a round trip every 500 ms; Electron's own "unresponsive" event is counted;
// - progress must only go forward and must not sit still forever.
// Nothing here needs a package: it only uses what Playwright and Electron give.

const LIMITS = {
  // A person reads a window as frozen after about two seconds without a reaction.
  rendererGapMs: Number(process.env.H_FREEZE_MS || 2500),
  mainRoundTripMs: Number(process.env.H_MAIN_FREEZE_MS || 4000),
};

async function hookRenderer(page) {
  await page.evaluate(() => {
    if (window.__hWatch) return;
    const w = { last: performance.now(), maxGap: 0, gaps: [] };
    window.__hWatch = w;
    setInterval(() => {
      const now = performance.now();
      const gap = now - w.last;
      w.last = now;
      if (gap > w.maxGap) w.maxGap = gap;
      if (gap > 1000) w.gaps.push({ ms: Math.round(gap), at: Math.round(performance.timeOrigin + now) });
    }, 100);
  });
}

// Is the window showing something? Counts distinct colours on a grid of the
// app's own screenshot. A blank white, black or grey window has one or two.
async function looksBlank(app) {
  const r = await app.evaluate(async ({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows().find((x) => x.isVisible()) || BrowserWindow.getAllWindows()[0];
    if (!w) return { error: 'no window' };
    const img = await w.webContents.capturePage();
    const { width, height } = img.getSize();
    if (!width || !height) return { width, height, colours: 0 };
    const bmp = img.toBitmap();
    const seen = new Set();
    const step = Math.max(1, Math.floor(Math.min(width, height) / 60));
    for (let y = 0; y < height; y += step) {
      for (let x = 0; x < width; x += step) {
        const i = (y * width + x) * 4;
        // Round a little so anti-aliasing of one colour does not count as many.
        seen.add(`${bmp[i] >> 3},${bmp[i + 1] >> 3},${bmp[i + 2] >> 3}`);
      }
    }
    return { width, height, colours: seen.size };
  });
  return r;
}

// What the test really ran on: cores the app could use and its memory limit.
function machine() {
  const os = require('node:os');
  const fs = require('node:fs');
  let memLimit = null;
  try {
    const cg = fs.readFileSync('/proc/self/cgroup', 'utf8').trim().split(':').pop();
    const v = fs.readFileSync(`/sys/fs/cgroup${cg}/memory.max`, 'utf8').trim();
    if (v !== 'max') memLimit = `${Math.round(Number(v) / 1048576)} MB`;
  } catch {}
  return { platform: `${process.platform} ${os.release()} ${process.arch}`, cores: os.availableParallelism ? os.availableParallelism() : os.cpus().length, memory: `${Math.round(os.totalmem() / 1048576)} MB`, memLimit, gpuArgs: process.env.H_E2E_ARGS || '', display: process.env.DISPLAY || null };
}

async function start(app, page, { name = 'app' } = {}) {
  const state = { name, t0: Date.now(), roundTrips: [], maxRoundTrip: 0, unresponsive: 0, stopped: false, blankChecks: [], progress: [] };
  await app.evaluate(({ BrowserWindow }) => {
    globalThis.__hUnresponsive = 0;
    for (const w of BrowserWindow.getAllWindows()) w.on('unresponsive', () => { globalThis.__hUnresponsive += 1; });
  });
  // Where the window really is: the screen video only shows what is on the display.
  const where = await app.evaluate(({ BrowserWindow, screen }) => {
    const w = BrowserWindow.getAllWindows()[0];
    return { display: process.env.DISPLAY || null, wayland: process.env.WAYLAND_DISPLAY || null, visible: w ? w.isVisible() : null, bounds: w ? w.getBounds() : null, screen: screen.getPrimaryDisplay().size };
  }).catch((e) => ({ error: e.message }));
  console.log(`window: ${JSON.stringify(where)}`);
  await hookRenderer(page);
  // Main-process round trip: if the main process is busy, this answer is late.
  (async () => {
    while (!state.stopped) {
      const t0 = Date.now();
      try {
        await app.evaluate(() => 1);
      } catch {
        break;
      }
      const dt = Date.now() - t0;
      state.roundTrips.push(dt);
      if (dt > 1000) (state.slowRoundTrips = state.slowRoundTrips || []).push({ ms: dt, at: t0 });
      if (dt > state.maxRoundTrip) state.maxRoundTrip = dt;
      await new Promise((r) => setTimeout(r, 500));
    }
  })();
  return {
    state,
    // Checks the window is not blank, with a few tries while it paints.
    async expectNotBlank(label) {
      let last;
      for (let i = 0; i < 20; i++) {
        last = await looksBlank(app);
        if (last.colours >= 4) break;
        await new Promise((r) => setTimeout(r, 500));
      }
      const text = await page.evaluate(() => (document.body && document.body.innerText || '').trim().length);
      state.blankChecks.push({ label, ...last, text });
      if (!(last.colours >= 4) || text < 10) {
        throw new Error(`${name}: the window looks blank at "${label}" (${JSON.stringify(last)}, ${text} characters of text)`);
      }
    },
    // Record a progress value (0..1 or 0..100) seen on screen, with the time.
    noteProgress(v) {
      state.progress.push({ t: Date.now(), v });
    },
    async renderer() {
      return page.evaluate(() => ({ maxGap: Math.round(window.__hWatch ? window.__hWatch.maxGap : -1), gaps: window.__hWatch ? window.__hWatch.gaps.slice(0, 20) : [] }));
    },
    // Stops watching and returns what was seen, or throws if the app froze.
    async finish() {
      state.stopped = true;
      let r = { maxGap: -1, gaps: [] };
      try {
        r = await this.renderer();
      } catch {}
      try {
        state.unresponsive = await app.evaluate(() => globalThis.__hUnresponsive || 0);
      } catch {}
      const report = {
        name,
        machine: machine(),
        rendererMaxGapMs: r.maxGap,
        rendererLongGapsMs: r.gaps,
        mainMaxRoundTripMs: state.maxRoundTrip,
        mainSlowRoundTrips: state.slowRoundTrips || [],
        unresponsiveEvents: state.unresponsive,
        blankChecks: state.blankChecks,
        progressSteps: state.progress.length,
      };
      const problems = [];
      if (r.maxGap > LIMITS.rendererGapMs) problems.push(`the window froze for ${r.maxGap} ms (limit ${LIMITS.rendererGapMs})`);
      if (state.maxRoundTrip > LIMITS.mainRoundTripMs) problems.push(`the main process did not answer for ${state.maxRoundTrip} ms (limit ${LIMITS.mainRoundTripMs})`);
      if (state.unresponsive > 0) problems.push(`Electron reported the window unresponsive ${state.unresponsive} time(s)`);
      const back = state.progress.findIndex((p, i) => i > 0 && p.v < state.progress[i - 1].v - 1e-9);
      if (back > 0) problems.push(`progress went back from ${state.progress[back - 1].v} to ${state.progress[back].v}`);
      // When the long pauses came, and how far the work on screen was then.
      if (problems.length) {
        const when = (p) => {
          const seen = state.progress.filter((x) => x.t <= p.at).pop();
          return `${p.ms} ms at +${Math.round((p.at - state.t0) / 1000)} s${seen ? ` (progress ${seen.v})` : ''}`;
        };
        const longs = [...r.gaps.map((g) => ({ ...g, kind: 'window' })), ...(state.slowRoundTrips || []).map((g) => ({ ...g, kind: 'main' }))]
          .filter((g) => typeof g === 'object' && g.at).sort((a, b) => a.at - b.at).slice(0, 12);
        if (longs.length) problems.push(`long pauses: ${longs.map((g) => `${g.kind} ${when(g)}`).join(', ')}`);
      }
      report.problems = problems;
      return report;
    },
  };
}

// Writes the watchdog report for the CI summary and fails on problems.
function check(report, outFile) {
  const fs = require('node:fs');
  if (outFile) {
    let all = [];
    try { all = JSON.parse(fs.readFileSync(outFile, 'utf8')); } catch {}
    all.push(report);
    fs.writeFileSync(outFile, JSON.stringify(all, null, 2));
  }
  if (report.problems.length) throw new Error(`${report.name}: ${report.problems.join('; ')}`);
}

// Low-end launch arguments: software rendering, no GPU. Extra ones come from H_E2E_ARGS.
function lowEndArgs() {
  const extra = (process.env.H_E2E_ARGS || '').split(' ').filter(Boolean);
  return extra;
}

// Runs a shell command given in an environment variable (used to cut and
// restore the network in the middle of a download). Returns false if unset.
function runHook(envName) {
  const cmd = process.env[envName];
  if (!cmd) return false;
  const { execSync } = require('node:child_process');
  execSync(cmd, { stdio: 'inherit', shell: process.platform === 'win32' ? 'powershell.exe' : '/bin/bash' });
  return true;
}

module.exports = { start, check, lowEndArgs, runHook, looksBlank, LIMITS };
