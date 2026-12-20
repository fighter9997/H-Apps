// Plainsy for Safari. The page is plain HTML and CSS; the cleaning runs in a
// worker on the same Dart code as the Android app, compiled to JavaScript.
import { STRINGS, VERSION, WORKER } from './strings.js';

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const html = document.documentElement;
const store = {
  get: (k, d) => { try { return localStorage.getItem(`plainsy.${k}`) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(`plainsy.${k}`, v); } catch { /* private mode */ } },
};

// ------------------------------------------------------------------ strings
let lang = store.get('lang', 'ar') === 'en' ? 'en' : 'ar';

function matchBrace(s, i) {
  let depth = 0;
  for (let j = i; j < s.length; j++) {
    if (s[j] === '{') depth++;
    else if (s[j] === '}' && --depth === 0) return j;
  }
  return s.length - 1;
}
function format(msg, args) {
  let out = '';
  for (let i = 0; i < msg.length; i++) {
    if (msg[i] !== '{') { out += msg[i]; continue; }
    const end = matchBrace(msg, i);
    const inner = msg.slice(i + 1, end);
    const m = /^\s*(\w+)\s*,\s*plural\s*,([\s\S]*)$/.exec(inner);
    out += m ? plural(m[1], m[2], args) : String(args[inner.trim()] ?? '');
    i = end;
  }
  return out;
}
function plural(name, body, args) {
  const n = Number(args[name] ?? 0);
  const cases = {};
  let i = 0;
  while (i < body.length) {
    const open = body.indexOf('{', i);
    if (open < 0) break;
    const key = body.slice(i, open).trim();
    const end = matchBrace(body, open);
    cases[key] = body.slice(open + 1, end);
    i = end + 1;
  }
  const rule = new Intl.PluralRules(lang).select(n);
  return format(cases[`=${n}`] ?? cases[rule] ?? cases.other ?? '', args);
}
const t = (key, args = {}) => format(STRINGS[lang][key] ?? STRINGS.en[key] ?? key, args);

function applyStrings() {
  html.lang = lang;
  html.dir = lang === 'ar' ? 'rtl' : 'ltr';
  for (const el of $$('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of $$('[data-ph]')) el.placeholder = t(el.dataset.ph);
  for (const el of $$('[data-label]')) el.setAttribute('aria-label', t(el.dataset.label));
  $('#version').textContent = t('version', { version: VERSION });
  $('#title').textContent = t(tab === 'text' ? 'textTitle' : 'photosTitle');
}

// ------------------------------------------------------------------ worker
const worker = new Worker(WORKER);
const pending = new Map();
let callId = 0;
worker.onmessage = (e) => {
  const { id, result, error } = e.data;
  const p = pending.get(id);
  pending.delete(id);
  if (!p) return;
  if (error) p.reject(new Error(error)); else p.resolve(result);
};
worker.onerror = (e) => {
  bootProblem(`worker: ${e.message || 'failed to start'}`);
  for (const p of pending.values()) p.reject(new Error('worker'));
  pending.clear();
};
function call(op, payload, transfer = []) {
  return new Promise((resolve, reject) => {
    const id = ++callId;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, op, ...payload }, transfer);
  });
}

function bootProblem(detail) {
  const box = $('#boot-problem');
  box.hidden = false;
  box.textContent = `${t('genericError')} (${detail})`;
}
window.addEventListener('error', (e) => bootProblem(e.message));
window.addEventListener('unhandledrejection', (e) => bootProblem(String(e.reason?.message ?? e.reason)));

// ------------------------------------------------------------------ toast
let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
}

const icon = (name, cls = '') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ------------------------------------------------------------------ tabs
let tab = 'photos';
function go(next) {
  if (next === tab) return;
  tab = next;
  html.dataset.tab = tab;
  for (const b of $$('.tab-btn')) b.setAttribute('aria-selected', String(b.dataset.go === tab));
  for (const s of $$('.tab')) {
    const on = s.dataset.tab === tab;
    s.hidden = !on;
    if (on) { s.classList.remove('switching'); void s.offsetWidth; s.classList.add('switching'); }
  }
  $('#title').textContent = t(tab === 'text' ? 'textTitle' : 'photosTitle');
  window.scrollTo({ top: 0 });
  renderActionBar();
}
for (const b of $$('.tab-btn')) b.addEventListener('click', () => go(b.dataset.go));

