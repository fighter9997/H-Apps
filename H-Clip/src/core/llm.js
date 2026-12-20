'use strict';

// Optional second opinion from a small local language model (llama.cpp's
// llama-server, on this computer only). It re-scores the clip finder's best
// candidates and writes their titles. The app works without it.

const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { llamaPath } = require('./engines');
const { threads } = require('./whisper');

// Same instructions as the evaluation that measured this (H-Clip/eval/highlights.py, llm-score).
const SYSTEM =
  'You are a senior short-form video editor. You pick moments from long videos (podcasts, talks, ' +
  'lessons) that work as standalone vertical clips on TikTok, Reels and Shorts. A great clip opens with ' +
  'a hook in its first sentence, makes sense without the rest of the video, and ends on a payoff ' +
  '(a punchline, an insight, a surprising fact or a strong emotion). It must start at the start of a ' +
  'sentence and end at the end of one. Never pick greetings, sponsor reads, or housekeeping.';

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

function request(port, pathName, body, { timeout = 600000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const data = body ? Buffer.from(JSON.stringify(body)) : null;
    const req = http.request(
      { host: '127.0.0.1', port, path: pathName, method: data ? 'POST' : 'GET', headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}, timeout, signal },
      (res) => {
        let buf = '';
        res.setEncoding('utf8');
        res.on('data', (d) => (buf += d));
        res.on('end', () => resolve({ status: res.statusCode, body: buf }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('The language model took too long')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

// Starts llama-server and waits until the model is loaded.
async function start(modelFile, { signal, ctx = 8192 } = {}) {
  const exe = llamaPath();
  if (!exe) throw new Error('The language engine is missing from this install.');
  const port = await freePort();
  const args = ['-m', modelFile, '--host', '127.0.0.1', '--port', String(port), '-c', String(ctx), '-t', String(threads()), '--jinja', '--reasoning-budget', '0', '-np', '1', '--no-webui'];
  const child = spawn(exe, args, { windowsHide: true });
  let log = '';
  child.stdout.on('data', (d) => (log = (log + d).slice(-8000)));
  child.stderr.on('data', (d) => (log = (log + d).slice(-8000)));
  const stop = () => {
    try {
      child.kill('SIGKILL');
    } catch {}
  };
  if (signal) signal.addEventListener('abort', stop, { once: true });
  const deadline = Date.now() + 180000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Language engine stopped:\n${log.trim().split('\n').slice(-5).join('\n')}`);
    if (signal && signal.aborted) throw Object.assign(new Error('Cancelled'), { cancelled: true });
    try {
      const r = await request(port, '/health', null, { timeout: 2000 });
      if (r.status === 200) return { port, stop };
    } catch {}
    await new Promise((r) => setTimeout(r, 500));
  }
  stop();
  throw new Error('The language engine did not start in time.');
}

async function chat(port, messages, schema, { signal, maxTokens = 700 } = {}) {
  const body = {
    messages,
    temperature: 0.2,
    max_tokens: maxTokens,
    response_format: { type: 'json_schema', json_schema: { name: 'out', schema } },
    chat_template_kwargs: { enable_thinking: false },
  };
  const r = await request(port, '/v1/chat/completions', body, { signal });
  if (r.status !== 200) throw new Error(`Language engine error ${r.status}`);
  const js = JSON.parse(r.body);
  return JSON.parse(js.choices[0].message.content);
}

// candidates: candidatePool output. Returns the same list with llmScore (1..10)
// and llmTitle added where the model answered. Batches of 5 keep prompts short.
async function rescore(port, candidates, { signal, onProgress } = {}) {
  const schema = {
    type: 'object',
    properties: { items: { type: 'array', items: { type: 'object', properties: { n: { type: 'integer' }, score: { type: 'integer', minimum: 1, maximum: 10 }, title: { type: 'string' } }, required: ['n', 'score', 'title'] } } },
    required: ['items'],
  };
  const out = candidates.map((c) => ({ ...c }));
  for (let b = 0; b < out.length; b += 5) {
    const batch = out.slice(b, b + 5);
    const list = batch.map((c, k) => `Clip ${k + 1}: ${c.text.slice(0, 1500)}`).join('\n\n');
    const user =
      `Here are ${batch.length} candidate clips cut from one long video.\n\n${list}\n\n` +
      'Rate every clip 1-10 for how well it would do on its own as a short vertical video: hook in ' +
      'the first sentence, makes sense alone, clear payoff. Be strict: most clips are 3-6. Also give each ' +
      "clip a short title (under 8 words) in the clip's own language.";
    try {
      const res = await chat(port, [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }], schema, { signal });
      for (const it of res.items || []) {
        const c = batch[Number(it.n) - 1];
        if (!c) continue;
        c.llmScore = Math.max(1, Math.min(10, Number(it.score) || 0));
        if (it.title && String(it.title).trim()) c.llmTitle = String(it.title).trim().slice(0, 80);
      }
    } catch (e) {
      if (e.cancelled || (signal && signal.aborted)) throw e;
    }
    if (onProgress) onProgress(Math.min(1, (b + 5) / out.length));
  }
  return out;
}

module.exports = { start, chat, rescore, freePort };
