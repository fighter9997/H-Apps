'use strict';

// Runs fn over items with at most `limit` at once.
async function mapLimit(items, limit, fn, signal) {
  let next = 0;
  const workers = [];
  for (let w = 0; w < Math.max(1, Math.min(limit, items.length)); w++) {
    workers.push((async () => {
      while (next < items.length) {
        if (signal && signal.aborted) return;
        const i = next++;
        await fn(items[i], i);
      }
    })());
  }
  await Promise.all(workers);
  if (signal && signal.aborted) throw Object.assign(new Error('Cancelled'), { cancelled: true });
}

module.exports = { mapLimit };