// ------------------------------------------------------------------ photos
const items = [];
let nextId = 1;
let cleaning = null; // { done, total } while cleaning

const removable = (r) => (r ? r.entries.filter((e) => e.removable).length : 0);
const personal = (r) => (r ? r.entries.filter((e) => e.removable && e.personal).length : 0);

function cleanName(name, ext) {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return `${base}-plainsy.${ext}`;
}

// ------------------------------------------------------------------ location
const coords = (p) => `${p[0].toFixed(5)}, ${p[1].toFixed(5)}`;
// Only opened when tapped: the page itself never sends the location anywhere.
function mapLink(p) {
  const at = `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
  return /Android/i.test(navigator.userAgent)
    ? `geo:${at}?q=${at}`
    : `https://maps.apple.com/?ll=${at}&q=${at}`;
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  toast(t('coordinatesCopied'));
}

let queue = Promise.resolve();
function addFiles(list) {
  const files = [...list].filter((f) => f && f.size > 0);
  if (!files.length) return;
  for (const file of files) {
    const item = { id: nextId++, file, name: file.name || 'photo', url: URL.createObjectURL(file), status: 'analyzing' };
    items.push(item);
    queue = queue.then(() => analyze(item));
  }
  renderPhotos();
}
for (const input of $$('.picker input[type=file]')) {
  input.addEventListener('change', () => {
    addFiles(input.files);
    input.value = ''; // so picking the same photo again still fires
  });
}

async function analyze(item) {
  if (!items.includes(item)) return;
  try {
    const bytes = new Uint8Array(await item.file.arrayBuffer());
    const res = await call('analyze', { bytes }, [bytes.buffer]);
    if (res.ok) {
      item.report = res.report;
      item.status = removable(res.report) ? 'ready' : 'noData';
    } else {
      item.status = res.error === 'unsupported' ? 'unsupported' : 'damaged';
    }
  } catch {
    item.status = 'damaged';
  }
  updateItem(item);
  renderSummary();
  renderActionBar();
  if (openId === item.id) renderDetails();
}

async function cleanItems(targets) {
  if (!targets.length || cleaning) return;
  cleaning = { done: 0, total: targets.length };
  renderActionBar();
  for (const item of targets) {
    item.status = 'cleaning';
    updateItem(item);
    try {
      const bytes = new Uint8Array(await item.file.arrayBuffer());
      const r = await call('clean', { bytes }, [bytes.buffer]);
      if (!r.ok) throw new Error('clean');
      const name = cleanName(item.name, r.ext);
      item.out = { file: new File([r.bytes], name, { type: r.mime }), removed: r.removed, after: r.after };
      item.status = 'cleaned';
    } catch {
      item.status = 'damaged';
    }
    cleaning.done++;
    updateItem(item);
    renderActionBar();
    if (openId === item.id) renderDetails();
  }
  cleaning = null;
  renderPhotos();
  if (openId != null) renderDetails();
}

const cleanable = () => items.filter((i) => i.report && !i.out && removable(i.report) > 0 && i.status !== 'cleaning');
const outputs = () => items.filter((i) => i.out).map((i) => i.out.file);
const allCleaned = () => items.length > 0 && !items.some((i) => i.status === 'analyzing') && cleanable().length === 0 && outputs().length > 0;

function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
async function shareFiles(files) {
  if (!files.length) return;
  if (navigator.canShare && navigator.canShare({ files })) {
    try { await navigator.share({ files }); } catch (e) { if (e?.name !== 'AbortError') toast(t('genericError')); }
    return;
  }
  for (const f of files) download(f);
}

function statusPill(item) {
  const r = item.report;
  switch (item.status) {
    case 'analyzing': return `<span class="pill"><i class="spinner"></i>${t('statusAnalyzing')}</span>`;
    case 'cleaning': return `<span class="pill"><i class="spinner"></i>${t('statusCleaning')}</span>`;
    case 'cleaned': return `<span class="pill ok">${icon('check')}${t('statusCleaned')}</span>`;
    case 'noData': return `<span class="pill ok">${t('statusNoData')}</span>`;
    case 'unsupported': return `<span class="pill bad">${t('statusUnsupported')}</span>`;
    case 'damaged': return `<span class="pill bad">${t('statusDamaged')}</span>`;
    default: {
      const p = personal(r);
      return `<span class="pill">${t('tagsCount', { count: removable(r) })}</span>${p ? `<span class="pill warn">${t('personalCount', { count: p })}</span>` : ''}`;
    }
  }
}

