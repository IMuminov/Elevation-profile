// A PNG decoded from its own bytes, never through a canvas: a browser that protects against fingerprinting (Safari's
// Advanced Fingerprinting Protection, Firefox's resistFingerprinting) adds random noise to pixels read back from a
// canvas, and in a Terrarium tile one step of the red channel is 256 m of elevation. Handles what elevation tiles are:
// 8-bit greyscale, RGB, palette, grey+alpha or RGBA, not interlaced. Anything else throws `PngUnsupported`, and the
// caller may fall back to the canvas. The zlib inflate is injectable so tests need no browser.
import type { DecodedImage } from './decodeImage';

export class PngUnsupported extends Error {
  constructor(why: string) {
    super(`PNG not decodable here: ${why}`);
    this.name = 'PngUnsupported';
  }
}

/** zlib (RFC 1950) bytes in, the inflated bytes out. */
export type Inflate = (zlib: Uint8Array<ArrayBuffer>) => Promise<Uint8Array>;

/** The browser's own inflate (`DecompressionStream('deflate')` reads the zlib format); null where there is none. */
export function streamInflate(): Inflate | null {
  if (typeof DecompressionStream === 'undefined') return null;
  return async (zlib) => {
    const out = new Blob([zlib]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Uint8Array(await new Response(out).arrayBuffer());
  };
}

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
/** Samples per pixel by colour type (0 grey, 2 RGB, 3 palette, 4 grey+alpha, 6 RGBA). */
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

interface Header { width: number; height: number; colorType: number }

/** The header, the palette (RGB triples), the transparency chunk and the joined image data. */
function chunks(png: Uint8Array): { hdr: Header; plte: Uint8Array | null; trns: Uint8Array | null; idat: Uint8Array<ArrayBuffer> } {
  if (png.length < 8 || SIGNATURE.some((b, i) => png[i] !== b)) throw new PngUnsupported('not a PNG');
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let hdr: Header | null = null, plte: Uint8Array | null = null, trns: Uint8Array | null = null;
  const parts: Uint8Array[] = [];
  for (let at = 8; at + 8 <= png.length;) {
    const len = view.getUint32(at);
    const type = String.fromCharCode(png[at + 4]!, png[at + 5]!, png[at + 6]!, png[at + 7]!);
    const body = png.subarray(at + 8, at + 8 + len);
    if (body.length !== len) throw new PngUnsupported('truncated');
    if (type === 'IHDR') {
      const depth = body[8]!, colorType = body[9]!, interlace = body[12]!;
      if (depth !== 8) throw new PngUnsupported(`bit depth ${depth}`);
      if (CHANNELS[colorType] === undefined) throw new PngUnsupported(`colour type ${colorType}`);
      if (interlace !== 0) throw new PngUnsupported('interlaced');
      hdr = { width: view.getUint32(at + 8), height: view.getUint32(at + 12), colorType };
    } else if (type === 'PLTE') plte = body;
    else if (type === 'tRNS') trns = body;
    else if (type === 'IDAT') parts.push(body);
    else if (type === 'IEND') break;
    at += 12 + len; // length, type, body, CRC
  }
  if (!hdr || !parts.length) throw new PngUnsupported('no image data');
  const idat = new Uint8Array(parts.reduce((t, p) => t + p.length, 0));
  let o = 0;
  for (const p of parts) { idat.set(p, o); o += p.length; }
  return { hdr, plte, trns, idat };
}

const paeth = (a: number, b: number, c: number): number => {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/** Undo the per-scanline filters: `raw` holds a filter byte before each row of `width × bpp` bytes. */
export function unfilter(raw: Uint8Array, width: number, height: number, bpp: number): Uint8Array {
  const stride = width * bpp;
  if (raw.length < height * (stride + 1)) throw new PngUnsupported('image data too short');
  const out = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]!, src = y * (stride + 1) + 1, row = y * stride, up = row - stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i]!;
      const a = i >= bpp ? out[row + i - bpp]! : 0;
      const b = y > 0 ? out[up + i]! : 0;
      const c = y > 0 && i >= bpp ? out[up + i - bpp]! : 0;
      const v = f === 0 ? x : f === 1 ? x + a : f === 2 ? x + b : f === 3 ? x + ((a + b) >> 1) : f === 4 ? x + paeth(a, b, c) : NaN;
      if (Number.isNaN(v)) throw new PngUnsupported(`filter ${f}`);
      out[row + i] = v & 0xff;
    }
  }
  return out;
}

/** The PNG's pixels as RGBA, exactly as stored. */
export async function decodePng(png: Uint8Array, inflate: Inflate): Promise<DecodedImage> {
  const { hdr, plte, trns, idat } = chunks(png);
  const { width, height, colorType } = hdr;
  const bpp = CHANNELS[colorType]!;
  const px = unfilter(await inflate(idat), width, height, bpp);
  const n = width * height;
  const data = new Uint8ClampedArray(n * 4);
  if (colorType === 3 && !plte) throw new PngUnsupported('palette missing');
  for (let i = 0, o = 0; i < n; i++, o += 4) {
    const s = i * bpp;
    if (colorType === 2 || colorType === 6) {
      data[o] = px[s]!; data[o + 1] = px[s + 1]!; data[o + 2] = px[s + 2]!;
      data[o + 3] = colorType === 6 ? px[s + 3]! : 255;
    } else if (colorType === 0 || colorType === 4) {
      data[o] = data[o + 1] = data[o + 2] = px[s]!;
      data[o + 3] = colorType === 4 ? px[s + 1]! : 255;
    } else {
      const k = px[s]!;
      data[o] = plte![k * 3] ?? 0; data[o + 1] = plte![k * 3 + 1] ?? 0; data[o + 2] = plte![k * 3 + 2] ?? 0;
      data[o + 3] = trns?.[k] ?? 255;
    }
  }
  return { data, width, height };
}
