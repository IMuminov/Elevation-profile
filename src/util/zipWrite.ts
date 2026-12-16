// Writes zip files (the data export, src/export/): stored or deflated entries, UTF-8 names, no zip64 (each part stays far
// below 4 GB and 65,535 entries). Compressing is injected (the browser's CompressionStream by default; none: stored), so
// the format is tested without a browser. `src/trip/zip.ts` reads them back.

export type Deflate = (raw: Uint8Array) => Promise<Uint8Array>;

/** The browser's raw deflate, or null where it has none (then entries are stored). */
export const browserDeflate: Deflate | null = typeof CompressionStream === 'undefined' ? null : async (raw) =>
  new Uint8Array(await new Response(new Blob([raw as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** One file ready to go into a zip: its bytes as stored in the zip and what is needed to read them back. */
export interface ZipEntry { name: string; crc: number; size: number; method: 0 | 8; data: Uint8Array }

/** Compresses one file (kept stored when deflating does not make it smaller). */
export async function zipEntry(name: string, raw: Uint8Array, deflate: Deflate | null = browserDeflate): Promise<ZipEntry> {
  const crc = crc32(raw);
  if (deflate && raw.length > 64) {
    try {
      const d = await deflate(raw);
      if (d.length < raw.length) return { name, crc, size: raw.length, method: 8, data: d };
    } catch { /* stored below */ }
  }
  return { name, crc, size: raw.length, method: 0, data: raw };
}

/** The size of a zip holding `entries` (bytes). */
export const zipSize = (entries: readonly ZipEntry[]): number =>
  22 + entries.reduce((s, e) => { const n = new TextEncoder().encode(e.name).length; return s + 30 + n + e.data.length + 46 + n; }, 0);

/** MS-DOS time and date of `d` (local clock, as zip tools show it). */
function dosTime(d: Date): { time: number; date: number } {
  const y = Math.max(1980, d.getFullYear());
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

/** The zip file of `entries`, in order. */
export function buildZip(entries: readonly ZipEntry[], when: Date = new Date()): Uint8Array {
  const enc = new TextEncoder();
  const { time, date } = dosTime(when);
  const out = new Uint8Array(zipSize(entries));
  const v = new DataView(out.buffer);
  let p = 0;
  const central: { e: ZipEntry; name: Uint8Array; offset: number }[] = [];
  for (const e of entries) {
    const name = enc.encode(e.name);
    central.push({ e, name, offset: p });
    v.setUint32(p, 0x04034b50, true); v.setUint16(p + 4, 20, true); v.setUint16(p + 6, 0x0800, true); v.setUint16(p + 8, e.method, true);
    v.setUint16(p + 10, time, true); v.setUint16(p + 12, date, true); v.setUint32(p + 14, e.crc, true);
    v.setUint32(p + 18, e.data.length, true); v.setUint32(p + 22, e.size, true); v.setUint16(p + 26, name.length, true); v.setUint16(p + 28, 0, true);
    out.set(name, p + 30);
    out.set(e.data, p + 30 + name.length);
    p += 30 + name.length + e.data.length;
  }
  const cdStart = p;
  for (const { e, name, offset } of central) {
    v.setUint32(p, 0x02014b50, true); v.setUint16(p + 4, 20, true); v.setUint16(p + 6, 20, true); v.setUint16(p + 8, 0x0800, true);
    v.setUint16(p + 10, e.method, true); v.setUint16(p + 12, time, true); v.setUint16(p + 14, date, true); v.setUint32(p + 16, e.crc, true);
    v.setUint32(p + 20, e.data.length, true); v.setUint32(p + 24, e.size, true); v.setUint16(p + 28, name.length, true);
    // extra, comment, disk, internal and external attributes: 0
    v.setUint32(p + 42, offset, true);
    out.set(name, p + 46);
    p += 46 + name.length;
  }
  v.setUint32(p, 0x06054b50, true);
  v.setUint16(p + 8, entries.length, true); v.setUint16(p + 10, entries.length, true);
  v.setUint32(p + 12, p - cdStart, true); v.setUint32(p + 16, cdStart, true);
  return out;
}

/** The entries in parts of at most `maxBytes` each (a file bigger than that alone in its part), in order. */
export function splitParts(entries: readonly ZipEntry[], maxBytes: number): ZipEntry[][] {
  const parts: ZipEntry[][] = [];
  let cur: ZipEntry[] = [];
  let size = 22;
  for (const e of entries) {
    const add = zipSize([e]) - 22;
    if (cur.length && size + add > maxBytes) { parts.push(cur); cur = []; size = 22; }
    cur.push(e);
    size += add;
  }
  if (cur.length) parts.push(cur);
  return parts;
}