const itemEls = new Map();
function updateItem(item) {
  let li = itemEls.get(item.id);
  if (!li) {
    li = document.createElement('li');
    li.className = 'item card enter press';
    li.style.setProperty('--d', String(Math.min(items.indexOf(item), 8)));
    li.tabIndex = 0;
    li.setAttribute('role', 'button');
    li.addEventListener('click', () => openDetails(item.id));
    itemEls.set(item.id, li);
  }
  li.dataset.status = item.status;
  li.innerHTML = `
    <span class="thumb"><img src="${item.url}" alt="" decoding="async"></span>
    <span class="item-body">
      <span class="item-name">${esc(item.name)}</span>
      <span class="item-meta">${statusPill(item)}</span>
    </span>
    ${icon('back', 'chev')}`;
  const img = $('img', li);
  img.addEventListener('error', () => { img.parentElement.innerHTML = icon('photo'); }, { once: true });
  return li;
}

function renderSummary() {
  const box = $('#summary');
  if (allCleaned()) {
    const removed = items.reduce((n, i) => n + (i.out?.removed ?? 0), 0);
    box.className = 'card enter';
    box.innerHTML = `<div class="done-banner"><span class="done-icon">${icon('check')}</span><div><h3>${t('cleanedTitle')}</h3><p class="muted">${t('cleanedBody', { count: removed })}</p></div></div>`;
    return;
  }
  const tags = items.reduce((n, i) => n + removable(i.report), 0);
  const pers = items.reduce((n, i) => n + personal(i.report), 0);
  box.className = 'card summary';
  box.innerHTML = `
    <div><b>${items.length}</b><span>${t('statPhotos')}</span></div>
    <div><b>${tags}</b><span>${t('statTags')}</span></div>
    <div class="${pers ? 'warn' : ''}"><b>${pers}</b><span>${t('statPersonal')}</span></div>`;
}

function renderPhotos() {
  const empty = items.length === 0;
  $('#photos-empty').hidden = !empty;
  $('#photos-list').hidden = empty;
  const ul = $('#items');
  for (const [id, li] of itemEls) if (!items.some((i) => i.id === id)) { li.remove(); itemEls.delete(id); }
  // Only new rows are added, so rows already shown keep their place and
  // do not replay their entrance.
  for (const item of items) { const li = updateItem(item); if (li.parentNode !== ul) ul.append(li); }
  renderSummary();
  renderActionBar();
}

function renderActionBar() {
  const bar = $('#actionbar');
  if (tab !== 'photos' || items.length === 0) { bar.hidden = true; return; }
  let content;
  if (cleaning) {
    const pct = Math.round((cleaning.done / cleaning.total) * 100);
    content = `<p class="hint">${t('cleaningProgress', { done: cleaning.done, total: cleaning.total })}</p><div class="progress"><i style="width:${pct}%"></i></div>`;
  } else if (allCleaned()) {
    content = `
      <div class="row">
        <button class="btn primary press" data-act="save" type="button">${icon('save')}<span>${t('saveToPhotos')}</span></button>
        <button class="btn ghost press" data-act="share" type="button">${icon('share')}<span>${t('share')}</span></button>
      </div>
      <p class="hint">${t('saveHint')}</p>
      <button class="btn text small press" data-act="more" type="button">${t('cleanMore')}</button>`;
  } else {
    const targets = cleanable();
    const busy = items.some((i) => i.status === 'analyzing');
    if (!targets.length) { bar.hidden = true; return; }
    const tags = targets.reduce((n, i) => n + removable(i.report), 0);
    content = `
      <button class="btn primary large press" data-act="clean" type="button" ${busy ? 'disabled' : ''}>${icon('wand')}<span>${t('cleanButton', { count: targets.length })}</span></button>
      <p class="hint">${t('removesAllPhotos', { count: targets.length, tags })} · ${t('cleanHint')}</p>`;
  }
  if (bar.dataset.content !== content) {
    const wasHidden = bar.hidden;
    bar.innerHTML = content;
    bar.dataset.content = content;
    if (wasHidden) { bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = ''; }
  }
  bar.hidden = false;
}
$('#actionbar').addEventListener('click', (e) => {
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'clean') cleanItems(cleanable());
  if (act === 'save' || act === 'share') shareFiles(outputs());
  if (act === 'more') clearAll();
});

