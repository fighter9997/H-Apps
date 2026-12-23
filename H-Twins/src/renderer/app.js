'use strict';
/* global window, document, localStorage, IntersectionObserver */
(() => {
  const api = window.twins;
  const $ = (id) => document.getElementById(id);
  const PAGE = 30;
  const state = {
    lang: 'ar',
    folders: [],
    scanning: false,
    busy: false,
    result: null, // { scanned, errors, capped, groups }
    marks: new Set(),
    gone: new Set(),
    filter: 'all',
    shown: PAGE,
    viewer: null, // { groupId, picks: [id, id] }
  };
  const thumbs = new Map();

  const t = (k, ...a) => {
    const v = window.I18N[state.lang][k];
    return typeof v === 'function' ? v(...a) : v;
  };

  function fmtSize(bytes) {
    const u = t('units');
    let v = bytes;
    let i = 0;
    while (v >= 1024 && i < u.length - 1) {
      v /= 1024;
      i++;
    }
    return `${i ? v.toFixed(1) : Math.round(v)} ${u[i]}`;
  }

  function fmtDate(ms) {
    try {
      return new Intl.DateTimeFormat(state.lang === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-GB', { year: 'numeric', month: 'short', day: 'numeric' }).format(new Date(ms));
    } catch {
      return new Date(ms).toISOString().slice(0, 10);
    }
  }

  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  };

  // ---------- language ----------
  function applyLang() {
    const L = window.I18N[state.lang];
    document.documentElement.lang = state.lang;
    document.documentElement.dir = L.dir;
    for (const e of document.querySelectorAll('[data-t]')) {
      const v = L[e.dataset.t];
      if (typeof v === 'string') e.textContent = v;
    }
    $('langBtn').textContent = L.lang;
    updateModeHint();
    renderFolders();
    renderResults();
  }

  // ---------- folders ----------
  function addFolders(list) {
    for (const f of list) if (f && !state.folders.includes(f)) state.folders.push(f);
    $('folderMsg').textContent = '';
    renderFolders();
  }

  function renderFolders() {
    const ul = $('folders');
    ul.replaceChildren();
    for (const f of state.folders) {
      const li = el('li');
      const s = el('span', '', f);
      s.title = f;
      const b = el('button', 'removeFolder', '×');
      b.type = 'button';
      b.title = t('remove');
      b.setAttribute('aria-label', `${t('remove')} ${f}`);
      b.disabled = state.scanning;
      b.addEventListener('click', () => {
        state.folders = state.folders.filter((x) => x !== f);
        renderFolders();
      });
      li.append(s, b);
      ul.append(li);
    }
  }

  async function onDrop(ev) {
    ev.preventDefault();
    $('drop').classList.remove('over');
    if (state.scanning) return;
    const found = [];
    let bad = false;
    for (const file of ev.dataTransfer.files) {
      const p = api.pathForFile(file);
      const ok = p ? await api.checkFolder(p) : null;
      if (ok) found.push(ok);
      else bad = true;
    }
    addFolders(found);
    if (bad) $('folderMsg').textContent = t('notFolder');
  }

  // ---------- options ----------
  const mode = () => document.querySelector('input[name=mode]:checked').value;
  const level = () => document.querySelector('input[name=level]:checked').value;

  function updateModeHint() {
    $('modeHint').textContent = mode() === 'exact' ? t('hintExact') : t('hintSimilar');
    $('levelBox').classList.toggle('hidden', mode() === 'exact');
  }

  // ---------- scan ----------
  function setScanning(on) {
    state.scanning = on;
    $('scanBtn').disabled = on;
    $('scanBtn').textContent = on ? t('scanning') : t('scan');
    $('progress').classList.toggle('hidden', !on);
    $('addFolder').disabled = on;
    for (const i of document.querySelectorAll('#mode input, #level input')) i.disabled = on;
    renderFolders();
  }

  function onProgress(p) {
    let text = '';
    let frac = 0;
    if (p.phase === 'list') text = t('phaseList', p.files);
    if (p.phase === 'exact') {
      text = t('phaseExact', p.done, p.total);
      frac = p.total ? (p.done / p.total) * (mode() === 'exact' ? 1 : 0.3) : 0;
    }
    if (p.phase === 'similar') {
      text = t('phaseSimilar', p.done, p.total);
      frac = 0.3 + (p.total ? (p.done / p.total) * 0.7 : 0);
    }
    $('progText').textContent = text;
    $('progBar').style.width = `${Math.round(frac * 100)}%`;
  }

  async function scan() {
    $('scanMsg').textContent = '';
    if (!state.folders.length) {
      $('scanMsg').textContent = t('noFolder');
      return;
    }
    setScanning(true);
    onProgress({ phase: 'list', files: 0 });
    hideNotice();
    try {
      const r = await api.scan({ roots: state.folders, mode: mode(), level: level() });
      if (r && !r.cancelled) {
        state.result = r;
        state.marks.clear();
        state.gone.clear();
        state.shown = PAGE;
        state.filter = 'all';
        document.querySelector('input[name=filter][value=all]').checked = true;
        thumbs.clear();
      }
    } catch (e) {
      $('scanMsg').textContent = `${t('error')}: ${cleanErr(e)}`;
    } finally {
      setScanning(false);
      renderResults();
    }
  }

  function cleanErr(e) {
    return String((e && e.message) || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
  }

  // ---------- results ----------
  function liveMembers(g) {
    return g.members.filter((m) => !state.gone.has(m.id));
  }

  function liveGroups() {
    if (!state.result) return [];
    return state.result.groups
      .map((g) => ({ ...g, live: liveMembers(g) }))
      .filter((g) => g.live.length > 1);
  }

  function visibleGroups() {
    const all = liveGroups();
    return state.filter === 'all' ? all : all.filter((g) => g.kind === state.filter);
  }

  function groupOf(id) {
    return state.result.groups.find((g) => g.members.some((m) => m.id === id));
  }

  function memberById(id) {
    for (const g of state.result.groups) {
      const m = g.members.find((x) => x.id === id);
      if (m) return m;
    }
    return null;
  }

  // Space freed if the best-quality photo stays (the default rule).
  function extraOf(g) {
    const px = (m) => m.width * m.height;
    const best = [...g.live].sort((a, b) => px(b) - px(a) || b.size - a.size)[0];
    return g.live.reduce((s, m) => s + m.size, 0) - best.size;
  }

  function renderResults() {
    const r = state.result;
    $('empty').classList.toggle('hidden', Boolean(r));
    $('summary').classList.toggle('hidden', !r);
    if (!r) {
      $('groups').replaceChildren();
      $('moreBtn').classList.add('hidden');
      $('actionBar').classList.add('hidden');
      return;
    }
    const groups = liveGroups();
    const extraCount = groups.reduce((s, g) => s + g.live.length - 1, 0);
    const extraSize = groups.reduce((s, g) => s + extraOf(g), 0);
    if (!groups.length) {
      $('sumText').textContent = state.gone.size ? t('sumClean') : t('sumNone');
      $('sumSub').textContent = t('sumNoneSub', r.scanned) + (r.cloudOnly ? ` ${t('cloudOnly', r.cloudOnly)}` : '');
    } else {
      $('sumText').textContent = t('sum', groups.length, extraCount, fmtSize(extraSize));
      $('sumSub').textContent = t('sumSub', r.scanned, r.errors) + (r.capped ? ` ${t('capped')}` : '') + (r.cloudOnly ? ` ${t('cloudOnly', r.cloudOnly)}` : '');
    }
    for (const id of ['autoMark', 'clearMarks', 'rule']) $(id).disabled = !groups.length || state.busy;
    renderGroups();
    renderActionBar();
  }

  function renderGroups() {
    const box = $('groups');
    box.replaceChildren();
    const groups = visibleGroups();
    const page = groups.slice(0, state.shown);
    for (const g of page) box.append(groupEl(g));
    const left = groups.length - page.length;
    $('moreBtn').classList.toggle('hidden', left <= 0);
    $('moreBtn').textContent = t('more', Math.min(PAGE, left));
    observeThumbs();
  }

  function groupEl(g) {
    const box = el('article', 'group');
    box.dataset.group = g.id;
    const head = el('div', 'gHead');
    head.append(el('strong', '', t('group', g.id)));
    const chip = el('span', `chip ${g.kind}`, g.kind === 'exact' ? t('kindExact') : t('kindSimilar'));
    head.append(chip, el('span', 'muted small', t('photos', g.live.length)), el('span', 'muted small', t('extra', fmtSize(extraOf(g)))), el('span', 'sp'));
    const cmp = el('button', 'ghost small compareBtn', t('compare'));
    cmp.type = 'button';
    cmp.addEventListener('click', () => openViewer(g.id));
    head.append(cmp);
    const tiles = el('div', 'tiles');
    const anyMarked = g.live.some((m) => state.marks.has(m.id));
    for (const m of g.live) tiles.append(tileEl(m, anyMarked));
    box.append(head, tiles);
    return box;
  }

  function tileEl(m, anyMarked) {
    const marked = state.marks.has(m.id);
    const tile = el('div', `tile${marked ? ' marked' : anyMarked ? ' kept' : ''}`);
    tile.dataset.id = m.id;
    const th = el('button', 'thumb');
    th.type = 'button';
    th.dataset.thumb = m.id;
    th.setAttribute('aria-label', `${t('compare')} ${m.name}`);
    th.addEventListener('click', () => openViewer(groupOf(m.id).id, m.id));
    const cached = thumbs.get(`${m.id}:320`);
    if (cached) th.append(imgOrPh(cached));
    const info = el('div', 'tInfo');
    const name = el('span', 'tName', m.name);
    name.dir = 'auto';
    name.title = m.name;
    const meta = [m.width ? `${m.width}×${m.height}` : m.ext.toUpperCase(), fmtSize(m.size), fmtDate(m.mtimeMs)].join(' · ');
    const metaEl = el('span', 'tMeta', meta);
    const dir = el('span', 'tDir', m.dir);
    dir.title = m.dir;
    info.append(name, metaEl, dir);
    const act = el('div', 'tAct');
    const lab = el('label', 'mark');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = marked;
    cb.className = 'markBox';
    cb.addEventListener('change', () => setMark(m.id, cb.checked, cb));
    lab.append(cb, el('span', '', t('markOne')));
    const right = el('span');
    if (!marked && anyMarked) right.append(el('span', 'badge', t('keep')));
    const show = el('button', 'linkBtn', t('showInFolder'));
    show.type = 'button';
    show.addEventListener('click', () => api.show(m.id).catch(() => {}));
    right.append(show);
    act.append(lab, right);
    tile.append(th, info, act);
    return tile;
  }

  function imgOrPh(src) {
    if (!src) return el('span', 'ph', t('noPreview'));
    const img = document.createElement('img');
    img.alt = '';
    img.src = src;
    return img;
  }

  let observer = null;
  function observeThumbs() {
    if (observer) observer.disconnect();
    observer = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        observer.unobserve(en.target);
        loadThumb(en.target);
      }
    }, { rootMargin: '400px' });
    for (const th of document.querySelectorAll('#groups .thumb')) if (!th.firstChild) observer.observe(th);
  }

  async function getThumb(id, size) {
    const key = `${id}:${size}`;
    if (thumbs.has(key)) return thumbs.get(key);
    let src = null;
    try {
      src = await api.thumb(id, size);
    } catch {
      src = null;
    }
    thumbs.set(key, src);
    return src;
  }

  async function loadThumb(th) {
    const src = await getThumb(Number(th.dataset.thumb), 320);
    if (!th.firstChild) th.append(imgOrPh(src));
  }

  // ---------- marks ----------
  function setMark(id, on, cb) {
    $('actionMsg').textContent = '';
    if (on) {
      const g = groupOf(id);
      const others = liveMembers(g).filter((m) => m.id !== id);
      if (others.every((m) => state.marks.has(m.id))) {
        if (cb) cb.checked = false;
        $('actionMsg').textContent = t('keepOne');
        return false;
      }
      state.marks.add(id);
    } else {
      state.marks.delete(id);
    }
    refreshGroup(groupOf(id).id);
    renderActionBar();
    if (state.viewer) renderViewer();
    return true;
  }

  function refreshGroup(groupId) {
    const old = document.querySelector(`.group[data-group="${groupId}"]`);
    const g = liveGroups().find((x) => x.id === groupId);
    if (!old || !g) return;
    old.replaceWith(groupEl(g));
    observeThumbs();
  }

  async function autoMark() {
    $('actionMsg').textContent = '';
    const keepers = await api.keepers($('rule').value);
    const visible = new Set(visibleGroups().map((g) => g.id));
    for (const g of liveGroups()) {
      if (!visible.has(g.id)) continue;
      const keep = keepers[g.id];
      for (const m of g.live) {
        if (m.id === keep) state.marks.delete(m.id);
        else state.marks.add(m.id);
      }
    }
    renderGroups();
    renderActionBar();
  }

  function liveMarks() {
    return [...state.marks].filter((id) => !state.gone.has(id));
  }

  function renderActionBar() {
    const ids = liveMarks();
    const size = ids.reduce((s, id) => s + memberById(id).size, 0);
    $('actionBar').classList.toggle('hidden', !state.result || !liveGroups().length);
    $('markedText').textContent = t('marked', ids.length, fmtSize(size));
    $('trashBtn').disabled = !ids.length || state.busy || state.scanning;
    $('trashBtn').textContent = state.busy ? t('trashing') : t('trash');
  }

  // ---------- trash ----------
  function hideNotice() {
    $('doneMsg').classList.add('hidden');
    $('doneMsg').replaceChildren();
  }

  async function trash() {
    const ids = liveMarks();
    if (!ids.length) return;
    $('actionMsg').textContent = '';
    state.busy = true;
    renderActionBar();
    try {
      const r = await api.trash(ids);
      if (r.cancelled) {
        $('actionMsg').textContent = t('cancelledTrash');
        return;
      }
      for (const m of r.moved) {
        state.gone.add(m.id);
        state.marks.delete(m.id);
      }
      const box = $('doneMsg');
      box.replaceChildren();
      box.classList.remove('hidden', 'bad');
      if (r.moved.length) box.append(el('p', '', t('moved', r.moved.length, fmtSize(r.moved.reduce((s, m) => s + m.size, 0)))));
      if (r.failed.length) {
        box.classList.toggle('bad', !r.moved.length);
        box.append(el('p', '', t('failed', r.failed.length)));
        const ul = el('ul');
        const reasons = t('reason');
        for (const f of r.failed) {
          // The folder too: copies on a memory card often share a name like IMG_0001.jpg.
          const li = el('li', '', `${f.dir ? `${f.dir}${f.dir.includes('\\') ? '\\' : '/'}` : ''}${f.name}: ${reasons[f.reason] || f.reason}`);
          li.dir = 'auto';
          ul.append(li);
        }
        box.append(ul);
      }
    } catch (e) {
      const msg = cleanErr(e);
      $('actionMsg').textContent = /keep at least one/.test(msg) ? t('keepOne') : `${t('error')}: ${msg}`;
    } finally {
      state.busy = false;
      renderResults();
    }
  }

  // ---------- compare ----------
  function openViewer(groupId, firstId) {
    const g = liveGroups().find((x) => x.id === groupId);
    if (!g) return;
    const ids = g.live.map((m) => m.id);
    const a = firstId && ids.includes(firstId) ? firstId : ids[0];
    const b = ids.find((id) => id !== a);
    state.viewer = { groupId, picks: [a, b] };
    $('viewer').classList.remove('hidden');
    renderViewer();
    $('viewerClose').focus();
  }

  function closeViewer() {
    state.viewer = null;
    $('viewer').classList.add('hidden');
    renderGroups();
  }

  function renderViewer() {
    const v = state.viewer;
    const g = liveGroups().find((x) => x.id === v.groupId);
    if (!g) {
      closeViewer();
      return;
    }
    $('viewerTitle').textContent = `${t('group', g.id)} · ${g.kind === 'exact' ? t('kindExact') : t('kindSimilar')}`;
    document.querySelectorAll('.pane').forEach((pane, i) => {
      const sel = pane.querySelector('.paneSel');
      sel.replaceChildren();
      for (const m of g.live) {
        const o = el('option', '', m.name);
        o.value = m.id;
        sel.append(o);
      }
      if (!g.live.some((m) => m.id === v.picks[i])) v.picks[i] = g.live[i % g.live.length].id;
      sel.value = String(v.picks[i]);
      sel.onchange = () => {
        v.picks[i] = Number(sel.value);
        renderViewer();
      };
      const m = memberById(v.picks[i]);
      pane.querySelector('.paneMeta').textContent = `${m.width ? `${m.width}×${m.height} · ` : ''}${fmtSize(m.size)} · ${fmtDate(m.mtimeMs)} · ${m.dir}`;
      const cb = pane.querySelector('.mark input');
      cb.checked = state.marks.has(m.id);
      cb.onchange = () => setMark(m.id, cb.checked, cb);
      const img = pane.querySelector('img');
      img.removeAttribute('src');
      img.alt = m.name;
      const want = m.id;
      getThumb(m.id, 1400).then((src) => {
        if (state.viewer && state.viewer.picks[i] === want && src) img.src = src;
      });
    });
  }

  // ---------- start ----------
  async function init() {
    const info = await api.info();
    const saved = localStorage.getItem('lang');
    state.lang = info.forced ? info.lang : saved === 'ar' || saved === 'en' ? saved : info.lang;
    $('langBtn').addEventListener('click', () => {
      state.lang = state.lang === 'ar' ? 'en' : 'ar';
      localStorage.setItem('lang', state.lang);
      applyLang();
      if (state.viewer) renderViewer();
    });
    $('addFolder').addEventListener('click', async () => addFolders(await api.pickFolders()));
    const drop = $('drop');
    drop.addEventListener('dragover', (e) => {
      e.preventDefault();
      drop.classList.add('over');
    });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', onDrop);
    drop.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') $('addFolder').click();
    });
    document.addEventListener('dragover', (e) => e.preventDefault());
    document.addEventListener('drop', (e) => {
      if (!drop.contains(e.target)) onDrop(e);
    });
    for (const i of document.querySelectorAll('input[name=mode]')) i.addEventListener('change', updateModeHint);
    for (const i of document.querySelectorAll('input[name=filter]')) {
      i.addEventListener('change', () => {
        state.filter = i.value;
        state.shown = PAGE;
        renderGroups();
      });
    }
    $('scanBtn').addEventListener('click', scan);
    $('cancelBtn').addEventListener('click', () => api.cancelScan());
    $('autoMark').addEventListener('click', autoMark);
    $('clearMarks').addEventListener('click', () => {
      state.marks.clear();
      $('actionMsg').textContent = '';
      renderGroups();
      renderActionBar();
    });
    $('moreBtn').addEventListener('click', () => {
      state.shown += PAGE;
      renderGroups();
    });
    $('trashBtn').addEventListener('click', trash);
    $('viewerClose').addEventListener('click', closeViewer);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.viewer) closeViewer();
    });
    api.onProgress(onProgress);
    applyLang();
    document.body.dataset.ready = '1';
  }

  init();
})();
