'use strict';
/* global window, document, I18N */
(() => {
  const api = window.hclip;
  const $ = (s, r = document) => r.querySelector(s);
  const view = $('#view');
  const layer = $('#layer');

  const ICON = {
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
    upload: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/></svg>',
    film: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8 4v16M16 4v16M3 9h5M3 15h5M16 9h5M16 15h5"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z"/></svg>',
    eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    export: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2"/></svg>',
  };
  const ACCENTS = ['#ffd23f', '#62f2c2', '#a9a7ff', '#ff7a6b', '#4fc3ff', '#ffffff'];
  const STYLE_ACCENT = { pulse: '#ffd23f', punch: '#ffffff', karaoke: '#62f2c2', glass: '#a9a7ff', clean: '#ffffff' };
  const STYLE_FONT = { pulse: 'Cap Cairo', punch: 'Cap Cairo', karaoke: 'Cap Kufi', glass: 'Cap Plex', clean: 'Cap Plex' };

  const S = {
    info: null,
    lang: 'ar',
    screen: 'home',
    video: null, // { id, path, url, name, info, saved }
    setup: { language: 'auto', length: 'medium', count: 6, shape: '9:16', smart: false },
    project: null, // { id, words, clips, ... }
    current: 0,
    picked: new Set(),
    style: { on: true, style: 'pulse', position: 'low', size: 1, accent: '#ffd23f' },
    tab: 'edit',
    task: null,
  };

  let T = I18N.ar;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  // A card's excerpt skips the sentence its title already shows.
  const excerpt = (c) => {
    const t = String(c.text || '');
    const title = String(c.title || '').replace(/…$/, '');
    return title && t.startsWith(title) ? t.slice(title.length).replace(/^[\s.!?؟…،,]+/, '') || t : t;
  };
  // The brand name stays left-to-right inside Arabic sentences.
  const brand = (s) => esc(s).replace(/H! Clip/g, '<bdi dir="ltr" lang="en">H! Clip</bdi>');
  const fmt = (sec) => {
    sec = Math.max(0, Math.round(Number(sec) || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = String(sec % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
  };
  const say = (msg) => {
    $('#live').textContent = '';
    setTimeout(() => ($('#live').textContent = msg), 30);
  };
  function toast(msg, err) {
    const el = document.createElement('div');
    el.className = `toast${err ? ' err' : ''}`;
    el.setAttribute('role', err ? 'alert' : 'status');
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), err ? 6000 : 2600);
  }
  function errText(e) {
    const m = String((e && e.message) || e || '');
    return m.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }

  // ---------- frame ----------
  function applyLang() {
    T = I18N[S.lang];
    document.documentElement.lang = S.lang;
    document.documentElement.dir = T.dir;
    $('#langBtn').textContent = T.langSwitch;
    $('#settingsBtn').innerHTML = ICON.gear;
    $('#settingsBtn').setAttribute('aria-label', T.settings);
    $('#settingsBtn').title = T.settings;
    $('#homeSr').textContent = `, ${T.home}`;
  }
  function applyTheme(theme) {
    const dark = theme === 'dark' || (theme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }
  // Ranges draw their filled part from --v (0-100%), set on every change.
  function fillRange(el) {
    const v = ((Number(el.value) - Number(el.min || 0)) / ((Number(el.max || 100) - Number(el.min || 0)) || 1)) * 100;
    el.style.setProperty('--v', `${v.toFixed(1)}%`);
  }
  document.addEventListener('input', (e) => {
    if (e.target.classList && e.target.classList.contains('range')) fillRange(e.target);
  });
  function setCrumb(name) {
    $('#crumb').classList.toggle('hidden', !name);
    $('#crumbName').textContent = name || '';
  }
  function go(screen) {
    S.screen = screen;
    stopPlayer();
    render();
    view.scrollTop = 0;
    view.focus({ preventScroll: true });
  }
  function render() {
    ({ home: renderHome, setup: renderSetup, working: renderWorking, studio: renderStudio })[S.screen]();
  }

  // ---------- home ----------
  async function renderHome() {
    setCrumb('');
    view.innerHTML = `
      <section class="screen">
        <div class="hero">
          <div>
            <h1>${esc(T.heroA)} <em>${esc(T.heroB)}</em><br>${esc(T.heroC)}</h1>
            <p class="lead">${brand(T.lead)}</p>
            <ul class="trust">
              <li>${ICON.check}${esc(T.trustFree)}</li><li>${ICON.check}${esc(T.trustOffline)}</li>
              <li>${ICON.check}${esc(T.trustPrivate)}</li><li>${ICON.check}${esc(T.trustNoMark)}</li>
            </ul>
          </div>
          <div class="drop" id="drop">
            <span class="drop-icon" aria-hidden="true">${ICON.upload}</span>
            <h2>${esc(T.dropTitle)}</h2>
            <p id="dropS">${esc(T.dropSub)}</p>
            <button type="button" class="btn primary lg" id="chooseBtn" aria-describedby="dropS">${esc(T.choose)}</button>
            <ol class="how-steps">${T.steps.map((x, i) => `<li><span class="num" aria-hidden="true">${i + 1}</span>${esc(x)}</li>`).join('')}</ol>
          </div>
        </div>
        <div class="section-head"><h2>${esc(T.recent)}</h2></div>
        <div id="recent" class="recent"></div>
      </section>`;
    const drop = $('#drop');
    const pick = async () => {
      const p = await api.pickVideo();
      if (p) openVideo(p);
    };
    // The whole card takes a click; the button inside is the keyboard way in.
    drop.addEventListener('click', pick);
    drop.addEventListener('dragover', (e) => {
      e.preventDefault();
      drop.classList.add('over');
    });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('over');
      const f = e.dataTransfer.files[0];
      if (f) openVideo(api.pathForFile(f));
    });
    const list = await api.listProjects();
    const box = $('#recent');
    if (!box) return;
    if (!list.length) {
      box.previousElementSibling.classList.add('hidden');
      return;
    }
    box.innerHTML = list
      .slice(0, 12)
      .map(
        (p) => `<button class="recent-item" type="button" data-path="${esc(p.path)}" ${p.missing ? 'disabled' : ''}>
          <span class="glyph">${ICON.film}</span>
          <span class="ellipsis"><strong class="ellipsis" dir="auto">${esc(p.name)}</strong>
          <span class="num">${p.missing ? esc(T.missing) : `${fmt(p.duration)} · ${esc(T.clipsN(p.clips))}`}</span></span>
        </button>`,
      )
      .join('');
    box.querySelectorAll('.recent-item').forEach((b) => b.addEventListener('click', () => openVideo(b.dataset.path, true)));
  }

  async function openVideo(p, resume) {
    try {
      const v = await api.openVideo(p);
      S.video = v;
      if (resume && v.saved && v.saved.clips && v.saved.clips.length) {
        loadProject(v.saved);
        return go('studio');
      }
      go('setup');
    } catch (e) {
      toast(/NOT_DOWNLOADED/.test(errText(e)) ? T.notDownloaded : `${T.openFail}: ${errText(e)}`, true);
    }
  }

  // ---------- setup ----------
  function choice(name, value, title, sub, checked, extra = '') {
    return `<label class="choice"><input type="radio" name="${name}" value="${value}" ${checked ? 'checked' : ''}><span>${extra}<b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></label>`;
  }
  function shapeIcon(id) {
    const [w, h] = id.split(':').map(Number);
    const k = 22 / Math.max(w, h);
    return `<span class="shape-ico" aria-hidden="true"><i data-w="${Math.round(w * k)}" data-h="${Math.round(h * k)}"></i></span>`;
  }
  function sizeShapeIcons(root) {
    root.querySelectorAll('.shape-ico i').forEach((i) => {
      i.style.width = `${i.dataset.w}px`;
      i.style.height = `${i.dataset.h}px`;
    });
  }
  // Mirrors speechPlan in src/core/pipeline.js: English listens with the small
  // base model and writes captions with the accurate one; Arabic and auto use
  // the accurate one throughout.
  function planModels(language, smart) {
    return [...(language === 'en' ? ['whisper-base', 'whisper-turbo'] : language === 'ar' ? ['whisper-ar'] : ['whisper-turbo']), ...(smart && S.info.models.llm ? ['llm'] : [])];
  }
  // Minutes, from speeds measured on a 4-core computer, scaled by this computer's cores.
  function estimateMinutes(duration, st) {
    const k = 4 / Math.max(2, Math.min(12, S.info.cores || 4));
    const len = (S.info.lengths && S.info.lengths[st.length]) || { target: 45 };
    // Measured on 4 cores with the app's own code (eval part longapp): the fast English
    // pass 0.09x the video, accurate captions 2.1x the audio heard. Smart titles: about 90 s.
    const sec = (st.language === 'en' ? duration * 0.09 + st.count * (len.target + 2) * 2.1 : duration * 2.1) + (st.smart ? 90 : 0);
    return Math.max(1, Math.round((sec * k) / 60));
  }
  function renderSetup() {
    if (S.setup.language === 'iq') S.setup.language = 'ar';
    const v = S.video;
    const st = S.setup;
    setCrumb(v.name);
    view.innerHTML = `
      <section class="screen setup">
        <div class="card">
          <h2>${esc(T.setupTitle)}</h2>
          <p class="sub">${esc(T.setupSub)}</p>
          <fieldset class="field"><legend>${esc(T.langLabel)}</legend><div class="choices">
            ${choice('language', 'auto', T.lAuto, T.lAutoS, st.language === 'auto')}
            ${choice('language', 'ar', T.lAr, T.lArS, st.language === 'ar')}
            ${choice('language', 'en', T.lEn, T.lEnS, st.language === 'en')}
          </div></fieldset>
          <fieldset class="field"><legend>${esc(T.lengthLabel)}</legend><div class="choices">
            ${choice('length', 'short', T.lenShort, T.lenShortS, st.length === 'short')}
            ${choice('length', 'medium', T.lenMedium, T.lenMediumS, st.length === 'medium')}
            ${choice('length', 'long', T.lenLong, T.lenLongS, st.length === 'long')}
          </div></fieldset>
          <fieldset class="field"><legend>${esc(T.shapeLabel)}</legend><div class="choices">
            ${choice('shape', '9:16', T.shape916, T.shape916S, st.shape === '9:16', shapeIcon('9:16'))}
            ${choice('shape', '1:1', T.shape11, T.shape11S, st.shape === '1:1', shapeIcon('1:1'))}
            ${choice('shape', '4:5', T.shape45, T.shape45S, st.shape === '4:5', shapeIcon('4:5'))}
            ${choice('shape', '16:9', T.shape169, T.shape169S, st.shape === '16:9', shapeIcon('16:9'))}
          </div></fieldset>
          <div class="field"><span class="label" id="countLbl">${esc(T.countLabel)}</span>
            <div class="stepper" role="group" aria-labelledby="countLbl">
              <button type="button" id="cMinus" aria-label="−">−</button><output id="cOut" class="num" aria-live="polite">${st.count}</output><button type="button" id="cPlus" aria-label="+">+</button>
            </div></div>
          ${
            S.info.engines.llama && S.info.models['llm']
              ? `<div class="field"><label class="switch"><input type="checkbox" id="smart" ${st.smart ? 'checked' : ''}><span class="track"></span><span><b>${esc(T.smartLabel)}</b><small>${esc(T.smartHint)}</small></span></label></div>`
              : ''
          }
        </div>
        <div class="side-sticky">
          <div class="card video-card">
            <video id="pv" src="${esc(v.url)}" controls preload="metadata"></video>
            <div class="video-meta"><strong class="ellipsis" dir="auto">${esc(v.name)}</strong><span class="muted num">${fmt(v.info.duration)}</span></div>
          </div>
          <div class="card">
            <dl class="summary">
              <div><dt>${esc(T.sLength)}</dt><dd class="num">${fmt(v.info.duration)}</dd></div>
              <div><dt>${esc(T.sEstimate)}</dt><dd id="est"></dd></div>
            </dl>
            <p class="note hidden" id="firstTime">${ICON.spark}<span></span></p>
            <p class="note">${ICON.lock}<span>${esc(T.privacyNote)}</span></p>
            <button class="btn primary lg" id="go" type="button">${esc(T.start)}</button>
            <button class="btn quiet" id="back" type="button">${esc(T.back)}</button>
          </div>
        </div>
      </section>`;
    sizeShapeIcons(view);
    // Time and first-download size follow the language and the count.
    const summary = () => {
      $('#est').textContent = T.estimate(estimateMinutes(v.info.duration, st));
      const mb = Math.round(planModels(st.language, st.smart).filter((id) => !(S.info.models[id] || {}).ready).reduce((n, id) => n + (S.info.models[id].size || 0), 0) / 1e6);
      $('#firstTime').classList.toggle('hidden', !mb);
      $('#firstTime span').textContent = mb ? T.firstTime(mb) : '';
    };
    summary();
    view.querySelectorAll('input[type=radio]').forEach((r) => r.addEventListener('change', () => {
      st[r.name] = r.value;
      summary();
    }));
    const setCount = (n) => {
      st.count = Math.max(1, Math.min(20, n));
      $('#cOut').textContent = st.count;
      summary();
    };
    $('#cMinus').addEventListener('click', () => setCount(st.count - 1));
    $('#cPlus').addEventListener('click', () => setCount(st.count + 1));
    const smart = $('#smart');
    if (smart) smart.addEventListener('change', () => {
      st.smart = smart.checked;
      summary();
    });
    $('#back').addEventListener('click', () => go('home'));
    $('#go').addEventListener('click', startAnalyze);
    api.setSettings({ defaults: { setup: st } }).catch(() => {});
  }

  // ---------- working ----------
  const STAGES = ['download', 'listen', 'find', 'refine', 'rank'];
  const mb = (b) => Math.round(b / 1e6);
  function stageVal(t) {
    if (t.stage !== 'download') return `${Math.round((t.progress || 0) * 100)}%`;
    if (!t.total) return '';
    if (t.retry) return T.dlRetry(t.retry, t.retries);
    const sp = t.speed >= 1e5 ? ` · ${(t.speed / 1e6).toFixed(1)} MB/s` : '';
    // Kept left-to-right inside the Arabic screen, or the numbers swap places.
    return `\u2066${mb(t.received)} / ${mb(t.total)} MB${sp}\u2069`;
  }
  // Progress arrives several times a second. The screen is built once per
  // stage and only the numbers change after that: rebuilding it on every
  // update kept Windows too busy to paint (an empty window) and swapped the
  // Cancel button under the pointer.
  function renderWorking() {
    const t = S.task || {};
    const shown = STAGES.filter((s) => s !== 'rank' || S.setup.smart).filter((s) => s !== 'download' || t.needsDownload).filter((s) => s !== 'refine' || S.setup.language === 'en');
    const idx = shown.indexOf(t.stage);
    // While a model downloads the ring shows the download itself (bytes); the
    // analysis after it has its own 0-100%.
    const pct = Math.round(100 * (t.stage === 'download' ? Math.min(0.99, t.progress || 0) : overall(t, shown.filter((s) => s !== 'download'))));
    const C = 2 * Math.PI * 64;
    const key = `${S.lang}|${shown.join(',')}|${idx}`;
    const card = view.querySelector('.work-card');
    if (card && card.dataset.key === key) {
      card.querySelector('.orb').setAttribute('aria-valuenow', String(pct));
      card.querySelector('#ring').setAttribute('stroke-dashoffset', String(C * (1 - pct / 100)));
      card.querySelector('#pct').textContent = `${pct}%`;
      const row = card.querySelector('.stages li.now .val');
      if (row) row.textContent = stageVal(t);
      return;
    }
    setCrumb(S.video ? S.video.name : '');
    view.innerHTML = `
      <section class="screen working">
        <div class="work-card" data-key="${esc(key)}">
          <div class="orb" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="${esc(t.stage === 'download' ? T.stDownload : T.working)}">
            <svg viewBox="0 0 150 150"><circle class="ring-bg" cx="75" cy="75" r="64"/><circle class="ring" id="ring" cx="75" cy="75" r="64" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - pct / 100)}"/></svg>
            <span class="pct num" id="pct">${pct}%</span>
          </div>
          <div class="wave" aria-hidden="true">${'<i></i>'.repeat(9)}</div>
          <h2>${esc(T.working)}</h2>
          <p class="muted">${esc(T.workingSub)}</p>
          <ol class="stages">
            ${shown
              .map((s, i) => {
                const cls = i < idx ? 'done' : i === idx ? 'now' : '';
                const val = i === idx ? stageVal(t) : '';
                return `<li class="${cls}"><span class="dot" aria-hidden="true"></span><span>${esc(T['st' + s[0].toUpperCase() + s.slice(1)])}</span><span class="val num">${esc(val)}</span></li>`;
              })
              .join('')}
          </ol>
          <button class="btn" id="cancel" type="button">${esc(T.cancel)}</button>
        </div>
      </section>`;
    $('#cancel').addEventListener('click', () => api.cancel());
  }
  const WEIGHT = { listen: 0.6, find: 0.03, rank: 0.12, refine: 0.2 };
  function overall(t, shown) {
    if (!t.stage) return 0;
    if (t.stage === 'done') return 1;
    const total = shown.reduce((n, s) => n + WEIGHT[s], 0);
    let done = 0;
    for (const s of shown) {
      if (s === t.stage) return Math.min(0.99, (done + WEIGHT[s] * (t.progress || 0)) / total);
      done += WEIGHT[s];
    }
    return 0;
  }

  async function startAnalyze() {
    const st = S.setup;
    S.task = { stage: 'listen', progress: 0, needsDownload: planModels(st.language, st.smart).some((id) => !(S.info.models[id] || {}).ready) };
    go('working');
    const off = api.onTask((u) => {
      if (u.stage === 'download') S.task.needsDownload = true;
      S.task = { ...S.task, ...u };
      if (S.screen === 'working') renderWorking();
    });
    try {
      const p = await api.analyze({ path: S.video.path, language: st.language, length: st.length, count: st.count, smart: st.smart, llmModel: st.smart ? 'llm' : undefined });
      S.info = await api.info();
      if (p.empty || !p.clips.length) {
        toast(T.noSpeech, true);
        return go('setup');
      }
      loadProject(p);
      say(T.clipsN(p.clips.length));
      go('studio');
    } catch (e) {
      const m = errText(e);
      if (/Cancelled/.test(m)) toast(T.cancelled);
      else if (/DOWNLOAD_STOPPED/.test(m)) toast(T.dlStopped, true);
      else if (/DISK_FULL/.test(m)) toast(T.dlDiskFull, true);
      else if (/CANT_WRITE/.test(m)) toast(T.dlCantWrite, true);
      else if (/MODEL_LOCKED/.test(m)) toast(T.dlLocked, true);
      else if (/speech engine is missing/i.test(m)) toast(T.noEngine, true);
      else if (/can't be read by the speech engine/.test(m)) toast(T.pathUnreadable, true);
      else if (/NOT_DOWNLOADED/.test(m)) toast(T.notDownloaded, true);
      else if (/Speech engine failed/.test(m)) toast(T.engineFailed, true);
      else toast(`${T.failed}: ${m}`, true);
      go('setup');
    } finally {
      off();
      S.task = null;
    }
  }

  // ---------- studio ----------
  function loadProject(p) {
    S.project = p;
    S.project.clips = (p.clips || []).map((c) => ({ framing: 'blur', focusX: 0.5, focusY: 0.5, ...c }));
    if (p.style) S.style = { ...S.style, ...p.style };
    S.current = 0;
    S.picked = new Set(S.project.clips.map((c) => c.id));
  }
  let saveTimer = null;
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => api.saveProject({ id: S.project.id, clips: S.project.clips, words: S.project.words, style: S.style }).catch(() => {}), 500);
  }
  const clip = () => S.project.clips[S.current];
  const wordsIn = (c) => S.project.words.filter((w) => w.e > c.start + 0.02 && w.s < c.end - 0.02);
  // A word the speech model was not sure of, that nobody has checked yet.
  // Line measured on held-out speech (eval parts confidence and confidence2):
  // below 0.8 marks 50-73% of the wrong words on 6 of 7 test sets, English and
  // Arabic (29% on Iraqi read speech), while marking 11-38% of all words; 0.5
  // caught only 6-42%. In English a second model's disagreement added little.
  const UNSURE = 0.8;
  const isUnsure = (w) => w.p !== undefined && w.p < UNSURE && !w.ok;

  function renderStudio() {
    setCrumb(S.video.name);
    const clips = S.project.clips;
    view.innerHTML = `
      <section class="screen studio">
        <div class="list-col">
          <div class="list-head"><h2>${esc(T.clips)}</h2><span class="count num">${clips.length}</span></div>
          <ul class="clips" id="clips"></ul>
          <div class="more-row"><button class="btn quiet" id="more" type="button">${ICON.spark}${esc(T.findMore)}</button></div>
        </div>
        <div id="editor"></div>
      </section>`;
    renderClipList();
    renderEditor();
    renderDock();
    $('#more').addEventListener('click', findMore);
  }

  function renderClipList() {
    const ul = $('#clips');
    ul.innerHTML = S.project.clips
      .map((c, i) => {
        const reasons = (c.reasons || []).slice(0, 3).map((r) => `<span class="tag">${esc(T.reasons[r] || r)}</span>`).join('');
        return `<li class="clip ${i === S.current ? 'active' : ''}" data-i="${i}" tabindex="0" aria-current="${i === S.current}" title="${esc(excerpt(c))}">
          <div class="thumb"><img alt="" data-thumb="${i}"><span class="dur num">${fmt(c.end - c.start)}</span></div>
          <div><h3 dir="auto">${esc(c.title)}</h3>
            <span class="score ${c.score >= 80 ? 'hi' : ''}"><span class="meter" aria-hidden="true"><i data-w="${c.score}"></i></span><span class="num">${esc(T.score)} ${c.score}</span></span>
            <div class="tags">${reasons}</div></div>
          <label class="pick"><input type="checkbox" data-pick="${c.id}" ${S.picked.has(c.id) ? 'checked' : ''} aria-label="${esc(c.title)}"></label>
        </li>`;
      })
      .join('');
    ul.querySelectorAll('.meter i').forEach((i) => (i.style.width = `${i.dataset.w}%`));
    ul.querySelectorAll('.clip').forEach((li) => {
      const sel = () => {
        S.current = Number(li.dataset.i);
        renderClipList();
        renderEditor();
      };
      li.addEventListener('click', (e) => {
        if (!e.target.closest('.pick')) sel();
      });
      li.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') sel();
      });
    });
    ul.querySelectorAll('[data-pick]').forEach((cb) =>
      cb.addEventListener('change', () => {
        if (cb.checked) S.picked.add(cb.dataset.pick);
        else S.picked.delete(cb.dataset.pick);
        renderDock();
      }),
    );
    loadThumbs();
  }

  // Poster frames from the source video, drawn on a canvas (no extra files).
  const thumbCache = new Map();
  async function loadThumbs() {
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.src = S.video.url;
    for (let i = 0; i < S.project.clips.length; i++) {
      const c = S.project.clips[i];
      const key = `${S.project.id}:${c.start}`;
      let url = thumbCache.get(key);
      if (!url) {
        try {
          url = await grab(v, Math.min(c.end - 0.1, c.start + 1.2));
          thumbCache.set(key, url);
        } catch {
          continue;
        }
      }
      const img = document.querySelector(`[data-thumb="${i}"]`);
      if (img) img.src = url;
    }
    v.removeAttribute('src');
    v.load();
  }
  function grab(v, t) {
    return new Promise((resolve, reject) => {
      const done = () => {
        v.removeEventListener('seeked', done);
        try {
          const cv = document.createElement('canvas');
          const h = 320;
          const w = Math.round((h * 9) / 16);
          cv.width = w;
          cv.height = h;
          const ctx = cv.getContext('2d');
          const vw = v.videoWidth || 16;
          const vh = v.videoHeight || 9;
          const sc = Math.max(w / vw, h / vh);
          ctx.drawImage(v, (w - vw * sc) / 2, (h - vh * sc) / 2, vw * sc, vh * sc);
          resolve(cv.toDataURL('image/jpeg', 0.75));
        } catch (e) {
          reject(e);
        }
      };
      v.addEventListener('seeked', done);
      v.addEventListener('error', reject, { once: true });
      const seek = () => (v.currentTime = t);
      if (v.readyState >= 1) seek();
      else v.addEventListener('loadedmetadata', seek, { once: true });
    });
  }

  // ---- editor ----
  let player = null;
  function stopPlayer() {
    if (player) {
      player.stop();
      player = null;
    }
  }
  function renderEditor() {
    stopPlayer();
    const c = clip();
    const box = $('#editor');
    if (!c) {
      box.innerHTML = '';
      return;
    }
    const [aw, ah] = (S.setup.shape || '9:16').split(':');
    const st = S.style;
    const styleChip = (id) => `<label class="style-chip"><input type="radio" name="cstyle" value="${id}" ${st.style === id ? 'checked' : ''}><span data-font="${id}"><i class="smp" data-style="${id}" aria-hidden="true">${esc(T.capSample)}</i></span><b class="lbl">${esc(T['style' + id[0].toUpperCase() + id.slice(1)])}</b></label>`;
    box.innerHTML = `
      <div class="editor">
        <div class="stage">
          <div class="phone" id="phone" data-framing="${c.framing}">
            <video class="bgv" id="bgv" muted preload="auto" aria-hidden="true"></video>
            <video class="fgv" id="fgv" preload="auto"></video>
            <div class="cap-layer" id="capLayer" data-pos="${st.position}"><span class="cap" id="cap" data-style="${st.style}" dir="auto"></span></div>
          </div>
          <div class="player-bar">
            <button type="button" id="pp" aria-label="${esc(T.play)}">${ICON.play}</button>
            <input type="range" class="range" id="seek" min="0" max="1000" value="0" aria-label="${esc(T.trim)}">
            <span class="t num" id="tt" dir="ltr">0:00 / ${fmt(c.end - c.start)}</span>
          </div>
        </div>
        <div class="panel">
          <div class="panel-tabs" role="tablist">${['edit', 'captions', 'format'].map((k) => `<button type="button" role="tab" id="tab-${k}" data-tab="${k}" aria-controls="pane-${k}" aria-selected="${S.tab === k}" tabindex="${S.tab === k ? 0 : -1}">${esc(T['tab' + k[0].toUpperCase() + k.slice(1)])}</button>`).join('')}</div>
          <div class="pane" id="pane-edit" role="tabpanel" aria-labelledby="tab-edit" ${S.tab === 'edit' ? '' : 'hidden'}>
          <div class="card">
            <label class="txt" for="ttl">${esc(T.title)}</label>
            <textarea id="ttl" dir="auto" rows="2" maxlength="120">${esc(c.title)}</textarea>
          </div>
          <div class="card trim">
            <span class="txt">${esc(T.trim)}</span>
            <span class="len num" id="rng">${fmt(c.end - c.start)}</span>
            <div class="trim-step"><span>${esc(T.trimStart)}</span><span class="stepper"><button type="button" data-trim="s-" aria-label="${esc(T.startEarlier)}" title="${esc(T.startEarlier)}">−</button><output class="num" dir="ltr">${fmt(c.start)}</output><button type="button" data-trim="s+" aria-label="${esc(T.startLater)}" title="${esc(T.startLater)}">+</button></span></div>
            <div class="trim-step"><span>${esc(T.trimEnd)}</span><span class="stepper"><button type="button" data-trim="e-" aria-label="${esc(T.endEarlier)}" title="${esc(T.endEarlier)}">−</button><output class="num" dir="ltr">${fmt(c.end)}</output><button type="button" data-trim="e+" aria-label="${esc(T.endLater)}" title="${esc(T.endLater)}">+</button></span></div>
            <p class="muted small">${esc(T.snapHint)}</p>
          </div>
          <div class="card">
            <span class="txt">${esc(T.words)}</span>
            <div class="review" id="review"></div><span class="sr-only" id="reviewLive" aria-live="polite"></span><div class="review" id="sameFix"></div>
            <div class="words" id="words" dir="auto"></div>
          </div>
          </div>
          <div class="pane" id="pane-captions" role="tabpanel" aria-labelledby="tab-captions" ${S.tab === 'captions' ? '' : 'hidden'}>
          <div class="card">
            <label class="switch"><input type="checkbox" id="capOn" ${st.on ? 'checked' : ''}><span class="track"></span><span><b>${esc(T.captions)}</b></span></label>
            <div id="capOpts" class="${st.on ? '' : 'hidden'}">
              <p class="txt">${esc(T.style)}</p>
              <div class="styles">${['pulse', 'punch', 'karaoke', 'glass', 'clean'].map(styleChip).join('')}</div>
              <p class="txt">${esc(T.color)}</p>
              <div class="swatches">${ACCENTS.map((a) => `<label class="swatch"><input type="radio" name="accent" value="${a}" ${st.accent === a ? 'checked' : ''} aria-label="${a}"><span data-c="${a}"></span></label>`).join('')}</div>
              <p class="txt">${esc(T.position)}</p>
              <div class="seg">${['low', 'middle', 'high'].map((p) => `<label><input type="radio" name="cpos" value="${p}" ${st.position === p ? 'checked' : ''}><span>${esc(T['pos' + p[0].toUpperCase() + p.slice(1)])}</span></label>`).join('')}</div>
              <p class="txt"><label for="csize">${esc(T.size)}</label></p>
              <input class="range" type="range" id="csize" min="0.7" max="1.4" step="0.05" value="${st.size}">
            </div>
          </div>
          </div>
          <div class="pane" id="pane-format" role="tabpanel" aria-labelledby="tab-format" ${S.tab === 'format' ? '' : 'hidden'}>
          <div class="card">
            <span class="txt">${esc(T.framing)}</span>
            <div class="seg">${['blur', 'crop', 'fit'].map((f) => `<label><input type="radio" name="framing" value="${f}" ${c.framing === f ? 'checked' : ''}><span>${esc(T['f' + f[0].toUpperCase() + f.slice(1)])}</span></label>`).join('')}</div>
            <div id="focusBox" class="${c.framing === 'crop' ? '' : 'hidden'}">
              <p class="txt"><label for="fx">${esc(T.focus)}</label></p>
              <input class="range" type="range" id="fx" min="0" max="1" step="0.01" value="${c.focusX}" dir="ltr">
            </div>
          </div>
          <div class="card">
            <button class="btn" type="button" id="truePv">${ICON.eye}${esc(T.realPreview)}</button>
            <p class="muted small">${esc(T.realPreviewHint)}</p>
            <img id="truePvImg" alt="" class="hidden">
          </div>
          </div>
        </div>
      </div>`;
    const phone = $('#phone');
    phone.style.setProperty('--ar', `${aw} / ${ah}`);
    phone.style.setProperty('--ratio', String(Number(aw) / Number(ah)));
    phone.style.setProperty('--fx', `${c.focusX * 100}%`);
    box.querySelectorAll('.swatch span').forEach((s) => (s.style.background = s.dataset.c));
    box.querySelectorAll('.style-chip .smp').forEach((s) => {
      s.style.fontFamily = `'${STYLE_FONT[s.dataset.style]}'`;
      s.style.color = STYLE_ACCENT[s.dataset.style];
    });
    applyCapStyle();
    renderWords();
    player = makePlayer();
    const tabs = [...box.querySelectorAll('[role=tab]')];
    const pick = (b, focus) => {
      S.tab = b.dataset.tab;
      tabs.forEach((x) => {
        const on = x === b;
        x.setAttribute('aria-selected', String(on));
        x.tabIndex = on ? 0 : -1;
        $(`#pane-${x.dataset.tab}`).hidden = !on;
      });
      if (focus) b.focus();
    };
    tabs.forEach((b, i) => {
      b.addEventListener('click', () => pick(b));
      b.addEventListener('keydown', (e) => {
        const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
        if (!d) return;
        e.preventDefault();
        const step = document.documentElement.dir === 'rtl' ? -d : d;
        pick(tabs[(i + step + tabs.length) % tabs.length], true);
      });
    });
    box.querySelectorAll('.range').forEach(fillRange);

    $('#ttl').addEventListener('input', (e) => {
      c.title = e.target.value;
      const h = document.querySelector(`.clip[data-i="${S.current}"] h3`);
      if (h) h.textContent = c.title;
      persist();
    });
    box.querySelectorAll('[data-trim]').forEach((b) => b.addEventListener('click', () => nudge(b.dataset.trim)));
    $('#capOn').addEventListener('change', (e) => {
      st.on = e.target.checked;
      $('#capOpts').classList.toggle('hidden', !st.on);
      $('#capLayer').classList.toggle('hidden', !st.on);
      persist();
    });
    box.querySelectorAll('input[name=cstyle]').forEach((r) =>
      r.addEventListener('change', () => {
        st.style = r.value;
        st.accent = STYLE_ACCENT[r.value];
        box.querySelectorAll('input[name=accent]').forEach((a) => (a.checked = a.value === st.accent));
        applyCapStyle();
        persist();
      }),
    );
    box.querySelectorAll('input[name=accent]').forEach((r) =>
      r.addEventListener('change', () => {
        st.accent = r.value;
        applyCapStyle();
        persist();
      }),
    );
    box.querySelectorAll('input[name=cpos]').forEach((r) =>
      r.addEventListener('change', () => {
        st.position = r.value;
        $('#capLayer').dataset.pos = r.value;
        persist();
      }),
    );
    $('#csize').addEventListener('input', (e) => {
      st.size = Number(e.target.value);
      applyCapStyle();
      persist();
    });
    box.querySelectorAll('input[name=framing]').forEach((r) =>
      r.addEventListener('change', () => {
        c.framing = r.value;
        phone.dataset.framing = r.value;
        $('#focusBox').classList.toggle('hidden', r.value !== 'crop');
        persist();
      }),
    );
    $('#fx').addEventListener('input', (e) => {
      c.focusX = Number(e.target.value);
      phone.style.setProperty('--fx', `${c.focusX * 100}%`);
      persist();
    });
    $('#truePv').addEventListener('click', truePreview);
  }

  function applyCapStyle() {
    const cap = $('#cap');
    const phone = $('#phone');
    if (!cap || !phone) return;
    const st = S.style;
    cap.dataset.style = st.style;
    cap.style.fontFamily = `'${STYLE_FONT[st.style]}', sans-serif`;
    cap.style.setProperty('--cap-accent', st.accent);
    // Same size rule as the export: 8.5% of the short side on vertical video.
    const short = Math.min(phone.clientWidth, phone.clientHeight) || 300;
    const vertical = phone.clientHeight > phone.clientWidth;
    const k = { punch: 1.35, glass: 0.9, clean: 0.82 }[st.style] || 1;
    cap.style.fontSize = `${short * (vertical ? 0.085 : 0.065) * k * st.size}px`;
    $('#capLayer').classList.toggle('hidden', !st.on);
  }

  function capPages(words) {
    const maxWords = { punch: 1, clean: 7, glass: 5 }[S.style.style] || 4;
    const pages = [];
    let cur = [];
    for (const w of words) {
      if (cur.length && (cur.length >= maxWords || w.s - cur[cur.length - 1].e >= 0.55)) {
        pages.push(cur);
        cur = [];
      }
      cur.push(w);
      if (/[.!?؟…,،]$/.test(w.w)) {
        pages.push(cur);
        cur = [];
      }
    }
    if (cur.length) pages.push(cur);
    return pages;
  }

  function drawCaption(t) {
    const cap = $('#cap');
    if (!cap) return;
    const c = clip();
    const ws = wordsIn(c);
    const pages = capPages(ws);
    const page = pages.find((p, i) => t >= p[0].s && t < (pages[i + 1] ? pages[i + 1][0].s : p[p.length - 1].e + 0.3));
    if (!page) {
      cap.innerHTML = '';
      cap.classList.add('hidden');
      return;
    }
    cap.classList.remove('hidden');
    cap.innerHTML = page
      .map((w) => {
        const cls = t >= w.s && t < w.e + 0.05 ? 'on' : t >= w.e ? 'past' : '';
        return `<span class="w ${cls}">${esc(w.w)}</span>`;
      })
      .join(' ');
    document.querySelectorAll('#words button').forEach((b) => b.classList.toggle('on', t >= Number(b.dataset.s) && t < Number(b.dataset.e) + 0.05));
  }

  function makePlayer() {
    const c = clip();
    const fg = $('#fgv');
    const bg = $('#bgv');
    fg.src = S.video.url;
    bg.src = S.video.url;
    let raf = 0;
    const pp = $('#pp');
    const seek = $('#seek');
    const setTime = (t) => {
      fg.currentTime = t;
      bg.currentTime = t;
    };
    const tick = () => {
      const t = fg.currentTime;
      if (t >= c.end) {
        fg.pause();
        bg.pause();
        setTime(c.start);
      }
      if (Math.abs(bg.currentTime - t) > 0.25) bg.currentTime = t;
      drawCaption(t);
      seek.value = String(Math.round((1000 * (t - c.start)) / Math.max(0.1, c.end - c.start)));
      fillRange(seek);
      $('#tt').textContent = `${fmt(t - c.start)} / ${fmt(c.end - c.start)}`;
      raf = requestAnimationFrame(tick);
    };
    fg.addEventListener('loadedmetadata', () => setTime(c.start), { once: true });
    const sync = () => {
      pp.innerHTML = fg.paused ? ICON.play : ICON.pause;
      pp.setAttribute('aria-label', fg.paused ? T.play : T.pause);
    };
    fg.addEventListener('play', () => {
      bg.play().catch(() => {});
      sync();
    });
    fg.addEventListener('pause', () => {
      bg.pause();
      sync();
    });
    // until: where playFrom stops. Any other pause, seek or play clears it.
    let until = null;
    pp.addEventListener('click', () => {
      until = null;
      if (fg.paused) fg.play();
      else fg.pause();
    });
    seek.addEventListener('input', () => {
      until = null;
      setTime(c.start + ((c.end - c.start) * Number(seek.value)) / 1000);
    });
    fg.addEventListener('pause', () => {
      until = null;
    });
    raf = requestAnimationFrame(tick);
    window.addEventListener('resize', applyCapStyle);
    fg.addEventListener('timeupdate', () => {
      if (until !== null && fg.currentTime >= until) {
        until = null;
        fg.pause();
      }
    });
    return {
      seekTo(t) {
        until = null;
        setTime(t);
      },
      // Plays from t and stops at end (used to hear a word while checking it).
      playFrom(t, end) {
        setTime(t);
        until = end || null;
        fg.play().catch(() => {});
      },
      stop() {
        cancelAnimationFrame(raf);
        fg.pause();
        bg.pause();
        fg.removeAttribute('src');
        bg.removeAttribute('src');
        fg.load();
        bg.load();
        window.removeEventListener('resize', applyCapStyle);
      },
    };
  }

  function renderWords() {
    const box = $('#words');
    const ws = wordsIn(clip());
    box.innerHTML = ws
      .map((w) => {
        const unsure = isUnsure(w);
        return `<button type="button" data-k="${S.project.words.indexOf(w)}" data-s="${w.s}" data-e="${w.e}"${unsure ? ` class="unsure" aria-label="${esc(w.w)} (${esc(T.unsureWord)})"` : ''}>${esc(w.w)}</button>`;
      })
      .join(' ');
    box.querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => player && player.seekTo(Number(b.dataset.s)));
      b.addEventListener('dblclick', () => editWord(b));
      b.addEventListener('keydown', (e) => {
        if (e.key === 'F2' || (e.key === 'Enter' && e.shiftKey)) editWord(b);
      });
      b.title = T.editWord;
    });
    renderReview();
  }
  // After a fix, the same misheard word elsewhere in the video can be fixed in one press.
  let sameFix = null;
  function renderSameFix() {
    const el = $('#sameFix');
    if (!el) return;
    const ks = sameFix ? sameFix.ks.filter((j) => S.project.words[j] && S.project.words[j].w === sameFix.from && !S.project.words[j].ok) : [];
    if (!ks.length) {
      el.innerHTML = '';
      return;
    }
    el.innerHTML = `<span><small>${esc(T.sameFixHint(ks.length, sameFix.from, sameFix.to))}</small></span><button class="btn small" type="button" id="fixSame">${esc(T.sameFix)}</button>`;
    const btn = $('#fixSame');
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      if (openEdit) openEdit('blur');
      for (const j of ks) S.project.words[j] = { ...S.project.words[j], w: sameFix.to, ok: true };
      sameFix = null;
      persist();
      renderWords();
    });
  }
  function renderReview() {
    renderSameFix();
    const el = $('#review');
    if (!el) return;
    const n = wordsIn(clip()).filter(isUnsure).length;
    const has = S.project.words.some((w) => w.p !== undefined);
    if (!has) {
      el.innerHTML = '';
      return;
    }
    // Only the count is announced, and only when it changes.
    const live = $('#reviewLive');
    const said = n ? T.toCheck(n) : T.allChecked;
    if (live && live.textContent !== said) live.textContent = said;
    el.innerHTML = n
      ? `<span><b>${esc(T.toCheck(n))}</b><small>${esc(T.reviewHint)}</small></span><button class="btn small" type="button" id="nextUnsure">${esc(T.checkNext)}</button>`
      : `<span class="ok">${esc(T.allChecked)}</span>`;
    const btn = $('#nextUnsure');
    if (btn) {
      // Keeps the word being typed focused, so the click is not lost to a re-render.
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', () => reviewNext());
    }
    renderDock();
  }
  // Opens the next doubtful word for fixing, plays the video from just before it,
  // and after Enter goes on to the one after. reviewAt is the last word looked
  // at, so Escape (not sure either) moves on instead of reopening the same word.
  let reviewAt = -1;
  let openEdit = null;
  function reviewNext() {
    if (openEdit) openEdit('blur');
    const list = wordsIn(clip()).filter(isUnsure);
    const next = list.find((w) => S.project.words.indexOf(w) > reviewAt) || list[0];
    if (!next) return renderReview();
    const b = $(`#words button[data-k="${S.project.words.indexOf(next)}"]`);
    if (!b) return;
    b.scrollIntoView({ block: 'nearest' });
    if (player) player.playFrom(Math.max(clip().start, next.s - 0.6), next.e + 0.4);
    editWord(b, { review: true });
  }
  function editWord(b, { review = false } = {}) {
    if (openEdit) {
      const key = b.dataset.k;
      openEdit('blur');
      b = $(`#words button[data-k="${key}"]`) || b;
    }
    const k = Number(b.dataset.k);
    const w = S.project.words[k];
    const inp = document.createElement('input');
    inp.value = w.w;
    inp.setAttribute('aria-label', review ? `${T.editWord} (${T.unsureWord})` : T.editWord);
    inp.dir = 'auto';
    b.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    // how: 'enter' saves and counts the word as checked even if unchanged;
    // 'blur' saves only a change; 'cancel' keeps the word as it was.
    const commit = (how) => {
      if (done) return;
      const v = inp.value.trim().replace(/\s+/g, ' ');
      if (how === 'enter' && !v) return; // nothing typed: keep the box open
      done = true;
      openEdit = null;
      if ((how === 'enter' && v) || (how === 'blur' && v && v !== w.w)) {
        S.project.words[k] = { ...w, w: v, ok: true };
        if (v !== w.w) {
          const ks = [];
          S.project.words.forEach((x, j) => {
            if (j !== k && x.w === w.w && !x.ok) ks.push(j);
          });
          sameFix = ks.length ? { from: w.w, to: v, ks } : null;
        }
        persist();
      }
      if (review) reviewAt = k;
      renderWords();
      if (how === 'enter' && review && wordsIn(clip()).some(isUnsure)) reviewNext();
      else if (how !== 'blur') {
        const again = $(`#words button[data-k="${k}"]`);
        if (again) again.focus();
      }
    };
    openEdit = commit;
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commit('enter');
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        commit('cancel');
      }
    });
    inp.addEventListener('blur', () => commit('blur'));
  }

  // Moves an edge by one sentence, so a word is never cut in half.
  function nudge(which) {
    const c = clip();
    const ends = [];
    const starts = [];
    const W = S.project.words;
    for (let i = 0; i < W.length; i++) {
      const prev = W[i - 1];
      if (!prev || /[.!?؟…]$/.test(prev.w) || W[i].s - prev.e > 1.2) starts.push(W[i].s);
      if (!W[i + 1] || /[.!?؟…]$/.test(W[i].w) || W[i + 1].s - W[i].e > 1.2) ends.push(W[i].e);
    }
    const eps = 0.05;
    if (which === 's-') c.start = Math.max(...starts.filter((s) => s < c.start - eps), 0);
    if (which === 's+') c.start = Math.min(...starts.filter((s) => s > c.start + eps && s < c.end - 3), c.start);
    if (which === 'e-') c.end = Math.max(...ends.filter((e) => e < c.end - eps && e > c.start + 3), c.start + 3);
    if (which === 'e+') c.end = Math.min(...ends.filter((e) => e > c.end + eps), S.video.info.duration);
    if (!Number.isFinite(c.start)) c.start = 0;
    const ws = wordsIn(c);
    c.text = ws.map((w) => w.w).join(' ');
    persist();
    renderClipList();
    renderEditor();
  }

  async function truePreview() {
    const img = $('#truePvImg');
    const btn = $('#truePv');
    btn.disabled = true;
    try {
      const c = clip();
      const fg = $('#fgv');
      const url = await api.preview({ project: S.project.id, clip: c, shape: S.setup.shape, captions: S.style.on ? S.style : null, time: fg ? fg.currentTime : c.start });
      if (url) {
        img.src = url;
        img.classList.remove('hidden');
      }
    } catch (e) {
      toast(errText(e), true);
    } finally {
      btn.disabled = false;
    }
  }

  async function findMore() {
    const btn = $('#more');
    btn.disabled = true;
    try {
      const add = await api.moreClips({ id: S.project.id, length: S.setup.length, count: 3, exclude: S.project.clips.map((c) => ({ start: c.start, end: c.end })) });
      if (!add.length) return toast(T.noMore);
      const n = S.project.clips.length;
      add.forEach((c, i) => {
        c.id = `m${Date.now().toString(36)}${i}`;
        S.project.clips.push({ framing: 'blur', focusX: 0.5, focusY: 0.5, ...c });
        S.picked.add(c.id);
      });
      S.current = n;
      persist();
      renderStudio();
    } finally {
      if ($('#more')) $('#more').disabled = false;
    }
  }

  // ---- dock + export ----
  function renderDock() {
    let dock = $('#dock');
    if (S.screen !== 'studio') {
      if (dock) dock.remove();
      return;
    }
    if (!dock) {
      dock = document.createElement('div');
      dock.id = 'dock';
      dock.className = 'dock';
      $('#barAction').appendChild(dock);
    }
    const n = S.picked.size;
    const left = S.project ? S.project.clips.filter((c) => S.picked.has(c.id)).reduce((m, c) => m + wordsIn(c).filter(isUnsure).length, 0) : 0;
    dock.innerHTML = `<span class="what">${esc(T.selected(n))}<small>${esc(left ? T.unchecked(left) : T.exportHint)}</small></span><button class="btn primary" type="button" id="exportBtn" ${n ? '' : 'disabled'}>${ICON.export}${esc(T.export)}</button>`;
    $('#exportBtn').addEventListener('click', exportPicked);
  }

  async function exportPicked() {
    stopPlayer();
    const clips = S.project.clips.filter((c) => S.picked.has(c.id));
    const settings = S.info.settings || {};
    const outDir = settings.outDir || S.info.defaultOutDir;
    layer.innerHTML = `<div class="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="exT">
      <h2 id="exT">${esc(T.exporting)}</h2>
      <p class="muted small">${esc(T.outFolder)}: <bdi class="num" dir="ltr">${esc(outDir)}</bdi></p>
      <div class="rows" id="exRows">${clips
        .map((c) => `<div class="row-item" data-clip="${esc(c.id)}"><div class="grow"><b class="ellipsis" dir="auto">${esc(c.title)}</b><small class="state"></small><div class="bar-line"><i></i></div></div></div>`)
        .join('')}</div>
      <div class="actions"><button class="btn" id="exCancel" type="button">${esc(T.cancel)}</button></div>
    </div></div>`;
    $('#exCancel').addEventListener('click', () => api.cancel());
    const off = api.onExport((u) => {
      const row = layer.querySelector(`[data-clip="${CSS.escape(String(u.clipId))}"]`);
      if (!row) return;
      if (u.kind === 'video') row.querySelector('.bar-line i').style.width = `${Math.round((u.status === 'done' ? 1 : u.progress || 0) * 100)}%`;
      if (u.status === 'failed') row.querySelector('.state').textContent = `${T.failed}: ${u.error || ''}`;
    });
    try {
      const r = await api.exportClips({ project: S.project.id, clips, words: S.project.words, shape: S.setup.shape, captions: S.style.on ? S.style : { on: false }, outDir });
      // Cancel and an export where every clip failed are not "your clips are ready".
      const head = r.state === 'cancelled' ? T.exportCancelled(r.made) : r.state === 'failed' ? T.failed : `${T.exported} (${r.made})`;
      const sheet = layer.querySelector('.sheet');
      sheet.querySelector('h2').textContent = r.state === 'done' ? T.exported : head;
      sheet.querySelector('.actions').innerHTML = `<button class="btn" id="exClose" type="button">${esc(T.close)}</button>${r.made ? `<button class="btn primary" id="exOpen" type="button">${esc(T.openFolder)}</button>` : ''}`;
      $('#exClose').addEventListener('click', closeLayer);
      if (r.made) $('#exOpen').addEventListener('click', () => api.openFolder(r.outDir));
      say(head);
      (r.made ? $('#exOpen') : $('#exClose')).focus();
    } catch (e) {
      const m = errText(e);
      closeLayer();
      toast(/Cancelled/.test(m) ? T.cancelled : /NOT_DOWNLOADED/.test(m) ? T.notDownloaded : `${T.failed}: ${m}`, !/Cancelled/.test(m));
    } finally {
      off();
    }
  }
  function closeLayer() {
    layer.innerHTML = '';
    if (S.screen === 'studio') renderEditor();
  }

  // ---------- settings ----------
  async function openSettings() {
    S.info = await api.info();
    const s = S.info.settings || {};
    const theme = s.theme || 'system';
    const m = S.info.models;
    const modelRow = (id, label) =>
      m[id]
        ? `<div class="row-item"><div class="grow"><b>${esc(label)}</b><small>${m[id].ready ? esc(T.mReady) : esc(T.mMissing)} · <span class="num" dir="ltr">${m[id].size >= 1e9 ? `${(m[id].size / 1e9).toFixed(1)} GB` : `${Math.round(m[id].size / 1e6)} MB`}</span></small><div class="bar-line hidden" data-bar="${id}"><i></i></div></div>
          ${m[id].ready ? `<button class="btn danger" type="button" data-del="${id}">${esc(T.delete)}</button>` : `<button class="btn" type="button" data-get="${id}">${esc(T.download)}</button>`}</div>`
        : '';
    layer.innerHTML = `<div class="scrim" id="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="setT">
      <h2 id="setT">${esc(T.settings)}</h2>
      <p class="txt">${esc(T.theme)}</p>
      <div class="seg">${['system', 'light', 'dark'].map((t) => `<label><input type="radio" name="theme" value="${t}" ${theme === t ? 'checked' : ''}><span>${esc(T['t' + t[0].toUpperCase() + t.slice(1)])}</span></label>`).join('')}</div>
      <p class="txt">${esc(T.outFolder)}</p>
      <div class="row-item"><span class="grow ellipsis num" id="outDir" dir="ltr">${esc(s.outDir || S.info.defaultOutDir)}</span><button class="btn" type="button" id="chOut">${esc(T.changeFolder)}</button></div>
      <p class="txt">${esc(T.models)}</p>
      <div class="rows">${modelRow('whisper-ar', T.mWhisperAr)}${modelRow('whisper-turbo', T.mWhisperTurbo)}${modelRow('whisper-base', T.mWhisperBase)}${modelRow('llm', T.mLlm)}</div>
      <p class="muted small">${brand(T.about)} <bdi dir="ltr">v${esc(S.info.version)}</bdi></p>
      <div class="actions"><button class="btn primary" type="button" id="setClose">${esc(T.close)}</button></div>
    </div></div>`;
    layer.querySelectorAll('input[name=theme]').forEach((r) =>
      r.addEventListener('change', async () => {
        await api.setSettings({ theme: r.value });
        applyTheme(r.value);
      }),
    );
    $('#chOut').addEventListener('click', async () => {
      const p = await api.pickOutDir(s.outDir);
      if (p) {
        await api.setSettings({ outDir: p });
        $('#outDir').textContent = p;
        S.info = await api.info();
      }
    });
    layer.querySelectorAll('[data-del]').forEach((b) =>
      b.addEventListener('click', async () => {
        await api.removeModel(b.dataset.del);
        openSettings();
      }),
    );
    layer.querySelectorAll('[data-get]').forEach((b) =>
      b.addEventListener('click', async () => {
        const id = b.dataset.get;
        b.disabled = true;
        const bar = layer.querySelector(`[data-bar="${id}"]`);
        bar.classList.remove('hidden');
        const off = api.onTask((u) => {
          if (u.stage === 'download' && u.model === id) bar.firstElementChild.style.width = `${Math.round(u.progress * 100)}%`;
        });
        try {
          await api.downloadModel(id);
          openSettings();
        } catch (e) {
          const m = errText(e);
          toast(/DOWNLOAD_STOPPED/.test(m) ? T.dlStopped : /DISK_FULL/.test(m) ? T.dlDiskFull : /CANT_WRITE/.test(m) ? T.dlCantWrite : /MODEL_LOCKED/.test(m) ? T.dlLocked : `${T.failed}: ${m}`, true);
          b.disabled = false;
        } finally {
          off();
        }
      }),
    );
    const close = () => (layer.innerHTML = '');
    $('#setClose').addEventListener('click', close);
    $('#scrim').addEventListener('click', (e) => e.target.id === 'scrim' && close());
    $('#setClose').focus();
  }

  // Liquid highlight: a soft light follows the pointer across buttons and
  // the drop zone. Off in the light look (no GPU).
  document.addEventListener('pointermove', (e) => {
    if (document.documentElement.classList.contains('lite')) return;
    const el = e.target.closest && e.target.closest('.btn, .pill-btn, .icon-btn, .drop');
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${Math.round(e.clientX - r.left)}px`);
    el.style.setProperty('--my', `${Math.round(e.clientY - r.top)}px`);
  }, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && layer.firstChild && !layer.querySelector('#exCancel')) layer.innerHTML = '';
    if (e.key === ' ' && S.screen === 'studio' && !/INPUT|TEXTAREA|BUTTON/.test(document.activeElement.tagName)) {
      e.preventDefault();
      $('#pp') && $('#pp').click();
    }
  });

  // ---------- start ----------
  (async () => {
    S.info = await api.info();
    const s = S.info.settings || {};
    S.lang = s.uiLang || (String(S.info.locale).toLowerCase().startsWith('ar') ? 'ar' : 'en');
    if (s.defaults && s.defaults.setup) S.setup = { ...S.setup, ...s.defaults.setup, smart: false };
    applyLang();
    applyTheme(s.theme || 'system');
    document.documentElement.classList.toggle('lite', S.info.glass !== 'on');
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme((S.info.settings || {}).theme || 'system'));
    $('#langBtn').addEventListener('click', async () => {
      S.lang = S.lang === 'ar' ? 'en' : 'ar';
      applyLang();
      await api.setSettings({ uiLang: S.lang });
      render();
      if (S.screen === 'studio') renderDock();
    });
    $('#settingsBtn').addEventListener('click', openSettings);
    document.body.dataset.ready = '1';
    $('#homeBtn').addEventListener('click', () => {
      if (S.screen === 'working') return;
      const d = $('#dock');
      if (d) d.remove();
      go('home');
    });
    render();
  })();
})();