function clearAll() {
  for (const i of items) URL.revokeObjectURL(i.url);
  items.length = 0;
  renderPhotos();
}
$('#clear-list').addEventListener('click', clearAll);

// ------------------------------------------------------------------ details
const GROUPS = [
  ['location', 'groupLocation'], ['contentOrigin', 'groupOrigin'], ['camera', 'groupCamera'], ['dateTime', 'groupDateTime'],
  ['editHistory', 'groupEdit'], ['documentIds', 'groupDocumentIds'], ['thumbnail', 'groupThumbnail'], ['other', 'groupOther'],
];
const EXPLAIN = { contentOrigin: 'originExplain', documentIds: 'idsExplain', thumbnail: 'thumbExplain' };
const C2PA = { 'C2PA signer': 'c2paSigner', 'C2PA software': 'c2paSoftware', 'C2PA source type': 'c2paSourceType', 'C2PA actions': 'c2paActions', 'C2PA manifest': 'c2paManifest' };
const SOURCE_TYPES = {
  trainedAlgorithmicMedia: 'srcTrainedAi', compositeWithTrainedAlgorithmicMedia: 'srcCompositeAi', compositeSynthetic: 'srcCompositeAi',
  algorithmicMedia: 'srcAlgorithmic', digitalCapture: 'srcCapture', computationalCapture: 'srcCapture', digitalArt: 'srcDigitalArt',
  composite: 'srcComposite', compositeCapture: 'srcComposite', screenCapture: 'srcScreen', minorHumanEdits: 'srcHumanEdits', humanEdits: 'srcHumanEdits',
};
const ACTIONS = {
  'c2pa.created': 'actCreated', 'c2pa.opened': 'actOpened', 'c2pa.edited': 'actEdited', 'c2pa.edited.metadata': 'actEdited',
  'c2pa.converted': 'actConverted', 'c2pa.transcoded': 'actConverted', 'c2pa.resized': 'actResized', 'c2pa.cropped': 'actCropped',
  'c2pa.filtered': 'actFiltered', 'c2pa.color_adjustments': 'actColor', 'c2pa.placed': 'actPlaced', 'c2pa.published': 'actPublished',
};
const MAKER_NOTE = 'MakerNote';

function friendlyName(e) {
  if (C2PA[e.key]) return t(C2PA[e.key]);
  const colon = e.key.lastIndexOf(':');
  const bare = (colon >= 0 ? e.key.slice(colon + 1) : e.key).toLowerCase();
  const names = STRINGS.tags[bare];
  return names ? names[lang === 'ar' ? 0 : 1] : null;
}
const tidyNumbers = (v) => v.replace(/-?\d+\.\d{5,}/g, (m) => {
  const n = Number(m);
  return Number.isFinite(n) ? n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '') : m;
});
function friendlyValue(e) {
  if (e.key === 'C2PA source type') return SOURCE_TYPES[e.value] ? t(SOURCE_TYPES[e.value]) : e.value;
  if (e.key === 'C2PA actions') return e.value.split(', ').map((a) => (ACTIONS[a] ? t(ACTIONS[a]) : a)).join(lang === 'ar' ? '، ' : ', ');
  if (e.key === MAKER_NOTE) {
    const m = /^(\d+) fields$/.exec(e.value);
    if (m) return t('makerNoteFields', { count: Number(m[1]) });
  }
  return tidyNumbers(e.value);
}

let openId = null;
const expanded = new Set();
function openDetails(id) {
  openId = id;
  expanded.clear();
  renderDetails();
  const page = $('#details');
  page.classList.remove('leaving');
  page.hidden = false;
  page.scrollTop = 0;
  history.pushState({ details: id }, '');
}
function closeDetails(fromHistory = false) {
  if (openId == null) return;
  openId = null;
  const page = $('#details');
  page.classList.add('leaving');
  setTimeout(() => { if (openId == null) page.hidden = true; }, 280);
  if (!fromHistory && history.state?.details) history.back();
}
$('#details-back').addEventListener('click', () => closeDetails());
window.addEventListener('popstate', () => closeDetails(true));

