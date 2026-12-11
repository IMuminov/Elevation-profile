import { deflateSync, crc32 } from 'node:zlib';

// A 256×256 Terrarium tile of gentle rolling hills (±10 m, periodic so tiles join), for tests that need some grade.
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}

export function hillTile(): Buffer {
  const n = 256, raw = Buffer.alloc((n * 3 + 1) * n);
  for (let y = 0; y < n; y++) {
    raw[y * (n * 3 + 1)] = 0;
    for (let x = 0; x < n; x++) {
      const e = 300 + 10 * Math.sin((2 * Math.PI * 2 * x) / n) + 10 * Math.cos((2 * Math.PI * 2 * y) / n);
      const v = (e + 32768) * 256;
      const o = y * (n * 3 + 1) + 1 + x * 3;
      raw[o] = Math.floor(v / 65536) & 255; raw[o + 1] = Math.floor(v / 256) & 255; raw[o + 2] = Math.floor(v) & 255;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(n, 0); ihdr.writeUInt32BE(n, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
