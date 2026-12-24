// The models travel as 8-bit numbers (small download) and are opened to full
// precision on the device, so they run at full speed and quality.
const half = (() => {
  let table;
  return (h) => {
    if (!table) {
      table = new Float32Array(65536);
      for (let i = 0; i < 65536; i++) {
        const s = i >> 15 ? -1 : 1, e = (i >> 10) & 31, f = i & 1023;
        table[i] = e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15);
      }
    }
    return table[h];
  };
})();

/** pack: ArrayBuffer with every tensor. index: where each one is. */
export function openWeights(pack, index) {
  const W = new Float32Array(index.size / 4);
  for (const e of index.tensors) {
    const n = e.b / 4, o = e.o / 4;
    if (e.t === 'h') {
      const h = new Uint16Array(pack, e.p, n);
      for (let i = 0; i < n; i++) W[o + i] = half(h[i]);
    } else if (e.t === 'q') {
      const s = new Float32Array(pack.slice(e.p, e.p + 4 * e.k));
      const a = new Int8Array(pack, e.p + 4 * e.k, n);
      if (e.a === 0) {
        const m = n / e.k;
        for (let k = 0, i = 0; k < e.k; k++) for (let j = 0; j < m; j++, i++) W[o + i] = a[i] * s[k];
      } else for (let i = 0, k = 0; i < n; i++) { W[o + i] = a[i] * s[k]; if (++k === e.k) k = 0; }
    } else if (e.t === 'm') {
      // Attention mask: one small bias table, blocked where the bit is set.
      const [w, heads, r, c] = e.s, cell = r * c;
      const bias = new Uint16Array(pack, e.p, heads * cell);
      const bits = new Uint8Array(pack, e.m);
      for (let i = 0, z = o; i < w; i++) for (let k = 0; k < heads; k++) for (let j = 0; j < cell; j++, z++) {
        const q = i * cell + j;
        W[z] = (bits[q >> 3] >> (7 - (q & 7))) & 1 ? -Infinity : half(bias[k * cell + j]);
      }
    } else throw new Error(`unknown weight kind ${e.t}`);
  }
  return W;
}
