// Writes the pages (one per language, so search engines and links work in each),
// the manifest, the offline worker and the host's header file into web/.
// Usage: node tools/build-pages.mjs [https://address-of-the-site]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, LANGS, RTL } from '../web/js/i18n.js';

const top = path.join(import.meta.dirname, '..');
const web = path.join(top, 'web');
const site = (process.argv[2] || '').replace(/\/$/, '');
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const template = fs.readFileSync(path.join(top, 'src/page.html'), 'utf8');
const credits = JSON.parse(fs.readFileSync(path.join(web, 'samples/credits.json'), 'utf8'));
const langs = Object.keys(LANGS);

function page(lang, own) {
  const rootPath = own ? '../' : './';
  const values = {
    lang, dir: RTL.has(lang) ? 'rtl' : 'ltr', root: rootPath, page: own ? lang : '',
    langOptions: langs.map((l) => `<option value="${l}"${l === lang ? ' selected' : ''}>${LANGS[l]}</option>`).join(''),
    alternates: site ? [...langs.map((l) => `<link rel="alternate" hreflang="${l}" href="${site}/${l}/">`), `<link rel="alternate" hreflang="x-default" href="${site}/">`, `<meta property="og:image" content="${site}/icons/icon-512.png">`].join('\n') : '',
    photoCredits: credits.map((c) => `<li><a href="${c.url}" target="_blank" rel="noopener">${esc(c.title)}</a>, ${esc(c.author)}</li>`).join(''),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (k in values) return values[k];
    if (!all[k]) throw new Error(`no text for ${k}`);
    return esc(all[k][lang]);
  });
}
fs.writeFileSync(path.join(web, 'index.html'), page('en', false));
for (const l of langs) {
  fs.mkdirSync(path.join(web, l), { recursive: true });
  fs.writeFileSync(path.join(web, l, 'index.html'), page(l, true));
}
fs.writeFileSync(path.join(web, 'manifest.webmanifest'), JSON.stringify({
  id: './', name: 'H! RemoverPhoto', short_name: 'RemoverPhoto', description: all.metaText.en, start_url: './', scope: './',
  display: 'standalone', background_color: '#0B0C10', theme_color: '#0B0C10', categories: ['photo', 'utilities'],
  icons: [
    { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
    { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}, null, 2));
fs.writeFileSync(path.join(web, '_headers'), `/*
  Cross-Origin-Opener-Policy: same-origin
  Cross-Origin-Embedder-Policy: require-corp
  Cross-Origin-Resource-Policy: same-origin
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
/models/*
  Cache-Control: public, max-age=31536000, immutable
/models/models.json
  ! Cache-Control
  Cache-Control: no-cache
/sw.js
  Cache-Control: no-cache
`);
const walk = (d) => fs.readdirSync(path.join(web, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const files = walk('.').filter((f) => !/^(models\/[\w-]+\/|sw\.js|_headers|samples\/credits|fonts\/OFL)/.test(f)).sort();
const hash = crypto.createHash('sha256');
for (const f of files) hash.update(f).update(fs.readFileSync(path.join(web, f)));
const shell = files.map((f) => `./${f.replace(/(^|\/)index\.html$/, '$1')}`);
fs.writeFileSync(path.join(web, 'sw.js'), fs.readFileSync(path.join(top, 'src/sw.js'), 'utf8')
  .replace('{{version}}', hash.digest('hex').slice(0, 12)).replace('{{shell}}', JSON.stringify(shell)));
console.log(`${files.length} files in the shell, ${(files.reduce((n, f) => n + fs.statSync(path.join(web, f)).size, 0) / 1e6).toFixed(1)} MB`);
