// Reads the files out of a zip (the Trip Logger's "Share these days" makes one). Stored and deflated entries only,
// which is all Java's ZipOutputStream writes. Sizes come from the central directory, because Java puts them in a
// data descriptor after the data, not in the local header. Inflating is injected (the browser's
// DecompressionStream by default) so this stays testable.

export type Inflate = (raw: Uint8Array) => Promise<Uint8Array>;

export const inflateRaw: Inflate = async (raw) =>
  new Uint8Array(await new Response(new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());

export class ZipError extends Error {
  constructor(message: string) { super(message); this.name = 'ZipError'; }
}

export const isZip = (b: Uint8Array): boolean => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

/** name → contents, for every file entry whose name `want` accepts (all by default). */
export async function unzip(bytes: Uint8Array, want: (name: string) => boolean = () => true, inflate: Inflate = inflateRaw): Promise<Map<string, Uint8Array>> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // the end-of-central-directory record is in the last 22 + 65,535 bytes
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new ZipError('Not a zip file.');
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  for (let k = 0; k < count; k++) {
    if (p + 46 > bytes.length || v.getUint32(p, true) !== 0x02014b50) throw new ZipError('The zip is damaged.');
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const nameLen = v.getUint16(p + 28, true), extraLen = v.getUint16(p + 30, true), commentLen = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || !want(name)) continue;
    if (local + 30 > bytes.length || v.getUint32(local, true) !== 0x04034b50) throw new ZipError('The zip is damaged.');
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = bytes.subarray(start, start + size);
    if (data.length !== size) throw new ZipError('The zip is cut short.');
    if (method === 0) out.set(name, data.slice());
    else if (method === 8) out.set(name, await inflate(data));
    else throw new ZipError(`Unsupported zip compression (${method}).`);
  }
  return out;
}
