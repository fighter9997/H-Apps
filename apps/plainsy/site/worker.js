// Runs the Plainsy cleaning core off the main thread, so the page stays
// smooth while photos are read and cleaned. The build writes the core's
// hashed file name in place of __CORE__.
importScripts('__CORE__');
const core = self.plainsyCore;

self.onmessage = async (e) => {
  const { id, op } = e.data;
  try {
    if (op === 'analyze') {
      const json = await core.analyze(e.data.bytes);
      self.postMessage({ id, result: JSON.parse(json) });
    } else if (op === 'clean') {
      const r = await core.clean(e.data.bytes);
      if (!r.ok) { self.postMessage({ id, result: { ok: false } }); return; }
      const bytes = r.bytes;
      self.postMessage({
        id,
        result: { ok: true, bytes, ext: r.ext, mime: r.mime, removed: r.removed, after: JSON.parse(r.after) },
      }, [bytes.buffer]);
    } else if (op === 'text') {
      self.postMessage({ id, result: JSON.parse(core.cleanText(e.data.text, e.data.options)) });
    } else {
      self.postMessage({ id, error: `unknown op ${op}` });
    }
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
