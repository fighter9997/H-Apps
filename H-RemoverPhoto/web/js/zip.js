// Smallest honest ZIP: photos are already compressed, so they are only stored.
const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n >>> 0;
});
export function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = TABLE[(c ^ u8[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
/** entries: [{name, blob}] -> Blob */
export async function zip(entries, step = () => {}) {
  const parts = [], list = [];
  let at = 0;
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const [i, e] of entries.entries()) {
    const name = new TextEncoder().encode(e.name);
    const crc = crc32(new Uint8Array(await e.blob.arrayBuffer()));
    const head = (sig, extra) => {
      const v = new DataView(new ArrayBuffer(sig === 0x04034b50 ? 30 : 46));
      let o = 0;
      const u16 = (n) => { v.setUint16(o, n, true); o += 2; }, u32 = (n) => { v.setUint32(o, n, true); o += 4; };
      u32(sig);
      if (extra) u16(20);
      u16(20); u16(0x0800); u16(0); u16(time); u16(date); u32(crc); u32(e.blob.size); u32(e.blob.size); u16(name.length); u16(0);
      if (extra) { u16(0); u16(0); u16(0); u32(0); u32(at); }
      return v.buffer;
    };
    list.push(head(0x02014b50, true), name);
    parts.push(head(0x04034b50, false), name, e.blob);
    at += 30 + name.length + e.blob.size;
    step((i + 1) / entries.length);
  }
  const size = list.reduce((n, b) => n + b.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, size, true); end.setUint32(16, at, true);
  return new Blob([...parts, ...list, end.buffer], { type: 'application/zip' });
}
