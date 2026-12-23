'use strict';
/* global window, document, localStorage */
(() => {
  const api = window.reframe;
  const $ = (id) => document.getElementById(id);
  const state = {
    lang: 'ar',
    platforms: [],
    video: null, // { path, url, name, size, info }
    cues: null,
    capName: '',
    outDir: '',
    running: false,
    lastOut: null,
  };
  const DEFAULT_PICKS = ['youtube', 'tiktok', 'reels', 'shorts'];

  const t = (k, ...a) => {
    const v = window.I18N[state.lang][k];
    return typeof v === 'function' ? v(...a) : v;
  };

  function fmtTime(sec) {
    if (!Number.isFinite(sec)) return '';
    const tenths = Math.round(Math.max(0, sec) * 10);
    const whole = Math.floor(tenths / 10);
    const dec = tenths % 10;
    const h = Math.floor(whole / 3600);
    const m = Math.floor((whole % 3600) / 60);
    const ss = String(whole % 60).padStart(2, '0') + (dec ? `.${dec}` : '');
    return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
  }

  // "90", "1:30", "1:02:03.5" -> seconds; "" -> null; bad -> NaN
  function parseTime(v) {
    const s = String(v || '').trim().replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace('٫', '.');
    if (!s) return null;
    if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(s)) return NaN;
    return s.split(':').reduce((acc, p) => acc * 60 + Number(p), 0);
  }

  function applyLang() {
    const L = window.I18N[state.lang];
    document.documentElement.lang = state.lang;
    document.documentElement.dir = L.dir;
    for (const el of document.querySelectorAll('[data-t]')) {
      const v = L[el.dataset.t];
      if (typeof v === 'string') el.textContent = v;
    }
    $('langBtn').textContent = L.lang;
    renderPlatforms();
    renderPreviewSelect();
    updateFramingHint();
    showVideoFacts();
    showCapInfo();
  }

  function renderPlatforms() {
    const box = $('platforms');
    const checked = new Set([...box.querySelectorAll('input:checked')].map((i) => i.value));
    const first = !box.children.length;
    box.textContent = '';
    for (const p of state.platforms) {
      const label = document.createElement('label');
      label.className = 'plat';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = p.id;
      input.checked = first ? DEFAULT_PICKS.includes(p.id) : checked.has(p.id);
      input.addEventListener('change', () => {
        renderPreviewSelect();
        schedulePreview();
      });
      const shape = document.createElement('span');
      shape.className = 'shape';
      const i = document.createElement('i');
      const k = 28 / Math.max(p.width, p.height);
      i.style.width = `${Math.round(p.width * k)}px`;
      i.style.height = `${Math.round(p.height * k)}px`;
      shape.appendChild(i);
      const text = document.createElement('span');
      text.textContent = p.label[state.lang];
      const small = document.createElement('small');
      small.dir = 'ltr';
      small.textContent = `${p.ratio} · ${p.width}×${p.height}${p.maxSeconds ? ` · ${p.maxSeconds}s` : ''}`;
      text.appendChild(small);
      label.append(input, shape, text);
      box.appendChild(label);
    }
  }

  const picked = () => [...$('platforms').querySelectorAll('input:checked')].map((i) => i.value);

  function renderPreviewSelect() {
    const sel = $('previewPlatform');
    const keep = sel.value;
    const ids = picked();
    sel.textContent = '';
    for (const id of ids.length ? ids : state.platforms.map((p) => p.id)) {
      const p = state.platforms.find((x) => x.id === id);
      const o = document.createElement('option');
      o.value = id;
      o.textContent = p.label[state.lang];
      sel.appendChild(o);
    }
    if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
  }

  const framing = () => document.querySelector('input[name=framing]:checked').value;
  const capMode = () => document.querySelector('input[name=cap]:checked').value;
  const capSize = () => document.querySelector('input[name=capSize]:checked').value;

  function updateFramingHint() {
    const f = framing();
    $('framingHint').textContent = t(`${f}Hint`);
    $('focusBox').classList.toggle('hidden', f !== 'crop');
  }

  function showVideoFacts() {
    const v = state.video;
    if (!v) return;
    $('videoName').textContent = v.name;
    $('fLen').textContent = fmtTime(v.info.duration);
    $('fSize').textContent = `${v.info.width}×${v.info.height}`;
    $('fSound').textContent = v.info.hasAudio ? t('yes') : t('no');
  }

  function showCapInfo() {
    if (state.cues) $('capInfo').textContent = state.cues.length ? t('capLoaded', state.cues.length, state.capName) : t('capEmpty');
    else $('capInfo').textContent = '';
  }

  function msg(id, text, kind) {
    const el = $(id);
    el.textContent = text || '';
    el.className = `msg${kind ? ` ${kind}` : ''}`;
  }

  // Only the last video picked counts: a long recording still being read
  // must not replace one picked after it.
  let loadSeq = 0;
  let loadingPath = null;
  async function loadVideo(p) {
    if (!p || state.running) return;
    const seq = ++loadSeq;
    loadingPath = p;
    msg('videoMsg', t('loading'));
    try {
      const v = await api.probeVideo(p);
      if (seq !== loadSeq) return;
      loadingPath = null;
      state.video = v;
      $('drop').classList.add('hidden');
      $('videoBox').classList.remove('hidden');
      $('player').src = v.url;
      showVideoFacts();
      $('trimStart').value = '';
      $('trimEnd').value = '';
      $('trimEnd').placeholder = fmtTime(v.info.duration);
      const pt = $('previewTime');
      pt.max = String(Math.max(0.1, v.info.duration - 0.1));
      pt.value = String(Math.min(1, v.info.duration / 2));
      $('previewTimeOut').textContent = fmtTime(Number(pt.value));
      msg('videoMsg', '');
      msg('exportMsg', '');
      schedulePreview();
    } catch (e) {
      if (seq !== loadSeq) return;
      loadingPath = null;
      msg('videoMsg', t('notVideo'), 'err');
    }
  }

  function trimValues() {
    const s = parseTime($('trimStart').value);
    const e = parseTime($('trimEnd').value);
    const bad = Number.isNaN(s) || Number.isNaN(e) || (s !== null && e !== null && e - s < 0.5);
    $('trimMsg').textContent = bad ? t('badTime') : t('trimHint');
    $('trimMsg').classList.toggle('err', bad);
    return { bad, start: s || 0, end: e || 0 };
  }

  function options() {
    const tr = trimValues();
    return {
      input: state.video.path,
      info: state.video.info,
      platforms: picked(),
      framing: framing(),
      focusX: Number($('focusX').value),
      focusY: Number($('focusY').value),
      trimStart: tr.start,
      trimEnd: tr.end,
      cues: capMode() === 'file' ? state.cues : null,
      captionSize: capSize(),
      writeSrt: $('writeSrt').checked,
      thumbnail: $('thumbOn').checked ? { time: Number($('previewTime').value), title: $('thumbTitle').value } : null,
      outDir: state.outDir,
    };
  }

  let previewTimer = null;
  function schedulePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(makePreview, 250);
  }

  async function makePreview() {
    if (!state.video) return;
    const platform = $('previewPlatform').value;
    if (!platform) return;
    $('previewMsg').textContent = t('previewWait');
    try {
      const o = options();
      const url = await api.preview({ ...o, platform, time: Number($('previewTime').value) });
      if (url) {
        $('previewImg').src = url;
        $('previewImg').dataset.platform = platform;
        $('previewMsg').textContent = '';
      }
    } catch (e) {
      $('previewMsg').textContent = t('previewFail');
    }
  }

  function jobRow(u) {
    let li = document.querySelector(`#jobs li[data-i="${u.index}"]`);
    if (!li) {
      li = document.createElement('li');
      li.dataset.i = String(u.index);
      const top = document.createElement('div');
      top.className = 'top-line';
      const name = document.createElement('span');
      name.className = 'ellipsis';
      name.dir = 'auto';
      name.textContent = u.file;
      const st = document.createElement('span');
      st.className = 'state';
      top.append(name, st);
      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.appendChild(document.createElement('i'));
      const err = document.createElement('div');
      err.className = 'err';
      li.append(top, bar, err);
      $('jobs').appendChild(li);
    }
    return li;
  }

  function onUpdate(u) {
    const li = jobRow(u);
    li.className = u.status;
    li.querySelector('.bar i').style.width = `${Math.round((u.progress || 0) * 100)}%`;
    li.querySelector('.state').textContent = u.status === 'done' ? '✓' : u.status === 'failed' ? t('failed') : `${Math.round((u.progress || 0) * 100)}%`;
    if (u.error && u.status === 'failed') li.querySelector('.err').textContent = u.error;
    if (u.status === 'running') msg('exportMsg', t('working', u.index + 1, u.total));
  }

  async function startExport() {
    if (state.running) return;
    if (!state.video) return msg('exportMsg', t('needVideo'), 'err');
    if (!picked().length) return msg('exportMsg', t('needPlatform'), 'err');
    if (trimValues().bad) return msg('exportMsg', t('badTime'), 'err');
    state.running = true;
    $('jobs').textContent = '';
    $('openOut').classList.add('hidden');
    $('exportBtn').disabled = true;
    $('cancelBtn').classList.remove('hidden');
    msg('exportMsg', t('working', 1, '…'));
    try {
      const res = await api.startExport(options());
      state.lastOut = res.outDir;
      const ok = res.results.filter((r) => r.ok).length;
      const cancelled = res.results.some((r) => r.cancelled);
      if (cancelled) msg('exportMsg', t('cancelled'));
      else if (ok === res.results.length) msg('exportMsg', t('done', ok), 'ok');
      else msg('exportMsg', t('doneSome', ok, res.results.length), 'err');
      if (ok) $('openOut').classList.remove('hidden');
    } catch (e) {
      msg('exportMsg', String(e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'err');
    } finally {
      state.running = false;
      $('exportBtn').disabled = false;
      $('cancelBtn').classList.add('hidden');
    }
  }

  function bind() {
    $('langBtn').addEventListener('click', () => {
      state.lang = state.lang === 'ar' ? 'en' : 'ar';
      localStorage.setItem('lang', state.lang);
      applyLang();
    });
    $('pickVideo').addEventListener('click', async () => loadVideo(await api.pickVideo()));
    $('changeVideo').addEventListener('click', async () => loadVideo(await api.pickVideo()));
    const drop = $('drop');
    const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
    for (const ev of ['dragenter', 'dragover']) document.addEventListener(ev, (e) => { stop(e); drop.classList.add('over'); });
    for (const ev of ['dragleave', 'dragend']) document.addEventListener(ev, (e) => { stop(e); drop.classList.remove('over'); });
    document.addEventListener('drop', (e) => {
      stop(e);
      drop.classList.remove('over');
      const f = e.dataTransfer && e.dataTransfer.files[0];
      if (f) loadVideo(api.pathForFile(f));
    });
    drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') $('pickVideo').click(); });

    for (const r of document.querySelectorAll('input[name=framing]')) r.addEventListener('change', () => { updateFramingHint(); schedulePreview(); });
    for (const id of ['focusX', 'focusY']) $(id).addEventListener('input', schedulePreview);
    $('previewPlatform').addEventListener('change', schedulePreview);
    $('previewTime').addEventListener('input', () => {
      $('previewTimeOut').textContent = fmtTime(Number($('previewTime').value));
      schedulePreview();
    });
    for (const id of ['trimStart', 'trimEnd']) $(id).addEventListener('input', trimValues);
    for (const r of document.querySelectorAll('input[name=cap]')) r.addEventListener('change', () => {
      $('capFileBox').classList.toggle('hidden', capMode() !== 'file');
      schedulePreview();
    });
    for (const r of document.querySelectorAll('input[name=capSize]')) r.addEventListener('change', schedulePreview);
    $('pickSubs').addEventListener('click', async () => {
      try {
        const r = await api.pickSubtitles();
        if (!r) return;
        state.cues = r.cues;
        state.capName = r.name;
        showCapInfo();
        schedulePreview();
      } catch (e) {
        state.cues = null;
        $('capInfo').textContent = t('capEmpty');
      }
    });
    $('pickOut').addEventListener('click', async () => {
      const d = await api.pickOutDir(state.outDir);
      if (d) {
        state.outDir = d;
        $('outDir').textContent = d;
      }
    });
    $('exportBtn').addEventListener('click', startExport);
    $('cancelBtn').addEventListener('click', () => api.cancelExport());
    $('openOut').addEventListener('click', () => state.lastOut && api.openFolder(state.lastOut));
    api.onExportUpdate(onUpdate);
    api.onMeasuring((u) => {
      if (u && u.path === loadingPath) msg('videoMsg', t('measuring', fmtTime(Math.floor(u.seconds))));
    });
  }

  async function init() {
    const info = await api.info();
    state.platforms = info.platforms;
    state.outDir = info.defaultOutDir;
    $('outDir').textContent = state.outDir;
    const saved = localStorage.getItem('lang');
    state.lang = saved === 'en' || saved === 'ar' ? saved : String(info.locale).toLowerCase().startsWith('ar') ? 'ar' : 'en';
    bind();
    applyLang();
    document.body.dataset.ready = '1';
  }

  init();
})();
