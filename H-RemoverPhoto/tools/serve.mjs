// Local server for trying and testing the site.
// Usage: node tools/serve.mjs [port] [--no-headers] [--kbps=1000]
//        [--damage=models/cut/part.03]  sends that file wrong the first time
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const port = Number(args.find((a) => /^\d+$/.test(a)) ?? 8080); // 0 picks a free one
const plain = args.includes('--no-headers');
const kbps = Number(args.find((a) => a.startsWith('--kbps='))?.slice(7) || 0);
let damage = args.find((a) => a.startsWith('--damage='))?.slice(9);
const web = path.join(import.meta.dirname, '../web');
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };

const server = http.createServer((req, res) => {
  let file = path.join(web, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (file !== web && !file.startsWith(web + path.sep)) { res.writeHead(403).end(); return; }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) { res.writeHead(404).end('Not found'); return; }
  res.writeHead(200, {
    'Content-Type': TYPES[file.split('.').pop()] || 'application/octet-stream',
    'Content-Length': fs.statSync(file).size,
    ...(plain ? {} : { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin' }),
  });
  if (damage && file === path.join(web, damage)) { damage = null; console.log('damaged'); res.end(Buffer.alloc(fs.statSync(file).size, 7)); return; }
  if (!kbps) { fs.createReadStream(file).pipe(res); return; }
  const chunk = Math.max(1024, Math.round((kbps * 1000) / 8 / 10));
  const data = fs.readFileSync(file);
  let at = 0;
  const timer = setInterval(() => {
    if (res.destroyed) { clearInterval(timer); return; }
    res.write(data.subarray(at, at += chunk));
    if (at >= data.length) { clearInterval(timer); res.end(); }
  }, 100);
}).listen(port, () => console.log(`http://localhost:${server.address().port}/`));