function entryHtml(e) {
  const name = friendlyName(e);
  const value = friendlyValue(e);
  const tech = name ? e.key : null;
  const rawValue = value !== e.value && (e.key === 'C2PA source type' || e.key === 'C2PA actions') ? e.value : null;
  return `<li>
    <div class="entry-top"><span class="entry-name">${esc(name ?? e.key)}</span>
      ${!e.removable ? `<span class="pill ok">${t('keptLabel')}</span>` : e.personal ? `<span class="pill warn">${t('personalLabel')}</span>` : ''}</div>
    <div class="entry-value">${esc(value)}</div>
    ${tech || rawValue ? `<div class="entry-tech">${esc([tech, rawValue].filter(Boolean).join(' · '))}</div>` : ''}
    ${e.key === MAKER_NOTE ? `<div class="explain muted small">${t('makerNoteExplain')}</div>` : ''}
  </li>`;
}

function renderDetails() {
  const item = items.find((i) => i.id === openId);
  const body = $('#details-body');
  if (!item) { body.innerHTML = ''; return; }
  const r = item.report;
  const parts = [`<img class="preview enter" src="${item.url}" alt="">`, `<div class="card enter"><div class="item-name">${esc(item.name)}</div><div class="item-meta">${statusPill(item)}</div></div>`];
  if (item.status === 'analyzing') {
    parts.push(`<p class="muted">${t('statusAnalyzing')}</p>`);
  } else if (!r) {
    parts.push(`<div class="card">${t(item.status === 'unsupported' ? 'statusUnsupported' : 'statusDamaged')}</div>`);
  } else {
    if (item.out) {
      const left = item.out.after ? personal(item.out.after) : 0;
      if (!left) parts.push(`<div class="verified enter">${icon('shield')}<span>${t('afterCleanCheck')}</span></div>`);
    }
    parts.push(`<div class="card enter" style="--d:1"><h3>${t('foundTags', { count: r.entries.length })}</h3>${personal(r) ? `<p class="muted small">${t('personalCount', { count: personal(r) })}</p>` : ''}</div>`);
    if (r.location) {
      parts.push(`<div class="card loc enter" style="--d:2"><div class="row">${icon('pin')}<h3>${t('locationCardTitle')}</h3></div>
        <code>${r.location[0].toFixed(5)}, ${r.location[1].toFixed(5)}</code><p class="muted small">${t('locationCardBody')}</p>
        <div class="row loc-actions"><a class="btn ghost small press" data-map href="${mapLink(r.location)}" target="_blank" rel="noopener noreferrer">${icon('pin')}<span>${t('openInMaps')}</span></a>
        <button class="btn text small press" data-one="copy-loc" type="button"><span>${t('copyCoordinates')}</span></button></div></div>`);
    }
    if (!r.entries.length) {
      parts.push(`<div class="card enter"><h3>${t('noHiddenTitle')}</h3><p class="muted">${t('noHiddenBody')}</p></div>`);
    }
    let d = 3;
    for (const [group, label] of GROUPS) {
      const list = r.entries.filter((e) => e.group === group);
      if (!list.length) continue;
      const open = expanded.has(group) || list.length <= 6;
      const shown = open ? list : list.slice(0, 5);
      parts.push(`<div class="card group enter" style="--d:${Math.min(d++, 8)}">
        <h3>${t(label)} <span class="pill">${list.length}</span></h3>
        ${EXPLAIN[group] ? `<p class="explain">${t(EXPLAIN[group])}</p>` : ''}
        <ul class="entries">${shown.map(entryHtml).join('')}</ul>
        ${list.length > 6 ? `<button class="btn text small press" data-more="${group}" type="button">${open ? t('showLess') : t('showAll', { count: list.length })}</button>` : ''}
      </div>`);
    }
    if (r.entries.some((e) => !e.removable)) parts.push(`<p class="muted small">${t('keptExplain')}</p>`);
    if (item.out) {
      parts.push(`<div class="row"><button class="btn primary press" style="flex:1" data-one="save" type="button">${icon('save')}<span>${t('saveToPhotos')}</span></button>
        <button class="btn ghost press" style="flex:1" data-one="share" type="button">${icon('share')}<span>${t('share')}</span></button></div><p class="hint" style="text-align:center">${t('saveHint')}</p>`);
    } else if (removable(r) > 0) {
      parts.push(`<button class="btn primary large press" data-one="clean" type="button" ${cleaning ? 'disabled' : ''}>${icon('wand')}<span>${t('cleanThisPhoto')}</span></button>
        <p class="hint" style="text-align:center">${t('removesAll', { count: removable(r) })}</p>`);
    }
  }
  parts.push(`<button class="btn danger-text press" data-one="remove" type="button">${icon('trash')}<span>${t('removeFromList')}</span></button>`);
  body.innerHTML = parts.join('');
}
$('#details-body').addEventListener('click', (e) => {
  const more = e.target.closest('[data-more]')?.dataset.more;
  if (more) { if (expanded.has(more)) expanded.delete(more); else expanded.add(more); renderDetails(); return; }
  const act = e.target.closest('[data-one]')?.dataset.one;
  const item = items.find((i) => i.id === openId);
  if (!act || !item) return;
  if (act === 'copy-loc') { copyText(coords(item.report.location)); return; }
  if (act === 'clean') cleanItems([item]);
  if (act === 'save' || act === 'share') shareFiles([item.out.file]);
  if (act === 'remove') {
    URL.revokeObjectURL(item.url);
    items.splice(items.indexOf(item), 1);
    closeDetails();
    renderPhotos();
  }
});

// ------------------------------------------------------------------ text
const OPTIONS = [
  ['invisible', 'optInvisible'], ['nonBreakingSpaces', 'optSpaces'], ['dashes', 'optDashes'], ['quotes', 'optQuotes'],
  ['ellipsis', 'optEllipsis'], ['whitespace', 'optWhitespace'], ['asterisks', 'optAsterisks'], ['markdownHeadings', 'optHeadings'],
  ['lookalikes', 'optLookalikes'], ['normalize', 'optNormalize'], ['tatweel', 'optTatweel'],
];
const DEFAULT_OPTIONS = OPTIONS.map(([n]) => n).filter((n) => n !== 'tatweel');
let options = new Set((store.get('textOptions', DEFAULT_OPTIONS.join(',')) || '').split(',').filter(Boolean));

function renderOptions() {
  $('#options').innerHTML = OPTIONS.map(([name, key]) => `
    <li><span class="opt-text"><b>${t(key)}</b><small>${t(`${key}Sub`)}</small></span>
      <label class="switch"><input type="checkbox" data-opt="${name}" ${options.has(name) ? 'checked' : ''} aria-label="${esc(t(key))}"><i></i></label></li>`).join('');
}
$('#options').addEventListener('change', (e) => {
  const name = e.target.dataset.opt;
  if (!name) return;
  if (e.target.checked) options.add(name); else options.delete(name);
  store.set('textOptions', [...options].join(','));
});
$('#options').addEventListener('click', (e) => {
  if (e.target.closest('.switch')) return;
  const box = e.target.closest('li')?.querySelector('input');
  if (box) { box.checked = !box.checked; box.dispatchEvent(new Event('change', { bubbles: true })); }
});
$('#reset-options').addEventListener('click', () => {
  options = new Set(DEFAULT_OPTIONS);
  store.set('textOptions', [...options].join(','));
  renderOptions();
});

const input = $('#text-input');
const countChars = () => { $('#char-count').textContent = t('charCount', { count: [...input.value].length }); };
input.addEventListener('input', () => { countChars(); $('#text-error').hidden = true; });
$('#clear-text').addEventListener('click', () => { input.value = ''; countChars(); $('#text-result').hidden = true; });
$('#paste').addEventListener('click', async () => {
  try {
    input.value = await navigator.clipboard.readText();
    countChars();
  } catch {
    input.focus();
  }
});
$('#clean-text').addEventListener('click', async () => {
  if (!input.value.trim()) { $('#text-error').hidden = false; return; }
  const res = await call('text', { text: input.value, options: [...options].join(',') });
  const total = Object.values(res.changes).reduce((a, b) => a + b, 0);
  $('#text-output').textContent = res.text;
  $('#changes').textContent = t('changesCount', { count: total });
  $('#already-clean').hidden = total > 0;
  const card = $('#text-result');
  card.hidden = false;
  card.classList.remove('enter'); void card.offsetWidth; card.classList.add('enter');
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
});
$('#copy-text').addEventListener('click', async () => {
  const text = $('#text-output').textContent;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const range = document.createRange();
    range.selectNodeContents($('#text-output'));
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    document.execCommand('copy');
  }
  toast(t('copied'));
});

// ------------------------------------------------------------------ settings
let theme = store.get('theme', 'system');
function syncThemeColor() {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  const color = dark ? '#0A0B12' : '#EDEFFA';
  for (const m of $$('meta[name=theme-color]')) m.content = color;
}
function setSegment(id, value) {
  const seg = $(id);
  const buttons = $$('button', seg);
  const index = Math.max(0, buttons.findIndex((b) => b.dataset.value === value));
  for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.value === value));
  const thumb = $('.seg-thumb', seg);
  thumb.style.width = `calc((100% - 8px) / ${buttons.length})`;
  thumb.style.transform = `translateX(${(lang === 'ar' ? -1 : 1) * index * 100}%)`;
}
function renderSettings() {
  setSegment('#seg-theme', theme);
  setSegment('#seg-lang', lang);
}
$('#seg-theme').addEventListener('click', (e) => {
  const v = e.target.closest('button')?.dataset.value;
  if (!v) return;
  theme = v;
  store.set('theme', v);
  html.dataset.theme = v;
  syncThemeColor();
  renderSettings();
});
$('#seg-lang').addEventListener('click', (e) => {
  const v = e.target.closest('button')?.dataset.value;
  if (!v || v === lang) return;
  lang = v;
  store.set('lang', v);
  rerenderAll();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', syncThemeColor);

function openSheet() {
  renderSettings();
  for (const el of [$('#scrim'), $('#settings')]) { el.classList.remove('leaving'); el.hidden = false; }
}
function closeSheet() {
  for (const el of [$('#scrim'), $('#settings')]) el.classList.add('leaving');
  setTimeout(() => { $('#scrim').hidden = true; $('#settings').hidden = true; }, 250);
}
$('#open-settings').addEventListener('click', openSheet);
$('#scrim').addEventListener('click', closeSheet);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('#settings').hidden) closeSheet(); else closeDetails();
});
// Swipe the sheet down to close it.
let dragY = null;
$('#settings').addEventListener('touchstart', (e) => { if ($('#settings').scrollTop <= 0) dragY = e.touches[0].clientY; }, { passive: true });
$('#settings').addEventListener('touchmove', (e) => {
  if (dragY == null) return;
  const dy = Math.max(0, e.touches[0].clientY - dragY);
  $('#settings').style.transform = `translateY(${dy}px)`;
}, { passive: true });
$('#settings').addEventListener('touchend', (e) => {
  if (dragY == null) return;
  const dy = e.changedTouches[0].clientY - dragY;
  dragY = null;
  $('#settings').style.transform = '';
  if (dy > 90) closeSheet();
});

// ------------------------------------------------------------------ start
function rerenderAll() {
  applyStrings();
  renderOptions();
  renderSettings();
  countChars();
  for (const item of items) updateItem(item);
  renderSummary();
  renderActionBar();
  if (openId != null) renderDetails();
}

html.dataset.tab = tab;
syncThemeColor();
rerenderAll();
window.plainsyReady = true;

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  addEventListener('load', () => navigator.serviceWorker.register('plainsy_sw.js').catch(() => {}));
}

// ------------------------------------------------------------------ share
// Photos shared to the installed web app (Android's Share menu). The worker
// keeps them for this page, which takes them once and forgets them.
async function takeShared() {
  if (new URLSearchParams(location.search).get('shared') !== '1') return;
  history.replaceState(null, '', location.pathname);
  try {
    const cache = await caches.open(SHARE_CACHE);
    const files = [];
    for (const req of await cache.keys()) {
      const res = await cache.match(req);
      if (res) {
        const blob = await res.blob();
        const name = decodeURIComponent(res.headers.get('X-Name') || 'photo');
        files.push(new File([blob], name, { type: blob.type || res.headers.get('Content-Type') || '' }));
      }
      await cache.delete(req);
    }
    if (files.length) {
      go('photos');
      addFiles(files);
    }
  } catch {
    toast(t('genericError'));
  }
}
const SHARE_CACHE = 'plainsy-shared';
takeShared();

